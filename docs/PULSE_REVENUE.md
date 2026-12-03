# Pulse · Revenue — complete implementation files

## `supabase/migrations/0004_pulse_revenue.sql`

```sql
-- Parivestra OS · Pulse Revenue
-- Run after 0001_core.sql, 0002_brain_feedback.sql and 0003_core_bridge.sql.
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
       case when dc.working_days_month = 0 or dc.working_days_passed = 0 or coalesce(mt.amount,0) <= 0 then 'red'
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

```

## `apps/web/src/lib/pulse.ts`

```ts
import { supabase } from '@/lib/supabase';
import type { Track } from '@/lib/core';

export type DrrColour = 'green' | 'amber' | 'red';
export type RevenueStatus = 'reported' | 'confirmed' | 'rejected';

export interface DrrRow {
  deal_id: string;
  track: Track;
  monthly_target: number;
  working_days_month: number;
  working_days_passed: number;
  working_days_left: number;
  daily_target: number;
  confirmed_till_date: number;
  reported_pending: number;
  drr: number;
  pct_achieved: number;
  colour: DrrColour;
  gap: number;
  required_drr: number;
  projection: number;
  brand_name: string;
  partner_name: string;
  owner_name: string;
  owner_actor_id: string | null;
}

export interface TargetRow {
  id: string;
  deal_id: string;
  month: string;
  amount: number;
  set_by: string;
  created_at: string;
}

export interface RevenueEntry {
  id: string;
  deal_id: string;
  entry_date: string;
  amount: number;
  status: RevenueStatus;
  proof_url: string | null;
  note: string | null;
  reported_by: string;
  confirmed_by: string | null;
  confirmed_at: string | null;
  adjusts_entry_id: string | null;
  created_at: string;
  deal_label?: string;
  reporter_name?: string;
}

export interface EntryFilters {
  status?: RevenueStatus | 'all';
  dealId?: string;
  from?: string;
  to?: string;
}

function unwrap<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data as T;
}

async function currentActorId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!data.user) throw new Error('Please sign in again.');
  return data.user.id;
}

export async function fetchDrrBoard(): Promise<DrrRow[]> {
  const [viewResult, dealsResult, partiesResult, actorsResult] = await Promise.all([
    supabase.from('v_deal_drr').select('*'),
    supabase.from('deals').select('id, brand_id, partner_id, owner_actor_id, track').eq('status', 'live'),
    supabase.from('parties').select('id, name'),
    supabase.from('actors').select('id, display_name'),
  ]);
  const view = unwrap(viewResult) as Omit<DrrRow, 'brand_name' | 'partner_name' | 'owner_name' | 'owner_actor_id'>[];
  const deals = unwrap(dealsResult) as { id: string; brand_id: string; partner_id: string; owner_actor_id: string | null; track: Track }[];
  const parties = unwrap(partiesResult) as { id: string; name: string }[];
  const actors = unwrap(actorsResult) as { id: string; display_name: string }[];
  const partyName = new Map(parties.map((p) => [p.id, p.name]));
  const actorName = new Map(actors.map((a) => [a.id, a.display_name]));
  const dealMap = new Map(deals.map((d) => [d.id, d]));
  return view.map((row) => {
    const deal = dealMap.get(row.deal_id);
    return {
      ...row,
      monthly_target: Number(row.monthly_target),
      daily_target: Number(row.daily_target),
      confirmed_till_date: Number(row.confirmed_till_date),
      reported_pending: Number(row.reported_pending),
      drr: Number(row.drr),
      pct_achieved: Number(row.pct_achieved),
      gap: Number(row.gap),
      required_drr: Number(row.required_drr),
      projection: Number(row.projection),
      brand_name: deal ? partyName.get(deal.brand_id) ?? 'Unknown brand' : 'Unknown brand',
      partner_name: deal ? partyName.get(deal.partner_id) ?? 'Unknown partner' : 'Unknown partner',
      owner_actor_id: deal?.owner_actor_id ?? null,
      owner_name: deal?.owner_actor_id ? actorName.get(deal.owner_actor_id) ?? 'Unassigned' : 'Unassigned',
    };
  });
}

export async function fetchTargets(month: string): Promise<TargetRow[]> {
  const firstDay = month.slice(0, 7) + '-01';
  return unwrap(await supabase.from('monthly_targets').select('*').eq('month', firstDay).order('created_at', { ascending: false })) as TargetRow[];
}

export async function setTarget(dealId: string, month: string, amount: number): Promise<void> {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Target amount must be greater than zero.');
  const actorId = await currentActorId();
  const firstDay = month.slice(0, 7) + '-01';
  const { error } = await supabase.from('monthly_targets').upsert(
    { deal_id: dealId, month: firstDay, amount, set_by: actorId },
    { onConflict: 'deal_id,month' }
  );
  if (error) throw error;
}

export async function fetchEntries(filters: EntryFilters = {}): Promise<RevenueEntry[]> {
  let query = supabase.from('revenue_entries').select('*').order('entry_date', { ascending: false }).order('created_at', { ascending: false });
  if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
  if (filters.dealId) query = query.eq('deal_id', filters.dealId);
  if (filters.from) query = query.gte('entry_date', filters.from);
  if (filters.to) query = query.lte('entry_date', filters.to);
  const entries = unwrap(await query) as RevenueEntry[];
  if (!entries.length) return [];
  const dealIds = [...new Set(entries.map((e) => e.deal_id))];
  const reporterIds = [...new Set(entries.map((e) => e.reported_by))];
  const [dealsResult, partiesResult, actorsResult] = await Promise.all([
    supabase.from('deals').select('id, brand_id, partner_id').in('id', dealIds),
    supabase.from('parties').select('id, name'),
    supabase.from('actors').select('id, display_name').in('id', reporterIds),
  ]);
  const deals = unwrap(dealsResult) as { id: string; brand_id: string; partner_id: string }[];
  const parties = unwrap(partiesResult) as { id: string; name: string }[];
  const actors = unwrap(actorsResult) as { id: string; display_name: string }[];
  const names = new Map(parties.map((p) => [p.id, p.name]));
  const dealLabels = new Map(deals.map((d) => [d.id, `${names.get(d.brand_id) ?? 'Brand'} × ${names.get(d.partner_id) ?? 'Partner'}`]));
  const reporters = new Map(actors.map((a) => [a.id, a.display_name]));
  return entries.map((entry) => ({ ...entry, amount: Number(entry.amount), deal_label: dealLabels.get(entry.deal_id), reporter_name: reporters.get(entry.reported_by) ?? 'Unknown' }));
}

export async function reportRevenue(input: {
  dealId: string;
  entryDate: string;
  amount: number;
  proofFile?: File;
  note?: string;
}): Promise<RevenueEntry> {
  if (!Number.isFinite(input.amount) || input.amount === 0) throw new Error('Enter a non-zero amount.');
  if (input.amount < 0) throw new Error('Use Adjust to submit a negative correction.');
  if (!input.proofFile) throw new Error('A proof file is required to report revenue.');
  const actorId = await currentActorId();
  const safeName = input.proofFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${actorId}/${input.dealId}/${crypto.randomUUID()}-${safeName}`;
  const upload = await supabase.storage.from('proofs').upload(storagePath, input.proofFile, { upsert: false });
  if (upload.error) throw upload.error;
  // Bucket is private: store the object path. The UI creates short-lived signed links when needed.
  const proofPath = storagePath;
  const inserted = await supabase.from('revenue_entries').insert({
    deal_id: input.dealId,
    entry_date: input.entryDate,
    amount: input.amount,
    status: 'reported',
    proof_url: proofPath,
    note: input.note?.trim() || null,
    reported_by: actorId,
  }).select('*').single();
  if (inserted.error) throw inserted.error;
  const entry = inserted.data as RevenueEntry;
  const expectation = await supabase.rpc('record_expectation', {
    p_subject_type: 'revenue_entry',
    p_subject_id: entry.id,
    p_actor_id: actorId,
    p_metric: 'amount',
    p_metric_kind: 'numeric',
    p_expected_value: input.amount,
    p_confidence: 1,
    p_basis: 'Amount reported in Pulse Revenue with supporting proof.',
  });
  if (expectation.error) throw expectation.error;
  return entry;
}

