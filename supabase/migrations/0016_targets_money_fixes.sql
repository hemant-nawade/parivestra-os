-- 0016 — Targets & Money logic fixes (Arya's check, targets_money_issues.md #3 #4 #5 #8 #9 #10)
-- #3  "today" and "this month" are India time, not UTC (Supabase runs in UTC: 12–5:30am IST showed yesterday)
-- #4  On the last working day "Needed per day" was ₹0: today now counts as a day left
-- #5  Over-target deals showed negative "Still to earn" / "Needed per day": now 0, plus above_target
-- #8  A correction of a correction now points to the original entry
-- #9  Corrections can never take an entry's total below zero
-- #10 A deal paused mid-month keeps its target and money in this month's view (deal_status shows it)

create or replace function public.today_ist() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace view public.v_deal_drr
with (security_invoker = true) as
with bounds as (
  select date_trunc('month', public.today_ist())::date as month_start,
         (date_trunc('month', public.today_ist()) + interval '1 month' - interval '1 day')::date as month_end,
         public.today_ist() as today
), day_counts as (
  select b.month_start, b.month_end, b.today,
         public.working_days(b.month_start, b.month_end) as working_days_month,
         public.working_days(b.month_start, least(b.today, b.month_end)) as working_days_passed,
         public.working_days(greatest(b.today, b.month_start), b.month_end) as working_days_left
  from bounds b
), totals as (
  select e.deal_id,
    coalesce(sum(e.amount) filter (where e.status = 'confirmed'), 0)::numeric(14,2) as confirmed_till_date,
    coalesce(sum(e.amount) filter (where e.status = 'reported'), 0)::numeric(14,2) as reported_pending
  from public.revenue_entries e cross join bounds b
  where e.entry_date >= b.month_start and e.entry_date <= b.today
  group by e.deal_id
)
select d.id as deal_id,
       d.track,
       coalesce(mt.amount, 0)::numeric(14,2) as monthly_target,
       dc.working_days_month,
       dc.working_days_passed,
       dc.working_days_left,
       case when dc.working_days_month > 0 then coalesce(mt.amount,0) / dc.working_days_month else 0 end as daily_target,
       coalesce(t.confirmed_till_date,0)::numeric(14,2) as confirmed_till_date,
       coalesce(t.reported_pending,0)::numeric(14,2) as reported_pending,
       case when dc.working_days_passed > 0 then coalesce(t.confirmed_till_date,0) / dc.working_days_passed else 0 end as drr,
       case when dc.working_days_month > 0 and dc.working_days_passed > 0 and mt.amount > 0
            then (coalesce(t.confirmed_till_date,0) / dc.working_days_passed) / (mt.amount / dc.working_days_month)
            else 0 end as pct_achieved,
       case when dc.working_days_month = 0 or dc.working_days_passed = 0 or coalesce(mt.amount,0) <= 0 then 'none'
            when (coalesce(t.confirmed_till_date,0) / dc.working_days_passed) / (mt.amount / dc.working_days_month) >= 1 then 'green'
            when (coalesce(t.confirmed_till_date,0) / dc.working_days_passed) / (mt.amount / dc.working_days_month) >= 0.8 then 'amber'
            else 'red' end as colour,
       greatest(coalesce(mt.amount,0) - coalesce(t.confirmed_till_date,0), 0)::numeric(14,2) as gap,
       case when dc.working_days_left > 0
            then greatest(coalesce(mt.amount,0) - coalesce(t.confirmed_till_date,0), 0) / dc.working_days_left
            else greatest(coalesce(mt.amount,0) - coalesce(t.confirmed_till_date,0), 0) end as required_drr,
       case when dc.working_days_month > 0 and dc.working_days_passed > 0
            then (coalesce(t.confirmed_till_date,0) / dc.working_days_passed) * dc.working_days_month else 0 end as projection,
       greatest(coalesce(t.confirmed_till_date,0) - coalesce(mt.amount,0), 0)::numeric(14,2) as above_target,
       d.status as deal_status
from public.deals d
cross join day_counts dc
left join public.monthly_targets mt on mt.deal_id = d.id and mt.month = dc.month_start
left join totals t on t.deal_id = d.id
where d.status = 'live' or mt.id is not null or t.deal_id is not null;

-- #8 + #9: corrections always hang off the original entry, and can never make it negative
create or replace function public.pulse_validate_adjustment() returns trigger
language plpgsql set search_path = public as $$
declare v_deal uuid; v_root uuid; v_total numeric;
begin
  if new.adjusts_entry_id is not null then
    select deal_id, coalesce(adjusts_entry_id, id) into v_deal, v_root
      from public.revenue_entries where id = new.adjusts_entry_id;
    if v_deal is null or v_deal <> new.deal_id then
      raise exception 'An adjustment must reference an existing entry for the same deal.';
    end if;
    new.adjusts_entry_id := v_root;
    select coalesce(sum(amount), 0) into v_total
      from public.revenue_entries
     where (id = v_root or adjusts_entry_id = v_root) and status <> 'rejected';
    if v_total + new.amount < 0 then
      raise exception 'This correction would make the entry negative (now ₹%, correction ₹%).', v_total, new.amount;
    end if;
  end if;
  return new;
end $$;
