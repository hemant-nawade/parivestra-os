-- 0011 · Reporting: Master view (demand × supply, down to PID) + Reports (CSV, email automation)
-- From the 11 Dec review: three parts — Add accounts · Master view · Reports.
--   * Master view = the Reporting Logic sheet as a live matrix: every demand account against every
--     supply partner, today / this week / this month, down to the PID / tracking ID.
--   * Reports = view or download a partner's CSV, and switch on email automation with a frequency
--     (daily by default; weekly / monthly too). Mails go out through Apps Script (MailApp) on the
--     company's Google account, the same way vendors get reports today.
-- Safe to re-run.

-- ── Matrix views ─────────────────────────────────────────────────────────────────────────────
-- today = today's date · week = last 7 days · month = month to date
create or replace view v_report_matrix with (security_invoker = true) as
select d.stream_id, d.id as destination_id, d.partner_name, d.pass_pct, d.active,
       coalesce(sum(r.gross_commission)  filter (where r.row_date = current_date), 0) as gross_today,
       coalesce(sum(r.passed_commission) filter (where r.row_date = current_date), 0) as passed_today,
       coalesce(sum(r.our_commission)    filter (where r.row_date = current_date), 0) as ours_today,
       coalesce(sum(r.orders)            filter (where r.row_date = current_date), 0) as orders_today,
       coalesce(sum(r.gross_commission)  filter (where r.row_date > current_date - 7), 0) as gross_week,
       coalesce(sum(r.passed_commission) filter (where r.row_date > current_date - 7), 0) as passed_week,
       coalesce(sum(r.our_commission)    filter (where r.row_date > current_date - 7), 0) as ours_week,
       coalesce(sum(r.orders)            filter (where r.row_date > current_date - 7), 0) as orders_week,
       coalesce(sum(r.gross_commission)  filter (where r.row_date >= date_trunc('month', current_date)), 0) as gross_month,
       coalesce(sum(r.passed_commission) filter (where r.row_date >= date_trunc('month', current_date)), 0) as passed_month,
       coalesce(sum(r.our_commission)    filter (where r.row_date >= date_trunc('month', current_date)), 0) as ours_month,
       coalesce(sum(r.orders)            filter (where r.row_date >= date_trunc('month', current_date)), 0) as orders_month,
       max(r.row_date) as last_data_date
  from report_destinations d
  left join report_rows r on r.destination_id = d.id and r.row_date >= least(date_trunc('month', current_date)::date, current_date - 7)
 group by d.id;

-- PID / tracking-ID level, including rows that have no partner yet (destination_id null)
create or replace view v_report_pid with (security_invoker = true) as
select r.stream_id, r.destination_id, r.identifier,
       coalesce(sum(r.gross_commission)  filter (where r.row_date = current_date), 0) as gross_today,
       coalesce(sum(r.passed_commission) filter (where r.row_date = current_date), 0) as passed_today,
       coalesce(sum(r.orders)            filter (where r.row_date = current_date), 0) as orders_today,
       coalesce(sum(r.gross_commission)  filter (where r.row_date > current_date - 7), 0) as gross_week,
       coalesce(sum(r.passed_commission) filter (where r.row_date > current_date - 7), 0) as passed_week,
       coalesce(sum(r.orders)            filter (where r.row_date > current_date - 7), 0) as orders_week,
       coalesce(sum(r.gross_commission)  filter (where r.row_date >= date_trunc('month', current_date)), 0) as gross_month,
       coalesce(sum(r.passed_commission) filter (where r.row_date >= date_trunc('month', current_date)), 0) as passed_month,
       coalesce(sum(r.orders)            filter (where r.row_date >= date_trunc('month', current_date)), 0) as orders_month,
       max(r.row_date) as last_data_date
  from report_rows r
 where r.row_date >= least(date_trunc('month', current_date)::date, current_date - 7)
 group by r.stream_id, r.destination_id, r.identifier;

grant select on v_report_matrix, v_report_pid to authenticated;