async function evaluateRedDeal(dealId: string): Promise<void> {
  const board = await fetchDrrBoard();
  const row = board.find((r) => r.deal_id === dealId);
  if (!row || row.colour !== 'red') return;
  const { data: existing, error: taskReadError } = await supabase
    .from('tasks').select('id').eq('deal_id', dealId).eq('module', 'pulse')
    .in('status', ['open', 'in_progress', 'blocked']).limit(1);
  if (taskReadError) throw taskReadError;
  if ((existing ?? []).length) return;
  const actorId = await currentActorId();
  const task = await supabase.from('tasks').insert({
    title: `Recover daily revenue · ${row.brand_name} × ${row.partner_name}`,
    detail: `DRR is below 80% of daily target. Current DRR: ${row.drr}; required DRR: ${row.required_drr}.`,
    module: 'pulse',
    status: 'open',
    priority: 1,
    assignee_actor_id: row.owner_actor_id,
    created_by_actor_id: actorId,
    deal_id: dealId,
    target_metric: 'daily_revenue',
    expected: row.daily_target,
    due_on: new Date().toISOString().slice(0, 10),
  });
  if (task.error) throw task.error;
  const event = await supabase.from('events').insert({
    type: 'deal.turned_red',
    source_module: 'pulse',
    actor_id: actorId,
    payload: { deal_id: dealId, drr: row.drr, daily_target: row.daily_target, pct_achieved: row.pct_achieved },
  });
  if (event.error) throw event.error;
}

