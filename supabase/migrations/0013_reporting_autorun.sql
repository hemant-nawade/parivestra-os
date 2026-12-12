-- 0013 — Automatic client → vendor runner (Krishna sir, 11 Dec meeting)
--
-- One central Apps Script reads every "link" from here each day:
--   client sheet (+ tab) → filter rows by the vendor's unique IDs → vendor commission → vendor's sheet.
-- No manual CSV upload. Non-technical people only fill a form on the website.
--
-- Commission rule: client gives us X% (Hypd = 70%). The vendor gets Y% of OUR share.
--   our gross   = commission in client sheet × X%
--   vendor gets = our gross × Y%
--   we keep     = our gross − vendor

-- ---------------------------------------------------------------------------
-- New columns
-- ---------------------------------------------------------------------------
alter table report_streams add column if not exists source_tab text not null default '';
alter table report_streams add column if not exists client_share_pct numeric not null default 100
  check (client_share_pct > 0 and client_share_pct <= 100);
alter table report_streams add column if not exists last_run_at timestamptz;
alter table report_streams add column if not exists last_run_status text not null default '';
alter table report_streams add column if not exists last_run_error text not null default '';

alter table report_destinations add column if not exists dest_sheet_url text not null default '';
alter table report_destinations add column if not exists dest_tab text not null default 'Parivestra report';
alter table report_destinations add column if not exists last_delivered_at timestamptz;
alter table report_destinations add column if not exists last_status text not null default '';
alter table report_destinations add column if not exists last_rows int;
alter table report_destinations add column if not exists last_error text not null default '';

-- members may read the new columns (ingest_token stays hidden, see 0009)
grant select (source_tab, client_share_pct, last_run_at, last_run_status, last_run_error)
  on report_streams to authenticated;

-- Hypd gives us 70%
update report_streams set client_share_pct = 70 where client_name = 'Hypd' and client_share_pct = 100;

