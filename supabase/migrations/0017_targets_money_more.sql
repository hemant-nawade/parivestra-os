-- 0017 — Targets & Money, the rest of Arya's list (#6 #7 #11 #12 #13)

-- ── #7 One click = one entry: the entry and its expectation are saved together, or not at all ──────
create or replace function public.pulse_report_revenue(p_deal uuid, p_date date, p_amount numeric,
                                                       p_proof text, p_note text default null)
returns public.revenue_entries
language plpgsql security invoker set search_path = public as $$
declare e public.revenue_entries;
begin
  insert into public.revenue_entries (deal_id, entry_date, amount, status, proof_url, note, reported_by)
  values (p_deal, p_date, p_amount, 'reported', p_proof, nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  returning * into e;
  perform public.record_expectation('revenue_entry', e.id, auth.uid(), 'amount', 'numeric', p_amount,
                                    null, 1, 'Amount reported in Pulse Revenue with supporting proof.');
  return e;
end $$;
revoke all on function public.pulse_report_revenue(uuid, date, numeric, text, text) from public;
grant execute on function public.pulse_report_revenue(uuid, date, numeric, text, text) to authenticated;

-- ── #12 Holidays can be added by a lead or admin (policy existed, the grant did not) ────────────────
grant insert, update, delete on public.pulse_holidays to authenticated;

-- ── #13 Target changes keep their history ──────────────────────────────────────────────────────────
alter table public.monthly_targets add column if not exists updated_at timestamptz not null default now();

create table if not exists public.monthly_target_changes (
  id          uuid primary key default gen_random_uuid(),
  target_id   uuid not null references public.monthly_targets (id) on delete cascade,
  deal_id     uuid not null,
  month       date not null,
  old_amount  numeric(14,2),
  new_amount  numeric(14,2) not null,
  changed_by  uuid references public.actors (id) on delete set null,
  changed_at  timestamptz not null default now()
);
alter table public.monthly_target_changes enable row level security;
drop policy if exists monthly_target_changes_read on public.monthly_target_changes;
create policy monthly_target_changes_read on public.monthly_target_changes for select to authenticated using (true);
grant select on public.monthly_target_changes to authenticated;

create or replace function public.pulse_target_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.amount is not distinct from old.amount then return new; end if;
    new.updated_at := now();
  end if;
  insert into public.monthly_target_changes (target_id, deal_id, month, old_amount, new_amount, changed_by)
  values (new.id, new.deal_id, new.month, case when tg_op = 'UPDATE' then old.amount end, new.amount, new.set_by);
  return new;
end $$;
drop trigger if exists pulse_target_history_ins on public.monthly_targets;
create trigger pulse_target_history_ins after insert on public.monthly_targets
for each row execute function public.pulse_target_history();
drop trigger if exists pulse_target_history_upd on public.monthly_targets;
create trigger pulse_target_history_upd before update on public.monthly_targets
for each row execute function public.pulse_target_history();

-- ── #11 Every "Behind" deal gets a recovery task, checked daily (not only when money is confirmed) ──
create or replace function public.pulse_flag_red_deals() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    select v.*, d.owner_actor_id, b.name as brand_name, p.name as partner_name
      from public.v_deal_drr v
      join public.deals d on d.id = v.deal_id
      left join public.parties b on b.id = d.brand_id
      left join public.parties p on p.id = d.partner_id
     where v.colour = 'red' and d.status = 'live'
       and not exists (select 1 from public.tasks t where t.deal_id = v.deal_id and t.module = 'pulse'
                         and t.status in ('open', 'in_progress', 'blocked'))
  loop
    insert into public.tasks (title, detail, module, status, priority, assignee_actor_id, deal_id,
                              target_metric, expected, due_on)
    values ('Recover daily revenue · ' || coalesce(r.brand_name, 'Brand') || ' × ' || coalesce(r.partner_name, 'Partner'),
            'Behind: earning ₹' || round(r.drr) || ' a day against ₹' || round(r.daily_target) ||
            '. Needed per day now: ₹' || round(r.required_drr) || '.',
            'pulse', 'open', 1, r.owner_actor_id, r.deal_id, 'daily_revenue', r.daily_target, public.today_ist());
    insert into public.events (type, source_module, payload)
    values ('deal.turned_red', 'pulse', jsonb_build_object('deal_id', r.deal_id, 'drr', r.drr,
            'daily_target', r.daily_target, 'pct_achieved', r.pct_achieved, 'source', 'daily check'));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.pulse_flag_red_deals() from public;
grant execute on function public.pulse_flag_red_deals() to authenticated;

-- run it every day at 10:00 IST (04:30 UTC) if pg_cron is switched on in this project
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'pulse-flag-red-deals';
    perform cron.schedule('pulse-flag-red-deals', '30 4 * * *', 'select public.pulse_flag_red_deals()');
  end if;
exception when others then
  raise notice 'pg_cron not available (%). Use the "Check behind deals" button on Deal health instead.', sqlerrm;
end $$;

-- ── #6 One meaning of "per day": Reporting also divides by working days (Mon–Sat, minus holidays), India time
create or replace view v_report_stream_kpis with (security_invoker = true) as
select
  s.id as stream_id, s.client_name, s.sub_account, s.pipeline_type, s.live,
  coalesce(sum(r.gross_commission) filter (where r.row_date > public.today_ist() - 7), 0) as wrr,
  coalesce(sum(r.our_commission)   filter (where r.row_date > public.today_ist() - 7), 0) as wrc,
  coalesce(sum(r.gross_commission) filter (where r.row_date >= date_trunc('month', public.today_ist())), 0) as mrr,
  coalesce(sum(r.our_commission)   filter (where r.row_date >= date_trunc('month', public.today_ist())), 0) as mrc,
  round(coalesce(sum(r.gross_commission) filter (where r.row_date >= date_trunc('month', public.today_ist())), 0)
        / greatest(public.working_days(date_trunc('month', public.today_ist())::date, public.today_ist()), 1), 2) as drr,
  round(coalesce(sum(r.our_commission) filter (where r.row_date >= date_trunc('month', public.today_ist())), 0)
        / greatest(public.working_days(date_trunc('month', public.today_ist())::date, public.today_ist()), 1), 2) as drc,
  coalesce(sum(r.passed_commission) filter (where r.row_date >= date_trunc('month', public.today_ist())), 0) as passed_mtd,
  coalesce(sum(r.orders) filter (where r.row_date >= date_trunc('month', public.today_ist())), 0) as orders_mtd,
  coalesce(sum(r.sales)  filter (where r.row_date >= date_trunc('month', public.today_ist())), 0) as sales_mtd,
  max(r.row_date) as last_data_date,
  (select max(started_at) from report_runs x where x.stream_id = s.id) as last_run_at,
  (select count(*) from report_qc_issues q where q.stream_id = s.id and not q.resolved) as open_issues,
  (select count(*) from report_destinations d where d.stream_id = s.id and d.active) as partners
from report_streams s
left join report_rows r on r.stream_id = s.id
group by s.id;
