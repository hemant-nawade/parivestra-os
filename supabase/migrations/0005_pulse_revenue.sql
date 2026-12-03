-- Parivestra OS · Pulse Revenue            (Owner: Sneha)
-- Run after 0001 → 0004.
-- Safe to re-run.

create table if not exists public.pulse_holidays (
  day date primary key,
  label text not null
);

create table if not exists public.monthly_targets (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete restrict,
  month date not null check (extract(day from month) = 1),
  amount numeric(14,2) not null check (amount > 0),
  set_by uuid not null references public.actors(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint monthly_targets_deal_month_uniq unique (deal_id, month)
);
create index if not exists monthly_targets_month_idx on public.monthly_targets(month);

create table if not exists public.revenue_entries (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete restrict,
  entry_date date not null,
  amount numeric(14,2) not null check (amount <> 0),
  status text not null default 'reported' check (status in ('reported','confirmed','rejected')),
  proof_url text,
  note text,
  reported_by uuid not null references public.actors(id) on delete restrict,
  confirmed_by uuid references public.actors(id) on delete restrict,
  confirmed_at timestamptz,
  adjusts_entry_id uuid references public.revenue_entries(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint revenue_negative_requires_adjustment check (amount > 0 or adjusts_entry_id is not null),
  constraint revenue_confirmation_requires_proof check (status <> 'confirmed' or nullif(trim(proof_url), '') is not null),
  constraint revenue_confirmation_fields check (
    (status = 'confirmed' and confirmed_by is not null and confirmed_at is not null)
    or (status <> 'confirmed' and confirmed_by is null and confirmed_at is null)
  )
);
create index if not exists revenue_entries_deal_date_idx on public.revenue_entries(deal_id, entry_date desc);
create index if not exists revenue_entries_status_idx on public.revenue_entries(status, created_at desc);

-- A weekly off-day is configured in exactly one place. Default: Sunday (0).
create or replace function public.pulse_weekly_off_day() returns integer
language sql immutable as $$ select 0 $$;

create or replace function public.working_days(p_from date, p_to date) returns integer
language sql stable as $$
  select case when p_to < p_from then 0 else count(*)::integer end
  from generate_series(p_from, p_to, interval '1 day') as d(day)
  where extract(dow from d.day)::integer <> public.pulse_weekly_off_day()
    and not exists (select 1 from public.pulse_holidays h where h.day = d.day)
$$;

-- Entries cannot be edited/deleted. Only a single decision transition is allowed.
create or replace function public.pulse_guard_revenue_entry_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.id is distinct from old.id
    or new.deal_id is distinct from old.deal_id
    or new.entry_date is distinct from old.entry_date
    or new.amount is distinct from old.amount
    or new.proof_url is distinct from old.proof_url
    or new.note is distinct from old.note
    or new.reported_by is distinct from old.reported_by
    or new.adjusts_entry_id is distinct from old.adjusts_entry_id
    or new.created_at is distinct from old.created_at then
    raise exception 'Revenue entries are immutable. Create an adjustment row instead.';
  end if;
  if old.status <> 'reported' or new.status not in ('confirmed','rejected') then
    raise exception 'Only reported entries can be confirmed or rejected.';
  end if;
  if new.status = 'confirmed' and nullif(trim(new.proof_url), '') is null then
    raise exception 'Proof is required before confirmation.';
  end if;
  if new.status = 'rejected' and (new.confirmed_by is not null or new.confirmed_at is not null) then
    raise exception 'Rejected entries cannot have confirmation fields.';
  end if;
  if new.status = 'confirmed' and (new.confirmed_by is null or new.confirmed_at is null) then
    raise exception 'Confirmation actor and timestamp are required.';
  end if;
  -- Four-eyes rule: whoever confirms is the signed-in user, and not the person who reported it.
  if new.status = 'confirmed' and auth.uid() is not null then
    if new.confirmed_by <> auth.uid() then
      raise exception 'confirmed_by must be the signed-in user.';
    end if;
    if new.confirmed_by = old.reported_by then
      raise exception 'You cannot confirm revenue you reported yourself.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists pulse_revenue_entry_immutable on public.revenue_entries;
create trigger pulse_revenue_entry_immutable before update on public.revenue_entries
for each row execute function public.pulse_guard_revenue_entry_update();

create or replace function public.pulse_revenue_entry_no_delete() returns trigger
language plpgsql as $$ begin raise exception 'Revenue entries cannot be deleted.'; end $$;
drop trigger if exists pulse_revenue_entry_no_delete on public.revenue_entries;
create trigger pulse_revenue_entry_no_delete before delete on public.revenue_entries
for each row execute function public.pulse_revenue_entry_no_delete();

-- Adjustment rows must point to an existing entry for the same deal.
create or replace function public.pulse_validate_adjustment() returns trigger
language plpgsql set search_path = public as $$
declare v_deal uuid;
begin
  if new.adjusts_entry_id is not null then
    select deal_id into v_deal from public.revenue_entries where id = new.adjusts_entry_id;
    if v_deal is null or v_deal <> new.deal_id then
      raise exception 'An adjustment must reference an existing entry for the same deal.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists pulse_validate_adjustment_before_insert on public.revenue_entries;
create trigger pulse_validate_adjustment_before_insert before insert on public.revenue_entries
for each row execute function public.pulse_validate_adjustment();

-- Current-month performance. Sunday is excluded by working_days(); holidays are excluded too.
create or replace view public.v_deal_drr
with (security_invoker = true) as
with bounds as (
  select date_trunc('month', current_date)::date as month_start,
         (date_trunc('month', current_date) + interval '1 month' - interval '1 day')::date as month_end
), day_counts as (
  select b.month_start, b.month_end,
         public.working_days(b.month_start, b.month_end) as working_days_month,
         public.working_days(b.month_start, least(current_date, b.month_end)) as working_days_passed,
         public.working_days(greatest(current_date + 1, b.month_start), b.month_end) as working_days_left
  from bounds b
), totals as (
  select e.deal_id,
    coalesce(sum(e.amount) filter (where e.status = 'confirmed'), 0)::numeric(14,2) as confirmed_till_date,
    coalesce(sum(e.amount) filter (where e.status = 'reported'), 0)::numeric(14,2) as reported_pending
  from public.revenue_entries e cross join bounds b
  where e.entry_date >= b.month_start and e.entry_date <= current_date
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
       (coalesce(mt.amount,0) - coalesce(t.confirmed_till_date,0))::numeric(14,2) as gap,
       case when dc.working_days_left > 0 then (coalesce(mt.amount,0) - coalesce(t.confirmed_till_date,0)) / dc.working_days_left else 0 end as required_drr,
       case when dc.working_days_month > 0 and dc.working_days_passed > 0
            then (coalesce(t.confirmed_till_date,0) / dc.working_days_passed) * dc.working_days_month else 0 end as projection
from public.deals d
cross join day_counts dc
left join public.monthly_targets mt on mt.deal_id = d.id and mt.month = dc.month_start
left join totals t on t.deal_id = d.id
where d.status = 'live';

-- RLS
alter table public.pulse_holidays enable row level security;
alter table public.monthly_targets enable row level security;
alter table public.revenue_entries enable row level security;

drop policy if exists pulse_holidays_read on public.pulse_holidays;
create policy pulse_holidays_read on public.pulse_holidays for select to authenticated using (true);
drop policy if exists pulse_holidays_manage on public.pulse_holidays;
create policy pulse_holidays_manage on public.pulse_holidays for all to authenticated using (is_lead_or_admin()) with check (is_lead_or_admin());

drop policy if exists monthly_targets_read on public.monthly_targets;
create policy monthly_targets_read on public.monthly_targets for select to authenticated using (true);
drop policy if exists monthly_targets_insert on public.monthly_targets;
create policy monthly_targets_insert on public.monthly_targets for insert to authenticated with check (is_lead_or_admin() and set_by = auth.uid());
drop policy if exists monthly_targets_update on public.monthly_targets;
create policy monthly_targets_update on public.monthly_targets for update to authenticated using (is_lead_or_admin()) with check (is_lead_or_admin() and set_by = auth.uid());

drop policy if exists revenue_entries_read on public.revenue_entries;
create policy revenue_entries_read on public.revenue_entries for select to authenticated using (true);
drop policy if exists revenue_entries_insert on public.revenue_entries;
create policy revenue_entries_insert on public.revenue_entries for insert to authenticated
with check (status = 'reported' and reported_by = auth.uid() and confirmed_by is null and confirmed_at is null);
drop policy if exists revenue_entries_decide on public.revenue_entries;
create policy revenue_entries_decide on public.revenue_entries for update to authenticated
using (my_role() in ('finance','lead','admin'))
with check (my_role() in ('finance','lead','admin'));
drop policy if exists revenue_entries_no_delete on public.revenue_entries;
create policy revenue_entries_no_delete on public.revenue_entries for delete to authenticated using (false);

-- Private proof storage bucket and authenticated read/upload policies.
insert into storage.buckets (id, name, public)
values ('proofs', 'proofs', false)
on conflict (id) do update set public = false;
drop policy if exists pulse_proofs_read on storage.objects;
create policy pulse_proofs_read on storage.objects for select to authenticated using (bucket_id = 'proofs');
drop policy if exists pulse_proofs_upload on storage.objects;
create policy pulse_proofs_upload on storage.objects for insert to authenticated with check (bucket_id = 'proofs');

grant select, insert, update on public.monthly_targets to authenticated;
grant select, insert, update on public.revenue_entries to authenticated;
grant select on public.pulse_holidays to authenticated;
grant select on public.v_deal_drr to authenticated;
grant execute on function public.working_days(date,date) to authenticated;
