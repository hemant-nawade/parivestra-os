-- 0019 — AppsFlyer (Type 3) accounts run by the same daily runner, the way the Business Snapshot script works
--
-- Per account (= one AppsFlyer app): app ID, the paid event(s), campaign filter, retargeting yes/no,
-- and the ₹ rates per event (commission and billing). Vendors are the usual partners, their unique IDs are
-- AppsFlyer media sources (PIDs). Once a day the runner pulls AppsFlyer's aggregated "partners by date"
-- report for the last few days, counts each vendor PID's paid events, multiplies by the rate, and replaces
-- those days in Parivestra OS (AppsFlyer keeps correcting recent days, so we replace instead of adding).
-- The actual values (apps, events, rates) are company data: they are filled on the Setup page or by the
-- private seed file, never in this public repo.

alter table report_streams add column if not exists af_app_id     text    not null default '';
alter table report_streams add column if not exists af_events     text[]  not null default '{}';
alter table report_streams add column if not exists af_campaigns  text    not null default '';   -- blank or ALL = every campaign
alter table report_streams add column if not exists af_reattr     boolean not null default false; -- also count retargeting
alter table report_streams add column if not exists af_count_by   text    not null default 'event_counter'
  check (af_count_by in ('event_counter', 'unique_users'));
alter table report_streams add column if not exists af_rate       numeric(12,2);   -- our commission ₹ per paid event
alter table report_streams add column if not exists af_sales_rate numeric(12,2);   -- billing ₹ per paid event

grant select (af_app_id, af_events, af_campaigns, af_reattr, af_count_by, af_rate, af_sales_rate)
  on report_streams to authenticated;

-- Runner: replace a date window for one account before sending fresh numbers (AppsFlyer revises recent days)
create or replace function report_replace_window(p_key uuid, p_stream uuid, p_from date, p_to date)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform report_check_runner(p_key);
  if p_to < p_from or p_to - p_from > 31 then raise exception 'window must be 0–31 days'; end if;
  delete from report_rows where stream_id = p_stream and row_date between p_from and p_to;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function report_replace_window(uuid, uuid, date, date) from public;
grant execute on function report_replace_window(uuid, uuid, date, date) to anon, authenticated;

-- Runner config now also returns AppsFlyer accounts (no client sheet, an app ID instead)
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
      'af', case when s.af_app_id <> '' then jsonb_build_object(
              'app_id', s.af_app_id, 'events', to_jsonb(s.af_events), 'campaigns', s.af_campaigns,
              'reattr', s.af_reattr, 'count_by', s.af_count_by, 'rate', s.af_rate, 'sales_rate', s.af_sales_rate)
            end,
      'vendors', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', d.id, 'name', d.partner_name, 'ids', to_jsonb(d.identifiers),
          'pct', d.pass_pct, 'sheet_url', d.dest_sheet_url, 'tab', d.dest_tab))
        from report_destinations d where d.stream_id = s.id and d.active), '[]'::jsonb)
    ) order by s.client_name, s.sub_account)
    from report_streams s
    where s.live and (s.source_url <> '' or s.af_app_id <> '')), '[]'::jsonb);
end $$;
