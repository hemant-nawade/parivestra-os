-- 0018 — Admin / member access for Reporting, and a run time per account (Krishna sir, 14 Dec)
--
-- Admin  : sees and changes every account, decides who can see which account, adds new accounts.
-- Member : sees only the accounts an admin gave them, and can update those (vendors, IDs, %, sheets, emails).
-- New sign-ups are members again (0014 made everyone admin for testing).
-- Each account has its own run time (hour, India time): clients refresh their sheets at different hours.

-- ── New sign-ups are members ─────────────────────────────────────────────────────────────────
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text := coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1));
  v_role role_name := case when exists (select 1 from profiles) then 'member' else 'admin' end;
begin
  insert into profiles (id, full_name, email, role) values (new.id, v_name, new.email, v_role)
  on conflict (id) do nothing;
  insert into actors (id, kind, display_name, profile_id) values (new.id, 'person', v_name, new.id)
  on conflict (id) do update set profile_id = excluded.profile_id;
  return new;
end $$;

-- ── Who can see which account ────────────────────────────────────────────────────────────────
create table if not exists report_stream_members (
  stream_id  uuid not null references report_streams (id) on delete cascade,
  actor_id   uuid not null references actors (id) on delete cascade,
  added_by   uuid references actors (id) on delete set null default auth.uid(),
  added_at   timestamptz not null default now(),
  primary key (stream_id, actor_id)
);
alter table report_stream_members enable row level security;

create or replace function report_can_see(p_stream uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin()
      or exists (select 1 from report_stream_members m where m.stream_id = p_stream and m.actor_id = auth.uid())
      or exists (select 1 from report_streams s where s.id = p_stream and s.owner_actor_id = auth.uid())
$$;
create or replace function report_can_see_dest(p_dest uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select report_can_see((select stream_id from report_destinations where id = p_dest))
$$;
grant execute on function report_can_see(uuid), report_can_see_dest(uuid) to authenticated;

drop policy if exists report_stream_members_read on report_stream_members;
create policy report_stream_members_read on report_stream_members for select to authenticated
  using (is_admin() or actor_id = auth.uid());
drop policy if exists report_stream_members_write on report_stream_members;
create policy report_stream_members_write on report_stream_members for all to authenticated
  using (is_admin()) with check (is_admin());
grant select, insert, delete on report_stream_members to authenticated;

-- ── Read: only your accounts (admin: all) ────────────────────────────────────────────────────
drop policy if exists report_streams_read on report_streams;
create policy report_streams_read on report_streams for select to authenticated using (report_can_see(id));

do $$ declare t text; begin
  foreach t in array array['report_destinations','report_runs','report_rows','report_qc_issues'] loop
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('create policy %I on %I for select to authenticated using (report_can_see(stream_id))', t || '_read', t);
  end loop;
end $$;
drop policy if exists report_commission_changes_read on report_commission_changes;
create policy report_commission_changes_read on report_commission_changes for select to authenticated
  using (report_can_see_dest(destination_id));
drop policy if exists report_email_schedules_read on report_email_schedules;
create policy report_email_schedules_read on report_email_schedules for select to authenticated
  using (report_can_see_dest(destination_id));
drop policy if exists report_email_log_read on report_email_log;
create policy report_email_log_read on report_email_log for select to authenticated
  using (report_can_see_dest((select destination_id from report_email_schedules e where e.id = schedule_id)));
drop policy if exists report_delivery_log_read on report_delivery_log;
create policy report_delivery_log_read on report_delivery_log for select to authenticated
  using (report_can_see(stream_id) or report_can_see_dest(destination_id));

-- ── Write: admin adds/removes accounts; anyone with access updates their account ─────────────
drop policy if exists report_streams_write on report_streams;
drop policy if exists report_streams_insert on report_streams;
drop policy if exists report_streams_update on report_streams;
drop policy if exists report_streams_delete on report_streams;
create policy report_streams_insert on report_streams for insert to authenticated with check (is_admin());
create policy report_streams_update on report_streams for update to authenticated using (report_can_see(id)) with check (report_can_see(id));
create policy report_streams_delete on report_streams for delete to authenticated using (is_admin());

drop policy if exists report_destinations_write on report_destinations;
create policy report_destinations_write on report_destinations for all to authenticated
  using (report_can_see(stream_id)) with check (report_can_see(stream_id));
drop policy if exists report_qc_write on report_qc_issues;
create policy report_qc_write on report_qc_issues for update to authenticated
  using (report_can_see(stream_id)) with check (report_can_see(stream_id));
drop policy if exists report_email_schedules_write on report_email_schedules;
create policy report_email_schedules_write on report_email_schedules for all to authenticated
  using (report_can_see_dest(destination_id)) with check (report_can_see_dest(destination_id));

-- ── Reporting actions: "lead or admin" becomes "has access to this account" ──────────────────
do $$
declare f record; def text;
begin
  for f in
    select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('report_change_commission', 'report_remap', 'report_push_to_brain', 'report_stream_token', 'report_ingest')
  loop
    def := pg_get_functiondef(f.oid);
    def := replace(def, 'not is_lead_or_admin()',
             case when f.proname = 'report_change_commission' then 'not report_can_see_dest(p_destination)'
                  else 'not report_can_see(p_stream)' end);
    def := regexp_replace(def, 'Only a lead or admin can [^'']*', 'You do not have access to this account.', 'g');
    execute def;
  end loop;
end $$;

-- ── Run time per account (India time) ────────────────────────────────────────────────────────
alter table report_streams add column if not exists run_hour smallint not null default 9
  check (run_hour between 0 and 23);
grant select (run_hour) on report_streams to authenticated;

create or replace function report_runner_config(p_key uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform report_check_runner(p_key);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'client', s.client_name, 'account', s.sub_account,
      'source_url', s.source_url, 'source_tab', s.source_tab,
      'columns', s.column_map, 'client_share_pct', s.client_share_pct,
      'token', s.ingest_token, 'run_hour', s.run_hour,
      'vendors', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', d.id, 'name', d.partner_name, 'ids', to_jsonb(d.identifiers),
          'pct', d.pass_pct, 'sheet_url', d.dest_sheet_url, 'tab', d.dest_tab))
        from report_destinations d where d.stream_id = s.id and d.active), '[]'::jsonb)
    ) order by s.client_name, s.sub_account)
    from report_streams s
    where s.live and s.source_url <> ''), '[]'::jsonb);
end $$;

-- ── Helper for the Setup page: who can see each account (admin only) ────────────────────────
create or replace view v_report_stream_members with (security_invoker = true) as
select m.stream_id, m.actor_id, a.display_name
  from report_stream_members m join actors a on a.id = m.actor_id;
grant select on v_report_stream_members to authenticated;