export async function confirmEntry(id: string): Promise<void> {
  const actorId = await currentActorId();
  const current = unwrap(await supabase.from('revenue_entries').select('id, deal_id, amount, proof_url, status').eq('id', id).single()) as Pick<RevenueEntry, 'id' | 'deal_id' | 'amount' | 'proof_url' | 'status'>;
  if (current.status !== 'reported') throw new Error('Only reported entries can be confirmed.');
  if (!current.proof_url) throw new Error('Proof is required before confirmation.');
  const updated = await supabase.from('revenue_entries').update({ status: 'confirmed', confirmed_by: actorId, confirmed_at: new Date().toISOString() }).eq('id', id).eq('status', 'reported').select('id').maybeSingle();
  if (updated.error) throw updated.error;
  if (!updated.data) throw new Error('This entry was already reviewed by another user. Refresh the ledger.');
  const outcome = await supabase.rpc('record_outcome', {
    p_subject_type: 'revenue_entry',
    p_subject_id: id,
    p_metric: 'amount',
    p_actual_value: Number(current.amount),
    p_proof_url: current.proof_url,
    p_recorded_by: actorId,
  });
  if (outcome.error) throw outcome.error;
  await evaluateRedDeal(current.deal_id);
}

export async function rejectEntry(id: string, reason: string): Promise<void> {
  const actorId = await currentActorId();
  const current = unwrap(await supabase.from('revenue_entries').select('id, status').eq('id', id).single()) as { id: string; status: RevenueStatus };
  if (current.status !== 'reported') throw new Error('Only reported entries can be rejected.');
  const updated = await supabase.from('revenue_entries').update({ status: 'rejected' }).eq('id', id).eq('status', 'reported').select('id').maybeSingle();
  if (updated.error) throw updated.error;
  if (!updated.data) throw new Error('This entry was already reviewed by another user. Refresh the ledger.');
  const event = await supabase.from('events').insert({
    type: 'revenue.rejected', source_module: 'pulse', actor_id: actorId,
    payload: { revenue_entry_id: id, reason: reason.trim() || 'No reason supplied.' },
  });
  if (event.error) throw event.error;
}

