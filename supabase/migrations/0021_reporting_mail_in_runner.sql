-- 0021 — Emails go out from the same runner (no separate mailer per account) + a "Send now" button
--
-- The runner already wakes every hour with the runner key. It now also asks for every account's emails that
-- are due (daily by default, at the set hour, India time), and every email someone pressed "Send now" for.
-- A small extra trigger checks "Send now" every 5 minutes, so a manual send goes out within ~5 minutes.

alter table report_email_schedules add column if not exists send_now_at timestamptz;   -- set by "Send now"
grant select (send_now_at) on report_email_schedules to authenticated;

-- "Send now" (website): anyone who can see the account
create or replace function report_request_send(p_schedule uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_dest uuid;
begin
  select destination_id into v_dest from report_email_schedules where id = p_schedule;
  if v_dest is null then raise exception 'Email not set up yet. Save it first.'; end if;
  if not report_can_see_dest(v_dest) then raise exception 'You do not have access to this account.'; end if;
  update report_email_schedules set send_now_at = now(), last_error = '' where id = p_schedule;
end $$;
revoke all on function report_request_send(uuid) from public;
grant execute on function report_request_send(uuid) to authenticated;

-- Runner: every email that is due now, or was asked for with "Send now", across all live accounts
create or replace function report_mail_jobs_all(p_key uuid, p_only_requested boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare j record; out jsonb := '[]'::jsonb; per record; v_rows jsonb;
        v_orders numeric; v_passed numeric; v_sales numeric; v_subject text; v_body text;
        v_now timestamp := now() at time zone 'Asia/Kolkata'; v_manual boolean;
begin
  perform report_check_runner(p_key);
  for j in
    select e.*, d.partner_name, s.client_name, s.sub_account, s.ingest_token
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
    end if;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb), coalesce(sum(x.orders), 0),
           coalesce(sum(x.partner_commission), 0), coalesce(sum(x.sales), 0)
      into v_rows, v_orders, v_passed, v_sales
      from report_export(j.destination_id, per.date_from, per.date_to, j.ingest_token) x;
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
      'subject', v_subject, 'body', v_body, 'rows', v_rows);
  end loop;
  return out;
end $$;
revoke all on function report_mail_jobs_all(uuid, boolean) from public;
grant execute on function report_mail_jobs_all(uuid, boolean) to anon, authenticated;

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
    update report_email_schedules set last_sent_at = now(), last_period = p_period, last_error = '', send_now_at = null where id = e.id;
  else
    update report_email_schedules set last_error = left(coalesce(p_error, 'failed'), 500), send_now_at = null where id = e.id;
  end if;
end $$;
revoke all on function report_mail_done_runner(uuid, uuid, text, boolean, int, text) from public;
grant execute on function report_mail_done_runner(uuid, uuid, text, boolean, int, text) to anon, authenticated;
