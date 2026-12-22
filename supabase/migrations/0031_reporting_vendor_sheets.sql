-- 0031 — Google Sheets for vendors of upload / portal-helper accounts (Krishna sir, 22 Dec, 2nd round):
--   * a vendor without an email gets its own Google Sheet; the runner creates it and fills it after every upload
--   * the vendor sees chosen columns, or the whole file "as downloaded from the dashboard" (vendor_cols = '*')
--   * the portal helper replaces the day it sends, so sending the same day again never doubles it

alter table report_destinations add column if not exists sheet_auto boolean not null default false;   -- create a sheet when there is no link

-- What a vendor sees of its rows: used by the email and by the sheet. Empty 'columns' = the standard email table.
create or replace function report_vendor_table(p_dest uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s report_streams; v_cols text[]; v_keys text[]; v_table jsonb; c text; h text;
begin
  select st.* into s from report_streams st join report_destinations d on d.stream_id = st.id where d.id = p_dest;
  c := coalesce(s.column_map ->> 'vendor_cols', ''); h := coalesce(s.column_map ->> 'file_header', '');
  if s.af_app_id <> '' then
    if s.af_report_type = 'aggregated' then
      v_cols := array['Date', 'Media Source (PID)', 'Campaign', 'Event Name', 'Events']; v_keys := array['date', 'identifier', 'campaign', 'event', 'orders'];
    else
      v_cols := array['Event Time', 'Event Name', 'Media Source (PID)', 'Campaign', 'Events']; v_keys := array['time', 'event', 'identifier', 'campaign', 'orders'];
    end if;
  elsif c = '*' and h <> '' then
    v_keys := string_to_array(h, '|'); v_cols := v_keys;                      -- as downloaded
  elsif c not in ('', '*') then
    v_keys := array['date', 'identifier'] || string_to_array(c, '|');
    v_cols := array['Date', 'Tracking ID'] || string_to_array(c, '|');
  else
    return '{}'::jsonb;
  end if;
  select coalesce(jsonb_agg(t.line order by t.row_date, t.line), '[]'::jsonb) into v_table from (
    select r.row_date, (select jsonb_agg(case k when 'date' then to_char(r.row_date, 'YYYY-MM-DD')
                                         when 'time' then coalesce(nullif(r.raw ->> 'time', ''), to_char(r.row_date, 'YYYY-MM-DD'))
                                         else coalesce(r.raw ->> k, '') end order by i)
                          from unnest(v_keys) with ordinality u(k, i)) as line
      from report_rows r
     where r.destination_id = p_dest and r.row_date between p_from and p_to) t;
  return jsonb_build_object('columns', to_jsonb(v_cols), 'table', v_table);
end $$;
revoke all on function report_vendor_table(uuid, date, date) from public, anon, authenticated;   -- only used inside the functions below

create or replace function report_mail_jobs_all(p_key uuid, p_only_requested boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare j record; out jsonb := '[]'::jsonb; per record; v_rows jsonb;
        v_orders numeric; v_passed numeric; v_sales numeric; v_subject text; v_body text;
        v_now timestamp := now() at time zone 'Asia/Kolkata'; v_manual boolean;
        v_view jsonb;
begin
  perform report_check_runner(p_key);
  for j in
    select e.*, d.partner_name, s.client_name, s.sub_account, s.ingest_token, s.af_app_id, s.af_report_type,
           s.last_run_at, s.last_run_status, s.last_run_error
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
    v_view := report_vendor_table(j.destination_id, per.date_from, per.date_to);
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
      'subject', v_subject, 'body', v_body, 'rows', v_rows, 'columns', v_view -> 'columns', 'table', v_view -> 'table');
  end loop;
  return out;
end $$;

-- Runner: which vendor sheets need writing now (new data since the last write, a sheet still to create, or "Update sheets" pressed)
create or replace function report_sheet_jobs(p_key uuid, p_streams uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform report_check_runner(p_key);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'vendor', d.partner_name, 'client', s.client_name, 'account', s.sub_account,
                                        'sheet_url', d.dest_sheet_url, 'tab', d.dest_tab) order by s.client_name, d.partner_name)
      from report_destinations d join report_streams s on s.id = d.stream_id
     where s.live and d.active and s.source_url = '' and s.af_app_id = '' and s.email_query = ''
       and (d.dest_sheet_url <> '' or d.sheet_auto)
       and (s.id = any (p_streams)
            or (d.dest_sheet_url = '' and d.last_status <> 'error')
            or exists (select 1 from report_runs r where r.stream_id = s.id and r.status = 'done'
                        and r.finished_at > coalesce(d.last_delivered_at, '-infinity')))), '[]'::jsonb);
end $$;
revoke all on function report_sheet_jobs(uuid, uuid[]) from public;
grant execute on function report_sheet_jobs(uuid, uuid[]) to anon, authenticated;

create or replace function report_sheet_created(p_key uuid, p_dest uuid, p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform report_check_runner(p_key);
  if p_url not like 'https://docs.google.com/spreadsheets/%' then raise exception 'not a Google Sheet link'; end if;
  update report_destinations set dest_sheet_url = p_url where id = p_dest and dest_sheet_url = '';
end $$;
revoke all on function report_sheet_created(uuid, uuid, text) from public;
grant execute on function report_sheet_created(uuid, uuid, text) to anon, authenticated;

-- Rows for one vendor sheet: this month and last month
create or replace function report_sheet_rows(p_key uuid, p_dest uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb; v_from date := (date_trunc('month', now() at time zone 'Asia/Kolkata') - interval '1 month')::date;
begin
  perform report_check_runner(p_key);
  v := report_vendor_table(p_dest, v_from, date '2999-12-31');
  if v ? 'columns' then return v; end if;
  return jsonb_build_object('columns', jsonb_build_array('Date', 'Tracking ID', 'Orders'), 'table', coalesce((
    select jsonb_agg(jsonb_build_array(to_char(x.row_date, 'YYYY-MM-DD'), x.identifier, x.n) order by x.row_date, x.identifier)
      from (select row_date, identifier, sum(orders) as n from report_rows
             where destination_id = p_dest and row_date >= v_from group by 1, 2) x), '[]'::jsonb));
end $$;
revoke all on function report_sheet_rows(uuid, uuid) from public;
grant execute on function report_sheet_rows(uuid, uuid) to anon, authenticated;

-- Portal helper: the file it is about to send replaces that day; it also tells us the file's own columns
create or replace function report_helper_replace(p_stream uuid, p_token uuid, p_from date, p_to date, p_header text default '') returns integer
language plpgsql security definer set search_path = public as $$
declare s report_streams; n int;
begin
  select * into s from report_streams where id = p_stream;
  if s.id is null or p_token is null or p_token <> s.ingest_token then raise exception 'invalid ingest token'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 31 then raise exception 'at most 31 days at a time'; end if;
  if coalesce(p_header, '') <> '' then
    update report_streams set column_map = column_map || jsonb_build_object('file_header', p_header,
           'vendor_cols', coalesce(nullif(column_map ->> 'vendor_cols', ''), '*')) where id = p_stream;
  end if;
  delete from report_rows where stream_id = p_stream and row_date between p_from and p_to;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function report_helper_replace(uuid, uuid, date, date, text) from public;
grant execute on function report_helper_replace(uuid, uuid, date, date, text) to anon, authenticated;
