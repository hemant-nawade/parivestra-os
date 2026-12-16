-- 0022 — Dashboard as boxes + charts (Krishna sir, 16 Dec): client se kitna aaya / vendors ko kitna gaya / hamare paas kitna.
-- One row per account per day from the same report_rows the Reports CSV uses, so the numbers always match.
-- Also: emails are daily (monthly makes no sense), so existing monthly schedules become daily.

create or replace view v_report_dash_daily with (security_invoker = true) as
select r.stream_id,
       r.row_date,
       sum(r.gross_commission)  as gross,    -- client se aaya (our share of the client's commission)
       sum(r.passed_commission) as passed,   -- vendors ko gaya
       sum(r.our_commission)    as ours,     -- hamare paas
       sum(r.orders)            as orders,   -- orders / paid events
       sum(r.sales)             as sales
from report_rows r
where r.row_date >= (date_trunc('month', public.today_ist()) - interval '1 month')::date
group by r.stream_id, r.row_date;
grant select on v_report_dash_daily to authenticated;

update report_email_schedules set frequency = 'daily' where frequency = 'monthly';

select 'dashboard_daily_ready' as status, true as ok;