export async function addAdjustment(originalId: string, amount: number, note: string): Promise<RevenueEntry> {
  if (!Number.isFinite(amount) || amount === 0) throw new Error('Adjustment must be a non-zero amount.');
  const actorId = await currentActorId();
  const original = unwrap(await supabase.from('revenue_entries').select('deal_id, entry_date, status, proof_url').eq('id', originalId).single()) as { deal_id: string; entry_date: string; status: RevenueStatus; proof_url: string | null };
  if (original.status !== 'confirmed') throw new Error('Only a confirmed entry can be adjusted.');
  const inserted = await supabase.from('revenue_entries').insert({
    deal_id: original.deal_id,
    entry_date: original.entry_date,
    amount,
    status: 'reported',
    proof_url: original.proof_url,
    note: `Adjustment to ${originalId}: ${note.trim()}`,
    reported_by: actorId,
    adjusts_entry_id: originalId,
  }).select('*').single();
  if (inserted.error) throw inserted.error;
  const entry = inserted.data as RevenueEntry;
  const expectation = await supabase.rpc('record_expectation', {
    p_subject_type: 'revenue_entry', p_subject_id: entry.id, p_actor_id: actorId,
    p_metric: 'amount', p_metric_kind: 'numeric', p_expected_value: amount,
    p_confidence: 1, p_basis: `Adjustment to confirmed revenue entry ${originalId}.`,
  });
  if (expectation.error) throw expectation.error;
  return entry;
}

export async function createProofSignedUrl(path: string): Promise<string> {
  const result = await supabase.storage.from('proofs').createSignedUrl(path, 60 * 30);
  if (result.error) throw result.error;
  return result.data.signedUrl;
}

```

## `apps/web/src/pages/pulse/DrrBoard.tsx`

```tsx
import { useMemo, useState } from 'react';
import { Badge, Select } from '@/components/form';
import { Card, Empty, ErrorBox, Stat } from '@/components/ui';
import { useQuery } from '@/lib/useQuery';
import { fetchDrrBoard, type DrrColour } from '@/lib/pulse';
import { inr, pct } from '@/lib/format';
import type { Track } from '@/lib/core';

const COLOUR_TONE: Record<DrrColour, 'ok' | 'warn' | 'bad'> = { green: 'ok', amber: 'warn', red: 'bad' };

