import { supabase } from '@/lib/supabase';
import type { Track } from '@/lib/core';
import { todayIST } from '@/lib/dates';

export type DrrColour = 'green' | 'amber' | 'red' | 'none';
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
  above_target: number;
  deal_status: string;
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
  updated_at?: string;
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
    supabase.from('deals').select('id, brand_id, partner_id, owner_actor_id, track'),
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
      above_target: Number(row.above_target ?? 0),
      deal_status: row.deal_status ?? 'live',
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
  // Entry + expectation are saved in one database step, so a failure never leaves half a save behind.
  const saved = await supabase.rpc('pulse_report_revenue', {
    p_deal: input.dealId, p_date: input.entryDate, p_amount: input.amount, p_proof: storagePath, p_note: input.note ?? null,
  });
  if (saved.error) throw saved.error;
  const entry = saved.data as RevenueEntry;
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
    due_on: todayIST(),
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

/**
 * Feedback loop for revenue: expected = what the owner reported, actual = what
 * finally got confirmed (original + every confirmed adjustment). So owners who
 * over-report, or whose reports get corrected, score lower over time.
 */
async function scoreOriginal(originalId: string, actorId: string): Promise<void> {
  const rows = unwrap(await supabase.from('revenue_entries')
    .select('id, amount, status, proof_url, adjusts_entry_id')
    .or(`id.eq.${originalId},adjusts_entry_id.eq.${originalId}`)) as Pick<RevenueEntry, 'id' | 'amount' | 'status' | 'proof_url' | 'adjusts_entry_id'>[];
  const original = rows.find((r) => r.id === originalId);
  if (!original || original.status !== 'confirmed') return;
  const actual = rows.filter((r) => r.status === 'confirmed').reduce((sum, r) => sum + Number(r.amount), 0);
  const outcome = await supabase.rpc('record_outcome', {
    p_subject_type: 'revenue_entry',
    p_subject_id: originalId,
    p_metric: 'amount',
    p_actual_value: actual,
    p_proof_url: original.proof_url,
    p_recorded_by: actorId,
  });
  if (outcome.error) throw outcome.error;
}

export async function confirmEntry(id: string): Promise<void> {
  const actorId = await currentActorId();
  const current = unwrap(await supabase.from('revenue_entries').select('id, deal_id, amount, proof_url, status, adjusts_entry_id').eq('id', id).single()) as Pick<RevenueEntry, 'id' | 'deal_id' | 'amount' | 'proof_url' | 'status' | 'adjusts_entry_id'>;
  if (current.status !== 'reported') throw new Error('Only reported entries can be confirmed.');
  if (!current.proof_url) throw new Error('Proof is required before confirmation.');
  const updated = await supabase.from('revenue_entries').update({ status: 'confirmed', confirmed_by: actorId, confirmed_at: new Date().toISOString() }).eq('id', id).eq('status', 'reported').select('id').maybeSingle();
  if (updated.error) throw updated.error;
  if (!updated.data) throw new Error('This entry was already reviewed by another user. Refresh the ledger.');
  await scoreOriginal(current.adjusts_entry_id ?? id, actorId);
  await evaluateRedDeal(current.deal_id);
}

export async function rejectEntry(id: string, reason: string): Promise<void> {
  const actorId = await currentActorId();
  const current = unwrap(await supabase.from('revenue_entries').select('id, status').eq('id', id).single()) as { id: string; status: RevenueStatus };
  if (current.status !== 'reported') throw new Error('Only reported entries can be rejected.');
  const updated = await supabase.from('revenue_entries').update({ status: 'rejected' }).eq('id', id).eq('status', 'reported').select('id').maybeSingle();
  if (updated.error) throw updated.error;
  if (!updated.data) throw new Error('This entry was already reviewed by another user. Refresh the ledger.');
  // Feedback loop: a rejected report confirmed ₹0 of what was reported.
  // Adjustment rows have no expectation of their own, so skip them.
  const { data: exp } = await supabase.from('expectations').select('id')
    .eq('subject_type', 'revenue_entry').eq('subject_id', id).eq('metric', 'amount').maybeSingle();
  if (exp) {
    const outcome = await supabase.rpc('record_outcome', {
      p_subject_type: 'revenue_entry', p_subject_id: id, p_metric: 'amount',
      p_actual_value: 0, p_proof_url: null, p_recorded_by: actorId,
    });
    if (outcome.error) throw outcome.error;
  }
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
  // No expectation of its own: when this adjustment is confirmed, the ORIGINAL
  // entry is re-scored with original + adjustments (see scoreOriginal).
  return inserted.data as RevenueEntry;
}

export async function createProofSignedUrl(path: string): Promise<string> {
  const result = await supabase.storage.from('proofs').createSignedUrl(path, 60 * 30);
  if (result.error) throw result.error;
  return result.data.signedUrl;
}

/** Same deal, same date, same amount, not rejected: probably added already. */
export async function findDuplicateEntry(dealId: string, entryDate: string, amount: number): Promise<boolean> {
  const { data, error } = await supabase.from('revenue_entries').select('id')
    .eq('deal_id', dealId).eq('entry_date', entryDate).eq('amount', amount).neq('status', 'rejected').limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

export interface Holiday { day: string; label: string }
export const fetchHolidays = async (): Promise<Holiday[]> => {
  const { data, error } = await supabase.from('pulse_holidays').select('day, label').gte('day', todayIST().slice(0, 4) + '-01-01').order('day');
  if (error) throw error;
  return (data ?? []) as Holiday[];
};
export async function addHoliday(day: string, label: string): Promise<void> {
  const { error } = await supabase.from('pulse_holidays').upsert({ day, label: label.trim() || 'Holiday' });
  if (error) throw error;
}
export async function removeHoliday(day: string): Promise<void> {
  const { error } = await supabase.from('pulse_holidays').delete().eq('day', day);
  if (error) throw error;
}
export async function flagBehindDeals(): Promise<number> {
  const { data, error } = await supabase.rpc('pulse_flag_red_deals');
  if (error) throw error;
  return Number(data ?? 0);
}