-- ── Email automation ─────────────────────────────────────────────────────────────────────────
create table if not exists report_email_schedules (
  id              uuid primary key default gen_random_uuid(),
  destination_id  uuid not null references report_destinations (id) on delete cascade,
  recipients      text[] not null default '{}',
  cc              text[] not null default '{}',
  frequency       text not null default 'daily' check (frequency in ('daily', 'weekly', 'monthly')),
  send_hour       smallint not null default 10 check (send_hour between 0 and 23),  -- IST hour
  weekday         smallint not null default 1 check (weekday between 0 and 6),      -- for weekly: 0 Sun … 6 Sat
  month_day       smallint not null default 1 check (month_day between 1 and 28),   -- for monthly
  subject         text not null default '{partner} × {client} · {sub_account} report · {period}',
  body            text not null default E'Hi {partner} team,\n\nPlease find attached the {client} {sub_account} report for {period}.\n\nOrders: {orders}\nCommission: ₹{passed}\n\nRegards,\nParivestra Reporting',
  attach_csv      boolean not null default true,
  active          boolean not null default true,
  last_sent_at    timestamptz,
  last_period     text not null default '',
  last_error      text not null default '',
  created_by      uuid references profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists report_email_schedules_dest_uq on report_email_schedules (destination_id);

create table if not exists report_email_log (
  id           uuid primary key default gen_random_uuid(),
  schedule_id  uuid not null references report_email_schedules (id) on delete cascade,
  period       text not null,
  sent_to      text[] not null default '{}',
  rows_count   int not null default 0,
  status       text not null check (status in ('sent', 'failed')),
  error        text not null default '',
  sent_at      timestamptz not null default now()
);

drop trigger if exists report_email_schedules_touch on report_email_schedules;
create trigger report_email_schedules_touch before update on report_email_schedules for each row execute function report_touch();

alter table report_email_schedules enable row level security;
alter table report_email_log enable row level security;
drop policy if exists report_email_schedules_read on report_email_schedules;
create policy report_email_schedules_read on report_email_schedules for select to authenticated using (true);
drop policy if exists report_email_schedules_write on report_email_schedules;
create policy report_email_schedules_write on report_email_schedules for all to authenticated
  using (is_lead_or_admin()) with check (is_lead_or_admin());
drop policy if exists report_email_log_read on report_email_log;
create policy report_email_log_read on report_email_log for select to authenticated using (true);
grant select, insert, update, delete on report_email_schedules to authenticated;
grant select on report_email_log to authenticated;

-- ── Period of a schedule (what the next mail should cover) ───────────────────────────────────
-- daily = yesterday · weekly = the 7 days before today · monthly = last calendar month
create or replace function report_period(p_frequency text, p_today date default (now() at time zone 'Asia/Kolkata')::date)
returns table (date_from date, date_to date, label text) language sql immutable as $$
  select case p_frequency when 'daily' then p_today - 1 when 'weekly' then p_today - 7
              else (date_trunc('month', p_today) - interval '1 month')::date end,
         case p_frequency when 'monthly' then (date_trunc('month', p_today) - interval '1 day')::date else p_today - 1 end,
         case p_frequency when 'daily' then to_char(p_today - 1, 'DD Mon YYYY')
              when 'weekly' then to_char(p_today - 7, 'DD Mon') || ' – ' || to_char(p_today - 1, 'DD Mon YYYY')
              else to_char(date_trunc('month', p_today) - interval '1 month', 'Mon YYYY') end;
$$;

-- ── CSV export: one partner's rows for a date range ──────────────────────────────────────────
-- Signed-in users (UI) or Apps Script with the stream's ingest token.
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
  elsif auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  return query
    select r.row_date, r.identifier, sum(r.orders), sum(r.sales), sum(r.passed_commission), max(r.pass_pct)
      from report_rows r
     where r.destination_id = d.id and r.row_date between p_from and p_to
     group by r.row_date, r.identifier
     order by r.row_date, r.identifier;
end $$;
revoke all on function report_export(uuid, date, date, uuid) from public;
grant execute on function report_export(uuid, date, date, uuid) to authenticated, anon;

-- ── Mailer: Apps Script asks "what is due now?" and reports back ─────────────────────────────
-- Returns, for one stream, the schedules due at this hour that have not been sent for their period,
-- with the filled subject/body and the CSV rows. Apps Script sends with MailApp, then calls report_mail_done.
create or replace function report_mail_jobs(p_stream uuid, p_token uuid, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s report_streams; j record; out jsonb := '[]'::jsonb; per record; v_rows jsonb; v_orders numeric; v_passed numeric;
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
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb), coalesce(sum(x.orders), 0), coalesce(sum(x.partner_commission), 0)
      into v_rows, v_orders, v_passed
      from report_export(j.destination_id, per.date_from, per.date_to, p_token) x;
    out := out || jsonb_build_object(
      'schedule_id', j.id, 'period', per.label, 'to', j.recipients, 'cc', j.cc, 'attach_csv', j.attach_csv,
      'file_name', regexp_replace(j.partner_name || '_' || s.client_name || '_' || s.sub_account || '_' || per.label, '[^A-Za-z0-9]+', '_', 'g') || '.csv',
      'subject', replace(replace(replace(replace(replace(replace(j.subject,
                   '{partner}', j.partner_name), '{client}', s.client_name), '{sub_account}', s.sub_account),
                   '{period}', per.label), '{orders}', v_orders::text), '{passed}', to_char(v_passed, 'FM99,99,99,990.00')),
      'body', replace(replace(replace(replace(replace(replace(j.body,
                   '{partner}', j.partner_name), '{client}', s.client_name), '{sub_account}', s.sub_account),
                   '{period}', per.label), '{orders}', v_orders::text), '{passed}', to_char(v_passed, 'FM99,99,99,990.00')),
      'rows', v_rows);
  end loop;
  return out;
end $$;
revoke all on function report_mail_jobs(uuid, uuid, boolean) from public;
grant execute on function report_mail_jobs(uuid, uuid, boolean) to anon, authenticated;

create or replace function report_mail_done(p_stream uuid, p_token uuid, p_schedule uuid, p_period text,
                                            p_ok boolean, p_rows int default 0, p_error text default '')
returns void language plpgsql security definer set search_path = public as $$
declare s report_streams; e report_email_schedules;
begin
  select * into s from report_streams where id = p_stream;
  if s.id is null or p_token is null or p_token <> s.ingest_token then raise exception 'invalid key'; end if;
  select e2.* into e from report_email_schedules e2 join report_destinations d on d.id = e2.destination_id
   where e2.id = p_schedule and d.stream_id = s.id;
  if e.id is null then raise exception 'schedule not found on this stream'; end if;
  insert into report_email_log (schedule_id, period, sent_to, rows_count, status, error)
  values (e.id, p_period, e.recipients, coalesce(p_rows, 0), case when p_ok then 'sent' else 'failed' end, coalesce(p_error, ''));
  if p_ok then
    update report_email_schedules set last_sent_at = now(), last_period = p_period, last_error = '' where id = e.id;
  else
    update report_email_schedules set last_error = left(coalesce(p_error, 'failed'), 500) where id = e.id;
  end if;
end $$;
revoke all on function report_mail_done(uuid, uuid, uuid, text, boolean, int, text) from public;
grant execute on function report_mail_done(uuid, uuid, uuid, text, boolean, int, text) to anon, authenticated;

-- ── New demand accounts from the 11 Dec review (AppsFlyer, Type 3); partners added in "Add accounts" ──
insert into report_streams (client_name, sub_account, pipeline_type, source_label, source_url, how_it_runs)
values
  ('EaseMyTrip', 'AppsFlyer', 3, 'AppsFlyer', 'https://hq1.appsflyer.com/', 'Started Dec 2026; AppsFlyer (Type 3)'),
  ('Google', 'AppsFlyer', 3, 'AppsFlyer', 'https://hq1.appsflyer.com/', 'AppsFlyer (Type 3)')
on conflict do nothing;