export default function DrrBoard() {
  const board = useQuery(fetchDrrBoard);
  const [track, setTrack] = useState<'all' | Track>('all');
  const [colour, setColour] = useState<'all' | DrrColour>('all');
  const rows = useMemo(() => (board.data ?? []).filter((r) =>
    (track === 'all' || r.track === track) && (colour === 'all' || r.colour === colour)
  ), [board.data, track, colour]);
  const all = board.data ?? [];
  const target = all.reduce((sum, r) => sum + r.monthly_target, 0);
  const confirmed = all.reduce((sum, r) => sum + r.confirmed_till_date, 0);
  const overall = target > 0 ? confirmed / target : 0;
  const redCount = all.filter((r) => r.colour === 'red').length;

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Pulse · DRR Board</h1>
        <p className="mt-0.5 text-[12px] text-muted">Current-month revenue pace against each live deal's monthly target.</p>
      </div>
      {board.error && <ErrorBox error={board.error} />}
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Stat label="TOTAL MONTHLY TARGET" value={inr(target)} />
        <Stat label="CONFIRMED REVENUE" value={inr(confirmed)} sub={`${all.length} live deals`} />
        <Stat label="OVERALL ACHIEVED" value={pct(overall)} tone={overall >= 1 ? 'ok' : overall >= 0.8 ? 'warn' : 'bad'} />
        <Stat label="RED DEALS" value={String(redCount)} tone={redCount ? 'bad' : 'ok'} />
      </div>
      <Card title="Deal performance" right={<div className="flex gap-2">
        <Select value={track} onChange={(e) => setTrack(e.target.value as typeof track)} className="!w-28 !py-1">
          <option value="all">All tracks</option><option value="core">Core</option><option value="games">Games</option><option value="media">Media</option>
        </Select>
        <Select value={colour} onChange={(e) => setColour(e.target.value as typeof colour)} className="!w-28 !py-1">
          <option value="all">All colours</option><option value="green">Green</option><option value="amber">Amber</option><option value="red">Red</option>
        </Select>
      </div>}>
        {board.loading && !board.data ? <Empty>Loading deal performance…</Empty> : rows.length === 0 ? <Empty>No live deals match these filters. Add a target to a live deal to start tracking.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] border-collapse">
              <thead><tr className="border-b border-line text-left text-[9.5px] font-bold tracking-wider text-muted">
                <th className="pb-2 pr-3">BRAND × PARTNER</th><th className="pb-2 pr-3">OWNER</th><th className="pb-2 pr-3">TARGET</th><th className="pb-2 pr-3">DAILY TARGET</th><th className="pb-2 pr-3">DRR</th><th className="pb-2 pr-3">PACE</th><th className="pb-2 pr-3">GAP</th><th className="pb-2 pr-3">REQUIRED DRR</th><th className="pb-2">PROJECTION</th>
              </tr></thead>
              <tbody className="text-[11.5px] text-[#40506B]">
                {rows.map((r) => <tr key={r.deal_id} className="border-b border-line/60 last:border-0">
                  <td className="py-2.5 pr-3"><div className="font-semibold text-navy">{r.brand_name} × {r.partner_name}</div><div className="mt-0.5 text-[9.5px] text-muted">{r.track}</div></td>
                  <td className="py-2.5 pr-3">{r.owner_name}</td><td className="py-2.5 pr-3 tabular-nums">{inr(r.monthly_target)}</td><td className="py-2.5 pr-3 tabular-nums">{inr(r.daily_target)}</td><td className="py-2.5 pr-3 tabular-nums font-semibold">{inr(r.drr)}</td>
                  <td className="py-2.5 pr-3"><Badge tone={COLOUR_TONE[r.colour]}>{pct(r.pct_achieved)} · {r.colour}</Badge></td>
                  <td className="py-2.5 pr-3 tabular-nums">{inr(r.gap)}</td><td className="py-2.5 pr-3 tabular-nums">{inr(r.required_drr)}</td><td className="py-2.5 tabular-nums">{inr(r.projection)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[10px] text-muted">DRR = confirmed revenue ÷ working days passed. Pace compares DRR with the monthly target's daily run rate. Pending reports are excluded until Finance/Lead/Admin confirms them.</p>
    </div>
  );
}

```

## `apps/web/src/pages/pulse/RevenueEntries.tsx`

```tsx
import { useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/form';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { useAuth } from '@/core/auth';
import { fetchDeals } from '@/lib/core';
import { supabase } from '@/lib/supabase';
import { addAdjustment, confirmEntry, createProofSignedUrl, fetchEntries, rejectEntry, reportRevenue, type RevenueEntry, type RevenueStatus } from '@/lib/pulse';
import { useQuery } from '@/lib/useQuery';
import { inr } from '@/lib/format';

const STATUS_TONE: Record<RevenueStatus, 'warn' | 'ok' | 'bad'> = { reported: 'warn', confirmed: 'ok', rejected: 'bad' };

export default function RevenueEntries() {
  const { profile } = useAuth();
  const canReview = ['finance', 'lead', 'admin'].includes(profile?.role ?? 'member');
  const [status, setStatus] = useState<'all' | RevenueStatus>('all');
  const [reportOpen, setReportOpen] = useState(false);
  const [adjusting, setAdjusting] = useState<RevenueEntry | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const entries = useQuery(() => fetchEntries({ status }), [status]);
  const deals = useQuery(fetchDeals);

  async function refresh() { entries.refetch(); }
  async function review(entry: RevenueEntry, action: 'confirm' | 'reject') {
    setActionError(null);
    try {
      if (action === 'confirm') await confirmEntry(entry.id);
      else {
        const reason = window.prompt('Reason for rejecting this revenue report:');
        if (reason === null) return;
        await rejectEntry(entry.id, reason);
      }
      refresh();
    } catch (err) { setActionError(err); }
  }

  async function openProof(path: string) {
    try { const url = await createProofSignedUrl(path); window.open(url, '_blank', 'noopener,noreferrer'); }
    catch (err) { setActionError(err); }
  }

  return <div className="flex flex-col gap-3.5">
    <div className="flex flex-wrap items-end gap-3"><div><h1 className="text-xl font-bold tracking-tight">Pulse · Revenue entries</h1><p className="mt-0.5 text-[12px] text-muted">Evidence-backed revenue ledger. Submitted entries are never edited.</p></div><div className="ml-auto"><Button onClick={() => setReportOpen(true)}>+ Report revenue</Button></div></div>
    {actionError !== null && <ErrorBox error={actionError} />}
    <Card title="Revenue ledger" right={<Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="!w-32 !py-1"><option value="all">All statuses</option><option value="reported">Reported</option><option value="confirmed">Confirmed</option><option value="rejected">Rejected</option></Select>}>
      {entries.error && <ErrorBox error={entries.error} />}
      {entries.loading && !entries.data ? <Empty>Loading revenue entries…</Empty> : (entries.data ?? []).length === 0 ? <Empty>No revenue entries found.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[850px] border-collapse"><thead><tr className="border-b border-line text-left text-[9.5px] font-bold tracking-wider text-muted"><th className="pb-2 pr-3">DATE / DEAL</th><th className="pb-2 pr-3">AMOUNT</th><th className="pb-2 pr-3">REPORTED BY</th><th className="pb-2 pr-3">PROOF</th><th className="pb-2 pr-3">STATUS</th><th className="pb-2">ACTIONS</th></tr></thead><tbody className="text-[11.5px] text-[#40506B]">{(entries.data ?? []).map((entry) => <tr key={entry.id} className="border-b border-line/60 last:border-0"><td className="py-2.5 pr-3"><div className="font-semibold text-navy">{entry.deal_label}</div><div className="mt-0.5 text-[9.5px] text-muted">{entry.entry_date}{entry.adjusts_entry_id ? ' · adjustment' : ''}</div>{entry.note && <div className="mt-1 max-w-xs text-[10px] text-muted">{entry.note}</div>}</td><td className="py-2.5 pr-3 font-semibold tabular-nums">{inr(Number(entry.amount))}</td><td className="py-2.5 pr-3">{entry.reporter_name}</td><td className="py-2.5 pr-3">{entry.proof_url ? <button className="font-semibold text-accent underline" onClick={() => openProof(entry.proof_url!)}>View proof</button> : '—'}</td><td className="py-2.5 pr-3"><Badge tone={STATUS_TONE[entry.status]}>{entry.status}</Badge></td><td className="py-2.5"><div className="flex flex-wrap gap-1.5">{entry.status === 'reported' && canReview && <><Button className="!px-2 !py-1" onClick={() => review(entry, 'confirm')}>Confirm</Button><Button variant="danger" className="!px-2 !py-1" onClick={() => review(entry, 'reject')}>Reject</Button></>}{entry.status === 'confirmed' && <Button variant="ghost" className="!px-2 !py-1" onClick={() => setAdjusting(entry)}>Adjust</Button>}</div></td></tr>)}</tbody></table></div>}
    </Card>
    <ReportModal open={reportOpen} deals={deals.data ?? []} onClose={() => setReportOpen(false)} onSaved={refresh} />
    <AdjustmentModal entry={adjusting} onClose={() => setAdjusting(null)} onSaved={refresh} />
  </div>;
}

function ReportModal({ open, deals, onClose, onSaved }: { open: boolean; deals: { id: string; brand_id: string; partner_id: string; status: string }[]; onClose: () => void; onSaved: () => void }) {
  const [dealId, setDealId] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [proofFile, setProofFile] = useState<File | undefined>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Party names are fetched with the existing deals' foreign-key IDs.
  const [partyNames, setPartyNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let active = true;
    supabase.from('parties').select('id,name').then(({ data, error }) => {
      if (active && !error && data) setPartyNames(new Map(data.map((p) => [p.id, p.name])));
    });
    return () => { active = false; };
  }, []);
  const activeDeals = deals.filter((d) => d.status === 'live');
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await reportRevenue({ dealId, entryDate, amount: Number(amount), proofFile, note });
      setDealId(''); setAmount(''); setProofFile(undefined); setNote(''); onSaved(); onClose();
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  return <Modal open={open} title="Report revenue" onClose={onClose}><form onSubmit={submit} className="flex flex-col gap-3">
    <div><Label>DEAL</Label><Select value={dealId} onChange={(e) => setDealId(e.target.value)} required><option value="">Select live deal</option>{activeDeals.map((d) => <option key={d.id} value={d.id}>{partyNames.get(d.brand_id) ?? 'Brand'} × {partyNames.get(d.partner_id) ?? 'Partner'}</option>)}</Select></div>
    <div className="grid grid-cols-2 gap-3"><div><Label>ENTRY DATE</Label><Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required /></div><div><Label>AMOUNT (₹)</Label><Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="e.g. 25000" /></div></div>
    <div><Label>PROOF FILE (REQUIRED)</Label><Input type="file" accept="image/*,.pdf" onChange={(e) => setProofFile(e.target.files?.[0])} required /></div>
    <div><Label>NOTE</Label><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional context" /></div>
    {error !== null && <ErrorBox error={error} />}<Button type="submit" disabled={busy || !dealId || !proofFile}>{busy ? 'Submitting…' : 'Submit report'}</Button>
  </form></Modal>;
}

function AdjustmentModal({ entry, onClose, onSaved }: { entry: RevenueEntry | null; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function submit(e: FormEvent) {
    e.preventDefault(); if (!entry) return; setBusy(true); setError(null);
    try { await addAdjustment(entry.id, Number(amount), note); setAmount(''); setNote(''); onSaved(); onClose(); }
    catch (err) { setError(err); } finally { setBusy(false); }
  }
  return <Modal open={!!entry} title="Add correction" onClose={onClose}><form onSubmit={submit} className="flex flex-col gap-3">
    <p className="text-[11px] text-muted">Original: {entry?.deal_label} · {inr(entry ? Number(entry.amount) : 0)}. Use a negative amount to reverse an over-report, or a positive amount to add a missed amount. The original proof is attached to the adjustment for review.</p>
    <div><Label>ADJUSTMENT AMOUNT (₹)</Label><Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="e.g. -5000" /></div>
    <div><Label>REASON</Label><Input value={note} onChange={(e) => setNote(e.target.value)} required placeholder="Explain the correction" /></div>
    {error !== null && <ErrorBox error={error} />}<Button type="submit" disabled={busy || !amount || Number(amount) === 0 || !note.trim()}>{busy ? 'Saving…' : 'Create adjustment'}</Button>
  </form></Modal>;
}

```

## `apps/web/src/pages/pulse/Targets.tsx`

```tsx
import { useMemo, useState, type FormEvent } from 'react';
import { Button, Input, Label, Select } from '@/components/form';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { useAuth } from '@/core/auth';
import { fetchDeals, fetchParties } from '@/lib/core';
import { fetchTargets, setTarget } from '@/lib/pulse';
import { useQuery } from '@/lib/useQuery';
import { inr } from '@/lib/format';

export default function Targets() {
  const { isLeadOrAdmin } = useAuth();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [dealId, setDealId] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const deals = useQuery(fetchDeals);
  const parties = useQuery(fetchParties);
  const targets = useQuery(() => fetchTargets(month), [month]);
  const partyNames = useMemo(() => new Map((parties.data ?? []).map((p) => [p.id, p.name])), [parties.data]);
  const liveDeals = (deals.data ?? []).filter((d) => d.status === 'live');
  const targetMap = new Map((targets.data ?? []).map((t) => [t.deal_id, t]));

  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await setTarget(dealId, `${month}-01`, Number(amount));
      setAmount(''); targets.refetch();
    } catch (err) { setError(err); } finally { setBusy(false); }
  }

  return <div className="flex flex-col gap-3.5">
    <div><h1 className="text-xl font-bold tracking-tight">Pulse · Monthly targets</h1><p className="mt-0.5 text-[12px] text-muted">Set one monthly revenue target for each live deal.</p></div>
    {error !== null && <ErrorBox error={error} />}
    <Card title="Target period" right={<Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="!w-40 !py-1" />}>
      {isLeadOrAdmin ? <form onSubmit={save} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <div><Label>LIVE DEAL</Label><Select value={dealId} onChange={(e) => setDealId(e.target.value)} required><option value="">Select deal</option>{liveDeals.map((d) => <option key={d.id} value={d.id}>{partyNames.get(d.brand_id) ?? 'Brand'} × {partyNames.get(d.partner_id) ?? 'Partner'}</option>)}</Select></div>
        <div><Label>MONTHLY TARGET (₹)</Label><Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="e.g. 500000" /></div>
        <Button type="submit" disabled={busy || !dealId || !amount || Number(amount) <= 0}>{busy ? 'Saving…' : 'Save target'}</Button>
      </form> : <p className="text-[12px] text-muted">Only a lead or admin can create or update monthly targets.</p>}
    </Card>
    <Card title="Saved targets" right={`${targets.data?.length ?? 0} deals`}>
      {targets.error && <ErrorBox error={targets.error} />}
      {targets.loading && !targets.data ? <Empty>Loading targets…</Empty> : (targets.data ?? []).length === 0 ? <Empty>No targets set for this month.</Empty> : <div className="overflow-x-auto"><table className="w-full border-collapse"><thead><tr className="border-b border-line text-left text-[9.5px] font-bold tracking-wider text-muted"><th className="pb-2">DEAL</th><th className="pb-2">TARGET</th><th className="pb-2">SET BY</th><th className="pb-2">UPDATED</th></tr></thead><tbody className="text-[11.5px] text-[#40506B]">{(targets.data ?? []).map((t) => { const d = liveDeals.find((x) => x.id === t.deal_id); return <tr key={t.id} className="border-b border-line/60 last:border-0"><td className="py-2.5 font-semibold text-navy">{d ? `${partyNames.get(d.brand_id) ?? 'Brand'} × ${partyNames.get(d.partner_id) ?? 'Partner'}` : 'Deal'}</td><td className="py-2.5">{inr(Number(t.amount))}</td><td className="py-2.5">{t.set_by}</td><td className="py-2.5">{new Date(t.created_at).toLocaleDateString()}</td></tr>; })}</tbody></table></div>}
    </Card>
  </div>;
}

```

## `INTEGRATION.md`

```md
# Pulse · Revenue integration

## `apps/web/src/App.tsx`

Add these imports beside the existing page imports:

```tsx
import DrrBoard from '@/pages/pulse/DrrBoard';
import RevenueEntries from '@/pages/pulse/RevenueEntries';
import Targets from '@/pages/pulse/Targets';
```

Replace the MODULE ROUTES comment block with:

```tsx
{/* Pulse · Revenue (Sneha) */}
<Route path="/pulse" element={<DrrBoard />} />
<Route path="/pulse/entries" element={<RevenueEntries />} />
<Route path="/pulse/targets" element={<Targets />} />
```

## `apps/web/src/core/modules.ts`

Replace the existing `pulse` module object with:

```ts
{
  key: 'pulse',
  name: 'Pulse · Revenue',
  owner: 'Sneha',
  status: 'live',
  summary: 'Monthly targets, proof-backed revenue ledger, DRR / gap / % achieved and daily recovery tasks.',
  links: [
    { to: '/pulse', label: 'DRR Board' },
    { to: '/pulse/entries', label: 'Revenue entries' },
    { to: '/pulse/targets', label: 'Monthly targets' },
  ],
  feedback: ['revenue_entry · amount (numeric)'],
},
```

## Migration order

Run `0004_pulse_revenue.sql` after the existing Core migration and after the migration that creates `record_expectation` and `record_outcome` (the Brain feedback migration). Do not rerun or replace the Core tables.

```
