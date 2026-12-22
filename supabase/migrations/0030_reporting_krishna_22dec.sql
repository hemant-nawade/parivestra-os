-- 0030 — Krishna sir, 22 Dec (meeting):
--   1. Vendor commission in two ways: % of our commission, or % of the order value.
--   2. AppsFlyer accounts are email only: the vendor gets the report itself (no sheet, no commission),
--      filtered by campaign name and PID. A run can be asked for chosen dates, and emailed when it is done.
--   3. Uploads: a file with the latest status can replace the same dates; the vendor's email shows chosen columns.
--   4. A partner report can only be exported by someone who can see the account.

alter table report_destinations add column if not exists pct_basis text not null default 'commission';
alter table report_destinations drop constraint if exists report_destinations_pct_basis_chk;
alter table report_destinations add constraint report_destinations_pct_basis_chk check (pct_basis in ('commission', 'sales'));
alter table report_destinations add column if not exists campaigns text not null default '';   -- AppsFlyer: only these campaign names ('' = all)

alter table report_streams add column if not exists run_from date;
alter table report_streams add column if not exists run_to date;
alter table report_email_schedules add column if not exists send_from date;
alter table report_email_schedules add column if not exists send_to date;

-- 1. One place decides the vendor's money when it is a % of the order value (ingest, remap and fixes all pass here)
create or replace function report_rows_basis() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.destination_id is not null and new.pass_pct is not null
     and exists (select 1 from report_destinations where id = new.destination_id and pct_basis = 'sales') then
    new.passed_commission := round(new.sales * new.pass_pct / 100, 2);
    new.our_commission := new.gross_commission - new.passed_commission;
  end if;
  return new;
end $$;
drop trigger if exists report_rows_basis on report_rows;
create trigger report_rows_basis before insert or update on report_rows for each row execute function report_rows_basis();

-- 2. Run now, optionally for chosen dates
drop function if exists report_request_run(uuid);
create or replace function report_request_run(p_stream uuid, p_from date default null, p_to date default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not report_can_see(p_stream) then raise exception 'You do not have access to this account.'; end if;
  if (p_from is null) <> (p_to is null) then raise exception 'Pick both dates.'; end if;
  if p_to < p_from or p_to - p_from > 30 then raise exception 'Pick a range of at most 31 days, first date before the last.'; end if;
  update report_streams set run_now_at = now(), run_from = p_from, run_to = p_to where id = p_stream;
end $$;
revoke all on function report_request_run(uuid, date, date) from public;
grant execute on function report_request_run(uuid, date, date) to authenticated;

create or replace function report_take_run_jobs(p_key uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  perform report_check_runner(p_key);
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'from', run_from, 'to', run_to)), '[]'::jsonb) into out
    from report_streams where run_now_at is not null;
  update report_streams set run_now_at = null, run_from = null, run_to = null where run_now_at is not null;
  return out;
end $$;
revoke all on function report_take_run_jobs(uuid) from public;
grant execute on function report_take_run_jobs(uuid) to anon, authenticated;

-- Email the vendors of an account for chosen dates, after its run is finished
create or replace function report_request_send_dates(p_stream uuid, p_from date, p_to date) returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not report_can_see(p_stream) then raise exception 'You do not have access to this account.'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 30 then raise exception 'Pick a range of at most 31 days.'; end if;
  update report_email_schedules e set send_now_at = now(), send_from = p_from, send_to = p_to, last_error = ''
    from report_destinations d
   where d.id = e.destination_id and d.stream_id = p_stream and d.active and e.active and array_length(e.recipients, 1) > 0;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function report_request_send_dates(uuid, date, date) from public;
grant execute on function report_request_send_dates(uuid, date, date) to authenticated;

-- 3. Uploads: remove the rows of the dates in the file before loading it again
create or replace function report_replace_dates(p_stream uuid, p_from date, p_to date) returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not report_can_see(p_stream) then raise exception 'You do not have access to this account.'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 92 then raise exception 'The file covers more than 3 months; load it without replacing.'; end if;
  delete from report_rows where stream_id = p_stream and row_date between p_from and p_to;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function report_replace_dates(uuid, date, date) from public;
grant execute on function report_replace_dates(uuid, date, date) to authenticated;

