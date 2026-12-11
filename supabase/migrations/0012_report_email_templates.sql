-- 0012 · Email templates from the mails vendors get today (shared by Krishna sir, 11 Dec 2026)
--   Delivery team (sheet / CRM reports, e.g. "Parivestra <> Performance Footfall | Hypd SF"):
--     "Please find attached the report for Hypd SF for 10 Dec 2026.
--      We recorded total sales of INR 1,51,839.45 across 304 orders yesterday."
--   AppsFlyer Stats (Type 3, e.g. "Parivestra <> Affalliances | AppsFlyer Stats"):
--     "Please find the AppsFlyer reports up to 3rd December, 2026."
-- Adds a sender name, the {sales} tag, and these two as defaults. Safe to re-run.

alter table report_email_schedules add column if not exists sender_name text not null default 'Parivestra delivery team';

alter table report_email_schedules alter column subject set default 'Parivestra <> {partner} | {client} {sub_account}';
alter table report_email_schedules alter column body set default
  E'Hi,\n\nPlease find attached the report for {client} {sub_account} for {period}.\n\nWe recorded total sales of INR {sales} across {orders} orders.\n\nRegards,\nParivestra delivery team';

-- Mailer jobs: same as 0011, plus {sales}, {commission} (alias of {passed}) and the sender name.
create or replace function report_mail_jobs(p_stream uuid, p_token uuid, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s report_streams; j record; out jsonb := '[]'::jsonb; per record; v_rows jsonb;
        v_orders numeric; v_passed numeric; v_sales numeric; v_subject text; v_body text;
        v_now timestamp := now() at time zone 'Asia/Kolkata';
begin
  select * into s from report_streams where id = p_stream;
  if s.id is null or p_token is null or p_token <> s.ingest_token then raise exception 'invalid key'; end if;
  if not s.live then return out; end if;
  for j in
    select e.*, d.partner_name from report_email_schedules e
      join report_destinations d on d.id = e.destination_id
     where d.stream_id = s.id and e.active and d.active and array_length(e.recipients, 1) > 0
  loop
    select * into per from report_period(j.frequency, v_now::date);
    if not p_force then
      continue when extract(hour from v_now) < j.send_hour;
      continue when j.frequency = 'weekly' and extract(dow from v_now) <> j.weekday;
      continue when j.frequency = 'monthly' and extract(day from v_now) <> j.month_day;
      continue when j.last_period = per.label;
    end if;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb), coalesce(sum(x.orders), 0),
           coalesce(sum(x.partner_commission), 0), coalesce(sum(x.sales), 0)
      into v_rows, v_orders, v_passed, v_sales
      from report_export(j.destination_id, per.date_from, per.date_to, p_token) x;
    v_subject := j.subject; v_body := j.body;
    v_subject := replace(replace(replace(replace(v_subject, '{partner}', j.partner_name), '{client}', s.client_name), '{sub_account}', s.sub_account), '{period}', per.label);
    v_body    := replace(replace(replace(replace(v_body,    '{partner}', j.partner_name), '{client}', s.client_name), '{sub_account}', s.sub_account), '{period}', per.label);
    v_subject := replace(replace(replace(replace(v_subject, '{orders}', trim(to_char(v_orders, 'FM99,99,99,990'))),
                   '{sales}', trim(to_char(v_sales, 'FM99,99,99,990.00'))), '{passed}', trim(to_char(v_passed, 'FM99,99,99,990.00'))),
                   '{commission}', trim(to_char(v_passed, 'FM99,99,99,990.00')));
    v_body    := replace(replace(replace(replace(v_body, '{orders}', trim(to_char(v_orders, 'FM99,99,99,990'))),
                   '{sales}', trim(to_char(v_sales, 'FM99,99,99,990.00'))), '{passed}', trim(to_char(v_passed, 'FM99,99,99,990.00'))),
                   '{commission}', trim(to_char(v_passed, 'FM99,99,99,990.00')));
    out := out || jsonb_build_object(
      'schedule_id', j.id, 'period', per.label, 'to', j.recipients, 'cc', j.cc, 'attach_csv', j.attach_csv,
      'sender_name', coalesce(nullif(j.sender_name, ''), 'Parivestra delivery team'),
      'file_name', regexp_replace(s.client_name || '_' || s.sub_account || '_' || j.partner_name || '_' || per.label, '[^A-Za-z0-9]+', '_', 'g') || '.csv',
      'subject', v_subject, 'body', v_body, 'rows', v_rows);
  end loop;
  return out;
end $$;
revoke all on function report_mail_jobs(uuid, uuid, boolean) from public;
grant execute on function report_mail_jobs(uuid, uuid, boolean) to anon, authenticated;
