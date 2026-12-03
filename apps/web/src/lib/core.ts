import { supabase } from './supabase';
import type { RoleName } from '@/core/auth';

export type Track = 'core' | 'games' | 'media';
export type DealStatus = 'prospect' | 'live' | 'paused' | 'ended';
export type PayoutModel = 'CPS' | 'CPA' | 'CPL' | 'fixed' | 'other';

export interface Party {
  id: string;
  name: string;
  tags: string[];
  aliases: string[];
  industry: string | null;
}

export interface Deal {
  id: string;
  brand_id: string;
  partner_id: string;
  via_id: string | null;
  campaign_type: string | null;
  payout_model: PayoutModel;
  owner_actor_id: string | null;
  status: DealStatus;
  track: Track;
  client_code: string | null;
  notes: string | null;
  created_at: string;
}

export interface ActorRow {
  id: string;
  kind: 'person' | 'agent';
  display_name: string;
  profile_id: string | null;
  is_active: boolean;
}

export interface AgentRow {
  id: string;
  code: string;
  job: string;
  owner_actor_id: string | null;
  autonomy: 'L0' | 'L1' | 'L2' | 'L3';
  killed: boolean;
  job_card: Record<string, unknown>;
  created_at: string;
}

export interface ProfileRow {
  id: string;
  full_name: string;
  email: string | null;
  role: RoleName;
  is_active: boolean;
  created_at: string;
}

export interface TaskRow {
  id: string;
  title: string;
  module: string | null;
  status: 'open' | 'in_progress' | 'blocked' | 'done' | 'cancelled';
  priority: number;
  assignee_actor_id: string | null;
  deal_id: string | null;
  target_metric: string | null;
  expected: number | null;
  due_on: string | null;
}

export interface AgentRunRow {
  id: string;
  agent_id: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  summary: string | null;
  created_at: string;
}

function check<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return (res.data ?? ([] as unknown)) as T;
}

export const fetchParties = async () =>
  check<Party[]>(await supabase.from('parties').select('*').order('name'));

export const fetchDeals = async () =>
  check<Deal[]>(await supabase.from('deals').select('*').order('created_at', { ascending: false }));

export const fetchActors = async () =>
  check<ActorRow[]>(await supabase.from('actors').select('id, kind, display_name, profile_id, is_active').order('display_name'));

export const fetchAgents = async () =>
  check<AgentRow[]>(await supabase.from('agents').select('*').order('code'));

export const fetchProfiles = async () =>
  check<ProfileRow[]>(await supabase.from('profiles').select('*').order('created_at'));

export const fetchOpenTasks = async () =>
  check<TaskRow[]>(
    await supabase
      .from('tasks')
      .select('id, title, module, status, priority, assignee_actor_id, deal_id, target_metric, expected, due_on')
      .in('status', ['open', 'in_progress', 'blocked'])
      .order('priority')
      .limit(20)
  );

export const fetchRecentRuns = async () =>
  check<AgentRunRow[]>(
    await supabase.from('agent_runs').select('id, agent_id, status, summary, created_at').order('created_at', { ascending: false }).limit(8)
  );

export async function createParty(input: { name: string; tags: string[]; industry?: string }) {
  const { data, error } = await supabase
    .from('parties')
    .insert({ name: input.name.trim(), tags: input.tags, industry: input.industry || null })
    .select()
    .single();
  if (error) throw error;
  return data as Party;
}

export async function createDeal(input: Omit<Deal, 'id' | 'created_at' | 'notes'> & { notes?: string | null }) {
  const { error } = await supabase.from('deals').insert(input);
  if (error) throw error;
}

export async function updateDeal(id: string, patch: Partial<Deal>) {
  const { error } = await supabase.from('deals').update(patch).eq('id', id);
  if (error) throw error;
}

export async function setRole(profileId: string, role: RoleName) {
  const { error } = await supabase.from('profiles').update({ role }).eq('id', profileId);
  if (error) throw error;
}

export async function createAgent(input: { name: string; code: string; job: string; autonomy: AgentRow['autonomy']; metric?: string }) {
  const { error } = await supabase.rpc('create_agent', {
    p_name: input.name,
    p_code: input.code,
    p_job: input.job,
    p_autonomy: input.autonomy,
    p_job_card: input.metric ? { metric: input.metric } : {},
  });
  if (error) throw error;
}

export async function setAgentKilled(id: string, killed: boolean) {
  const { error } = await supabase.from('agents').update({ killed }).eq('id', id);
  if (error) throw error;
}

export async function fetchAccuracy30d(): Promise<number | null> {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data, error } = await supabase.from('feedback_scores').select('accuracy').gte('scored_at', since);
  if (error) throw error;
  const rows = (data ?? []) as { accuracy: number }[];
  return rows.length ? rows.reduce((s, r) => s + Number(r.accuracy), 0) / rows.length : null;
}