create or replace function report_runner_config(p_key uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform report_check_runner(p_key);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'client', s.client_name, 'account', s.sub_account,
      'source_url', s.source_url, 'source_tab', s.source_tab,
      'columns', s.column_map, 'client_share_pct', s.client_share_pct,
      'token', s.ingest_token, 'run_hour', s.run_hour, 'sales_pct', s.sales_commission_pct,
      'email_query', nullif(s.email_query, ''), 'rate', s.af_rate,
      'af', case when s.af_app_id <> '' then jsonb_build_object(
              'app_id', s.af_app_id, 'events', to_jsonb(s.af_events), 'campaigns', s.af_campaigns,
              'reattr', s.af_reattr, 'count_by', s.af_count_by, 'rate', s.af_rate, 'sales_rate', s.af_sales_rate,
              'report_type', s.af_report_type)
            end,
      'vendors', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', d.id, 'name', d.partner_name, 'ids', to_jsonb(d.identifiers),
          'pct', d.pass_pct, 'basis', d.pct_basis, 'campaigns', d.campaigns, 'sheet_url', d.dest_sheet_url, 'tab', d.dest_tab))
        from report_destinations d where d.stream_id = s.id and d.active), '[]'::jsonb)
    ) order by s.client_name, s.sub_account)
    from report_streams s
    where s.live and (s.source_url <> '' or s.af_app_id <> '' or s.email_query <> '')), '[]'::jsonb);
end $$;

create or replace function report_mail_jobs_all(p_key uuid, p_only_requested boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare j record; out jsonb := '[]'::jsonb; per record; v_rows jsonb;
        v_orders numeric; v_passed numeric; v_sales numeric; v_subject text; v_body text;
        v_now timestamp := now() at time zone 'Asia/Kolkata'; v_manual boolean;
        v_cols text[]; v_keys text[]; v_table jsonb;
begin
  perform report_check_runner(p_key);
  for j in
    select e.*, d.partner_name, s.client_name, s.sub_account, s.ingest_token, s.af_app_id, s.af_report_type,
           s.column_map ->> 'vendor_cols' as vendor_cols, s.last_run_at, s.last_run_status, s.last_run_error
      from report_email_schedules e
      join report_destinations d on d.id = e.destination_id
      join report_streams s on s.id = d.stream_id
     where s.live and d.active and array_length(e.recipients, 1) > 0
       and (e.send_now_at is not null or (e.active and not p_only_requested))
  loop
    v_manual := j.send_now_at is not null;
    select * into per from report_period(j.frequency, v_now::date);
    if not v_manual then
      continue when extract(hour from v_now) < j.send_hour;
      continue when j.frequency = 'weekly' and extract(dow from v_now) <> j.weekday;
      continue when j.frequency = 'monthly' and extract(day from v_now) <> j.month_day;
      continue when j.last_period = per.label;
      -- AppsFlyer: if today's data pull failed, do not send vendors an empty report; it goes once a run works
      continue when j.af_app_id <> '' and j.last_run_status = 'error';
    end if;
    -- "Run for dates" + email: wait until that run is finished, and never email after a failed run
    if v_manual and j.send_from is not null then
      continue when j.last_run_at is null or j.last_run_at < j.send_now_at;
      if j.last_run_status = 'error' then
        update report_email_schedules set send_now_at = null, send_from = null, send_to = null,
               last_error = left('Not sent, the data run failed: ' || coalesce(j.last_run_error, ''), 500) where id = j.id;
        continue;
      end if;
      select j.send_from as date_from, j.send_to as date_to,
             to_char(j.send_from, 'DD Mon YYYY') || case when j.send_to > j.send_from then ' – ' || to_char(j.send_to, 'DD Mon YYYY') else '' end as label
        into per;
    end if;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb), coalesce(sum(x.orders), 0),
           coalesce(sum(x.partner_commission), 0), coalesce(sum(x.sales), 0)
      into v_rows, v_orders, v_passed, v_sales
      from report_export(j.destination_id, per.date_from, per.date_to, j.ingest_token) x;
    -- AppsFlyer: the report itself (no commission, no order value). Uploads: the columns chosen for vendors.
    v_cols := null; v_keys := null; v_table := null;
    if j.af_app_id <> '' then
      if j.af_report_type = 'aggregated' then
        v_cols := array['Date', 'Media Source (PID)', 'Campaign', 'Event Name', 'Events']; v_keys := array['date', 'identifier', 'campaign', 'event', 'orders'];
      else
        v_cols := array['Event Time', 'Event Name', 'Media Source (PID)', 'Campaign', 'Events']; v_keys := array['time', 'event', 'identifier', 'campaign', 'orders'];
      end if;
    elsif coalesce(j.vendor_cols, '') <> '' then
      v_keys := array['date', 'identifier'] || string_to_array(j.vendor_cols, '|');
      v_cols := array['Date', 'Tracking ID'] || string_to_array(j.vendor_cols, '|');
    end if;
    if v_keys is not null then
      select coalesce(jsonb_agg(t.line order by t.row_date, t.line), '[]'::jsonb) into v_table from (
        select r.row_date, (select jsonb_agg(case k when 'date' then to_char(r.row_date, 'YYYY-MM-DD')
                                             when 'time' then coalesce(nullif(r.raw ->> 'time', ''), to_char(r.row_date, 'YYYY-MM-DD'))
                                             else coalesce(r.raw ->> k, '') end order by i)
                              from unnest(v_keys) with ordinality u(k, i)) as line
          from report_rows r
         where r.destination_id = j.destination_id and r.row_date between per.date_from and per.date_to) t;
    end if;
    v_subject := j.subject; v_body := j.body;
    v_subject := replace(replace(replace(replace(v_subject, '{partner}', j.partner_name), '{client}', j.client_name), '{sub_account}', j.sub_account), '{period}', per.label);
    v_body    := replace(replace(replace(replace(v_body,    '{partner}', j.partner_name), '{client}', j.client_name), '{sub_account}', j.sub_account), '{period}', per.label);
    v_subject := replace(replace(replace(replace(v_subject, '{orders}', trim(to_char(v_orders, 'FM99,99,99,990'))),
                   '{sales}', trim(to_char(v_sales, 'FM99,99,99,990.00'))), '{passed}', trim(to_char(v_passed, 'FM99,99,99,990.00'))),
                   '{commission}', trim(to_char(v_passed, 'FM99,99,99,990.00')));
    v_body    := replace(replace(replace(replace(v_body, '{orders}', trim(to_char(v_orders, 'FM99,99,99,990'))),
                   '{sales}', trim(to_char(v_sales, 'FM99,99,99,990.00'))), '{passed}', trim(to_char(v_passed, 'FM99,99,99,990.00'))),
                   '{commission}', trim(to_char(v_passed, 'FM99,99,99,990.00')));
    out := out || jsonb_build_object(
      'schedule_id', j.id, 'period', per.label, 'manual', v_manual, 'to', j.recipients, 'cc', j.cc, 'attach_csv', j.attach_csv,
      'sender_name', coalesce(nullif(j.sender_name, ''), 'Parivestra delivery team'),
      'file_name', regexp_replace(j.client_name || '_' || j.sub_account || '_' || j.partner_name || '_' || per.label, '[^A-Za-z0-9]+', '_', 'g') || '.csv',
      'subject', v_subject, 'body', v_body, 'rows', v_rows, 'columns', to_jsonb(v_cols), 'table', v_table);
  end loop;
  return out;
