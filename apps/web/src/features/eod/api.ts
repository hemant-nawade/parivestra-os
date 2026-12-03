import { supabase } from '@/lib/supabase';
import type { Blocker, Leave, PlanTask, Processing, Report, TaskLog, Version } from './types';

function unwrap<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

/* ---- EOD processing + submission (RPC-only writes) ---- */
export const requestProcessing = async (key: string, date: string, text: string, skipAi = false) =>
  unwrap(await supabase.rpc('request_eod_processing',
    { p_key: key, p_date: date, p_text: text, p_skip_ai: skipAi })) as Processing;

export const getProcessing = async (id: string) =>
  unwrap(await supabase.from('eod_processing').select('*').eq('id', id).single()) as Processing;

export const submitReviewed = async (id: string, body: string, tasks: unknown[], blockers: unknown[]) =>
  unwrap(await supabase.rpc('submit_reviewed_eod',
    { p_processing_id: id, p_body: body, p_tasks: tasks, p_blockers: blockers })) as string;

/* ---- Reports ---- */
export const todaysReport = async (uid: string, date: string) =>
  unwrap(await supabase.from('daily_reports').select('*').eq('actor_id', uid).eq('report_date', date).maybeSingle()) as Report | null;

export const listReports = async (from: string, to: string, mineOnly: boolean, uid: string) => {
  let q = supabase.from('daily_reports').select('*, actors(display_name)')
    .gte('report_date', from).lte('report_date', to).order('report_date', { ascending: false }).limit(100);
  if (mineOnly) q = q.eq('actor_id', uid);
  return unwrap(await q) as Report[];
};

export async function reportDetail(id: string) {
  const [r, t, b, v] = await Promise.all([
    supabase.from('daily_reports').select('*, actors(display_name)').eq('id', id).single(),
    supabase.from('task_logs').select('*').eq('report_id', id).order('created_at'),
    supabase.from('dependencies').select('*').eq('report_id', id),
    supabase.from('eod_versions').select('*').eq('report_id', id).order('version', { ascending: false }),
  ]);
  return { report: unwrap(r) as Report, tasks: unwrap(t) as TaskLog[], blockers: unwrap(b) as Blocker[], versions: unwrap(v) as Version[] };
}

/* ---- Blockers ---- */
export const listBlockers = async (uid: string, mineOnly: boolean) => {
  let q = supabase.from('dependencies').select('*, actors(display_name)').order('created_at', { ascending: false }).limit(200);
  if (mineOnly) q = q.eq('actor_id', uid);
  return unwrap(await q) as Blocker[];
};
export const createBlocker = async (description: string, priority: number, taskLogId: string | null) =>
  unwrap(await supabase.rpc('create_blocker', { p_description: description, p_priority: priority, p_task_log_id: taskLogId }));
export const updateBlocker = async (id: string, status: Blocker['status']) =>
  unwrap(await supabase.rpc('update_blocker', { p_id: id, p_status: status }));
export const recentTaskLogs = async (uid: string) =>
  unwrap(await supabase.from('task_logs').select('id, title, daily_reports!inner(actor_id, report_date)')
    .eq('daily_reports.actor_id', uid).order('created_at', { ascending: false }).limit(30)) as unknown as { id: string; title: string }[];

/* ---- Leave (types are free text: no company policy is invented here) ---- */
export const listLeaves = async () =>
  unwrap(await supabase.from('leaves').select('*, actors(display_name)').order('start_date', { ascending: false }).limit(200)) as Leave[];
export const requestLeave = async (type: string, start: string, end: string, reason: string | null) =>
  unwrap(await supabase.rpc('request_leave', { p_type: type, p_start: start, p_end: end, p_reason: reason }));
export const decideLeave = async (id: string, decision: 'approved' | 'rejected', note: string | null) =>
  unwrap(await supabase.rpc('decide_leave', { p_id: id, p_decision: decision, p_note: note }));

/* ---- Daily plan: the shared Core task board (tasks table in 0001_core.sql) ---- */
export const listPlanTasks = async (uid: string) =>
  unwrap(await supabase.from('tasks')
    .select('id, title, status, deadline:due_on, target_metric, baseline, expected, actual, link_id:deal_id, origin:module')
    .eq('assignee_actor_id', uid).order('created_at', { ascending: false }).limit(100)) as PlanTask[];

export async function createPlanTask(p: {
  title: string; deadline: string | null; link_id: string | null; target_metric: string;
  baseline: number | null; expected: number | null; description: string | null;
}) {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) throw new Error('Not signed in');
  return unwrap(await supabase.from('tasks').insert({
    title: p.title,
    detail: p.description,
    module: 'eod',
    status: 'open',
    assignee_actor_id: uid,
    created_by_actor_id: uid,
    deal_id: p.link_id,
    target_metric: p.target_metric,
    baseline: p.baseline,
    expected: p.expected,
    due_on: p.deadline ? p.deadline.slice(0, 10) : null,
  }).select('id').single());
}

export const listDeals = async () =>
  unwrap(await supabase.from('deals')
    .select('id, client:parties!deals_brand_id_fkey(name), vendor:parties!deals_partner_id_fkey(name)')
    .eq('status', 'live').limit(300)) as unknown as { id: string; client: { name: string } | null; vendor: { name: string } | null }[];
