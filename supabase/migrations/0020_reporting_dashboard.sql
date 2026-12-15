-- 0020 — Dashboard like the Business Snapshot / Executive Insights sheet (Krishna sir, 14 Dec evening)
-- Clients and vendors shown separately; numbers only (no on/off here — that lives on Setup).
-- All periods in India time. Views are security_invoker, so members see only their accounts.

create or replace view v_report_dash_clients with (security_invoker = true) as
with d as (
  select public.today_ist() as today,
         date_trunc('month', public.today_ist())::date as m0,
         (date_trunc('month', public.today_ist()) - interval '1 month')::date as pm0,
         (public.today_ist() - interval '1 month')::date as pm_same
)
select s.id as stream_id, s.client_name, s.sub_account, s.pipeline_type, s.live, s.af_app_id <> '' as is_appsflyer,
  coalesce(sum(r.gross_commission) filter (where r.row_date = d.today - 1), 0)            as gross_yesterday,
  coalesce(sum(r.our_commission)   filter (where r.row_date = d.today - 1), 0)            as ours_yesterday,
  coalesce(sum(r.orders)           filter (where r.row_date = d.today - 1), 0)            as orders_yesterday,
  coalesce(sum(r.gross_commission) filter (where r.row_date > d.today - 7), 0)            as gross_week,
  coalesce(sum(r.our_commission)   filter (where r.row_date > d.today - 7), 0)            as ours_week,
  coalesce(sum(r.orders)           filter (where r.row_date > d.today - 7), 0)            as orders_week,
  coalesce(sum(r.gross_commission) filter (where r.row_date > d.today - 14 and r.row_date <= d.today - 7), 0) as gross_last_week,
  coalesce(sum(r.gross_commission) filter (where r.row_date >= d.m0), 0)                  as gross_month,
  coalesce(sum(r.our_commission)   filter (where r.row_date >= d.m0), 0)                  as ours_month,
  coalesce(sum(r.passed_commission) filter (where r.row_date >= d.m0), 0)                 as passed_month,
  coalesce(sum(r.orders)           filter (where r.row_date >= d.m0), 0)                  as orders_month,
  coalesce(sum(r.sales)            filter (where r.row_date >= d.m0), 0)                  as sales_month,
  coalesce(sum(r.gross_commission) filter (where r.row_date >= d.pm0 and r.row_date <= d.pm_same), 0) as gross_same_days_last_month,
  round(coalesce(sum(r.gross_commission) filter (where r.row_date >= d.m0), 0)
        / greatest(public.working_days(d.m0, d.today), 1), 2)                              as gross_per_day,
  round(coalesce(sum(r.our_commission) filter (where r.row_date >= d.m0), 0)
        / greatest(public.working_days(d.m0, d.today), 1), 2)                              as ours_per_day,
  max(r.row_date)                                                                          as data_till,
  s.last_run_at, s.last_run_status,
  (select count(*) from report_destinations x where x.stream_id = s.id and x.active)      as vendors
from report_streams s
cross join d
left join report_rows r on r.stream_id = s.id and r.row_date >= least(d.pm0, d.today - 14)
group by s.id, d.today, d.m0, d.pm0, d.pm_same;
grant select on v_report_dash_clients to authenticated;

-- One row per vendor (same partner on several accounts = one vendor), what we pass to them
create or replace view v_report_dash_vendors with (security_invoker = true) as
select lower(regexp_replace(x.partner_name, '[^a-zA-Z0-9]', '', 'g')) as vendor_key,
       min(x.partner_name)                                              as vendor,
       count(distinct x.stream_id)                                      as accounts,
       string_agg(distinct s.client_name || coalesce(nullif(' · ' || s.sub_account, ' · '), ''), ', ') as account_names,
       coalesce(sum(r.passed_commission) filter (where r.row_date = public.today_ist() - 1), 0) as passed_yesterday,
       coalesce(sum(r.passed_commission) filter (where r.row_date > public.today_ist() - 7), 0) as passed_week,
       coalesce(sum(r.passed_commission) filter (where r.row_date >= date_trunc('month', public.today_ist())), 0) as passed_month,
       coalesce(sum(r.gross_commission)  filter (where r.row_date >= date_trunc('month', public.today_ist())), 0) as gross_month,
       coalesce(sum(r.orders)            filter (where r.row_date >= date_trunc('month', public.today_ist())), 0) as orders_month,
       coalesce(sum(r.orders)            filter (where r.row_date > public.today_ist() - 7), 0) as orders_week,
       bool_or(x.pass_pct is null)                                      as pct_missing
from report_destinations x
join report_streams s on s.id = x.stream_id
left join report_rows r on r.destination_id = x.id and r.row_date >= public.today_ist() - 40
where x.active
group by 1;
grant select on v_report_dash_vendors to authenticated;