end $$;

create or replace function report_mail_done_runner(p_key uuid, p_schedule uuid, p_period text,
                                                   p_ok boolean, p_rows int default 0, p_error text default '')
returns void language plpgsql security definer set search_path = public as $$
declare e report_email_schedules;
begin
  perform report_check_runner(p_key);
  select * into e from report_email_schedules where id = p_schedule;
  if e.id is null then raise exception 'schedule not found'; end if;
  insert into report_email_log (schedule_id, period, sent_to, rows_count, status, error)
  values (e.id, p_period, e.recipients, coalesce(p_rows, 0), case when p_ok then 'sent' else 'failed' end, coalesce(p_error, ''));
  if p_ok then
    update report_email_schedules set last_sent_at = now(), last_error = '', send_now_at = null, send_from = null, send_to = null,
           last_period = case when e.send_from is null then p_period else last_period end   -- a chosen date range never blocks the daily email
     where id = e.id;
  else
    update report_email_schedules set last_error = left(coalesce(p_error, 'failed'), 500), send_now_at = null, send_from = null, send_to = null where id = e.id;
  end if;
end $$;

-- 4. same function as 0011, plus the access check
create or replace function report_export(p_destination uuid, p_from date, p_to date, p_token uuid default null)
returns table (row_date date, identifier text, orders numeric, sales numeric, partner_commission numeric, pass_pct numeric)
language plpgsql security definer set search_path = public as $$
declare d report_destinations; s report_streams;
begin
  select * into d from report_destinations where id = p_destination;
  if d.id is null then raise exception 'partner not found'; end if;
  select * into s from report_streams where id = d.stream_id;
  if p_token is not null then
    if p_token <> s.ingest_token then raise exception 'invalid key'; end if;
  elsif auth.uid() is null or not report_can_see(s.id) then
    raise exception 'You do not have access to this account.';
  end if;
  return query
    select r.row_date, r.identifier, sum(r.orders), sum(r.sales), sum(r.passed_commission), max(r.pass_pct)
      from report_rows r
     where r.destination_id = d.id and r.row_date between p_from and p_to
     group by r.row_date, r.identifier
     order by r.row_date, r.identifier;
end $$;