-- ---------------------------------------------------------------------------
-- Ingest: apply the client share before the vendor split
-- ---------------------------------------------------------------------------
create or replace function report_ingest(p_stream uuid, p_rows jsonb, p_source text default 'upload',
                                         p_token uuid default null, p_file text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s report_streams; v_run uuid; r jsonb; v_id text; v_date date; v_dest report_destinations;
  v_gross numeric; v_orders numeric; v_sales numeric; v_pct numeric; v_hash text;
  v_matches int; n_in int := 0; n_new int := 0; n_dup int := 0; n_unmapped int := 0; n_bad int := 0;
begin
  select * into s from report_streams where id = p_stream;
  if s.id is null then raise exception 'stream not found'; end if;
  if p_token is not null then
    if p_token <> s.ingest_token then raise exception 'invalid ingest token'; end if;
  elsif not is_lead_or_admin() then
    raise exception 'Only a lead or admin can load data.';
  end if;
  if not s.live then raise exception 'This pipeline is switched off. Switch it on first.'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be a JSON array'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Send at most 5000 rows at a time.'; end if;

  insert into report_runs (stream_id, source, file_name, started_by)
  values (s.id, coalesce(nullif(p_source, ''), 'upload'), coalesce(p_file, ''), auth.uid())
  returning id into v_run;

  for r in select * from jsonb_array_elements(p_rows) loop
    n_in := n_in + 1;
    v_id := report_clean_id(r ->> 'identifier');
    begin
      v_date := (r ->> 'date')::date;
    exception when others then v_date := null;
    end;
    begin
      v_gross  := coalesce(nullif(regexp_replace(r ->> 'commission', '[^0-9.\-]', '', 'g'), '')::numeric, 0);
      v_orders := coalesce(nullif(regexp_replace(r ->> 'orders', '[^0-9.\-]', '', 'g'), '')::numeric, 0);
      v_sales  := coalesce(nullif(regexp_replace(r ->> 'sales', '[^0-9.\-]', '', 'g'), '')::numeric, 0);
    exception when others then v_date := null;
    end;
    -- our share of the client's commission (e.g. Hypd 70%)
    v_gross := round(v_gross * coalesce(s.client_share_pct, 100) / 100, 2);
    if v_date is null then
      n_bad := n_bad + 1;
      insert into report_qc_issues (stream_id, run_id, kind, identifier, detail, raw)
      values (s.id, v_run, 'bad_date', v_id, 'Date or number could not be read', r);
      continue;
    end if;
    if v_gross < 0 or v_sales < 0 then
      insert into report_qc_issues (stream_id, run_id, kind, identifier, detail, raw)
      values (s.id, v_run, 'negative_value', v_id, 'Negative commission or sales (check if this is a reversal)', r);
    end if;

    v_hash := md5(r::text);

    v_dest := null;
    select count(*) into v_matches from report_destinations
     where stream_id = s.id and active and v_id <> '' and v_id = any (identifiers);
    if v_matches = 1 then
      select * into v_dest from report_destinations
       where stream_id = s.id and active and v_id = any (identifiers);
    end if;
    v_pct := coalesce(v_dest.pass_pct, s.default_pass_pct);

    begin
      insert into report_rows (stream_id, destination_id, run_id, row_date, identifier, orders, sales,
                               gross_commission, pass_pct, passed_commission, our_commission, row_hash, raw)
      values (s.id, v_dest.id, v_run, v_date, v_id, v_orders, v_sales, v_gross, v_pct,
              case when v_dest.id is null or v_pct is null then 0 else round(v_gross * v_pct / 100, 2) end,
              case when v_dest.id is null or v_pct is null then 0 else round(v_gross - v_gross * v_pct / 100, 2) end,
              v_hash, r);
      n_new := n_new + 1;
      if v_dest.id is null then
        n_unmapped := n_unmapped + 1;
        insert into report_qc_issues (stream_id, run_id, kind, identifier, detail, raw)
        values (s.id, v_run, case when v_matches > 1 then 'ambiguous_id' else 'unmapped_id' end, v_id,
                case when v_id = '' then 'Row has no tracking ID'
                     when v_matches > 1 then 'This ID belongs to ' || v_matches || ' partners on this stream; fix the mapping'
                     else 'No partner has this ID on this stream' end, r);
      elsif v_pct is null then
        insert into report_qc_issues (stream_id, run_id, kind, identifier, detail, raw)
        values (s.id, v_run, 'no_pass_pct', v_id, 'Partner ' || v_dest.partner_name || ' has no commission % set', r);
      end if;
    exception when unique_violation then
      n_dup := n_dup + 1;
    end;
  end loop;

  update report_runs
     set status = 'done', rows_in = n_in, rows_new = n_new, rows_duplicate = n_dup,
         rows_unmapped = n_unmapped, rows_bad = n_bad, finished_at = now()
   where id = v_run;

  insert into events (type, source_module, payload, actor_id)
  values ('reporting.ingested', 'reporting',
          jsonb_build_object('stream_id', s.id, 'run_id', v_run, 'new', n_new, 'duplicate', n_dup, 'unmapped', n_unmapped), auth.uid());

  return jsonb_build_object('run_id', v_run, 'rows_in', n_in, 'rows_new', n_new, 'rows_duplicate', n_dup,
                            'rows_unmapped', n_unmapped, 'rows_bad', n_bad);
end $$;
revoke all on function report_ingest(uuid, jsonb, text, uuid, text) from public;
grant execute on function report_ingest(uuid, jsonb, text, uuid, text) to authenticated, anon;

-- ---------------------------------------------------------------------------
-- One key for the central runner script (admin can see it on the Setup page)
-- ---------------------------------------------------------------------------
create table if not exists report_runner (
  id   boolean primary key default true check (id),
  key  uuid not null default gen_random_uuid()
);
insert into report_runner (id) values (true) on conflict do nothing;
alter table report_runner enable row level security;   -- no policies: only via functions below

create or replace function report_runner_key() returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only an admin can see the runner key.'; end if;
  return (select key from report_runner);
end $$;
revoke all on function report_runner_key() from public;
grant execute on function report_runner_key() to authenticated;

create or replace function report_check_runner(p_key uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_key is null or p_key <> (select key from report_runner) then
    raise exception 'invalid runner key';
  end if;
end $$;
revoke all on function report_check_runner(uuid) from public;

-- Everything the runner needs: every live client sheet and its vendors.
create or replace function report_runner_config(p_key uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform report_check_runner(p_key);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'client', s.client_name, 'account', s.sub_account,
      'source_url', s.source_url, 'source_tab', s.source_tab,
      'columns', s.column_map, 'client_share_pct', s.client_share_pct,
      'token', s.ingest_token,
      'vendors', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', d.id, 'name', d.partner_name, 'ids', to_jsonb(d.identifiers),
          'pct', d.pass_pct, 'sheet_url', d.dest_sheet_url, 'tab', d.dest_tab))
        from report_destinations d where d.stream_id = s.id and d.active), '[]'::jsonb)
    ) order by s.client_name, s.sub_account)
    from report_streams s
    where s.live and s.source_url <> ''), '[]'::jsonb);
end $$;
revoke all on function report_runner_config(uuid) from public;
grant execute on function report_runner_config(uuid) to anon, authenticated;

-- The runner reports back after each client sheet and each vendor.
create table if not exists report_delivery_log (
  id              uuid primary key default gen_random_uuid(),
  stream_id       uuid references report_streams (id) on delete cascade,
  destination_id  uuid references report_destinations (id) on delete cascade,
  status          text not null,            -- ok | error
  rows_written    int,
  detail          text not null default '',
  at              timestamptz not null default now()
);
alter table report_delivery_log enable row level security;
drop policy if exists report_delivery_log_read on report_delivery_log;
create policy report_delivery_log_read on report_delivery_log for select to authenticated using (true);

create or replace function report_runner_done(p_key uuid, p_stream uuid, p_dest uuid,
                                              p_status text, p_rows int default null, p_detail text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  perform report_check_runner(p_key);
  if p_status not in ('ok', 'error') then raise exception 'status must be ok or error'; end if;
  insert into report_delivery_log (stream_id, destination_id, status, rows_written, detail)
  values (p_stream, p_dest, p_status, p_rows, left(coalesce(p_detail, ''), 1000));
  if p_dest is not null then
    update report_destinations
       set last_delivered_at = now(), last_status = p_status, last_rows = p_rows,
           last_error = case when p_status = 'error' then left(coalesce(p_detail, ''), 500) else '' end
     where id = p_dest;
  elsif p_stream is not null then
    update report_streams
       set last_run_at = now(), last_run_status = p_status,
           last_run_error = case when p_status = 'error' then left(coalesce(p_detail, ''), 500) else '' end
     where id = p_stream;
  end if;
end $$;
revoke all on function report_runner_done(uuid, uuid, uuid, text, int, text) from public;
grant execute on function report_runner_done(uuid, uuid, uuid, text, int, text) to anon, authenticated;
