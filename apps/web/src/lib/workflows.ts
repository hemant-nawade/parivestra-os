import { supabase } from './supabase';

export interface WorkflowStep {
  id: string;
  workflow_id: string;
  position: number;
  title: string;
  actor_kind: 'agent' | 'person';
  actor_id: string | null;
  requires_approval: boolean;
  approver_role: 'member' | 'lead' | 'finance' | 'admin' | null;
  sla_hours: number | null;
}

export interface Workflow {
  id: string;
  name: string;
  description: string | null;
  module: string | null;
  active: boolean;
  created_at: string;
  workflow_steps: WorkflowStep[];
}

export interface RunStep {
  id: string;
  run_id: string;
  step_id: string;
  position: number;
  status: 'in_progress' | 'waiting_approval' | 'approved' | 'rejected' | 'done';
  assignee_actor_id: string | null;
  task_id: string | null;
  output: string | null;
  note: string | null;
  decided_at: string | null;
}

export interface Run {
  id: string;
  workflow_id: string;
  subject: string;
  status: 'running' | 'waiting_approval' | 'done' | 'rejected' | 'cancelled';
  current_step: number;
  started_at: string;
  finished_at: string | null;
  workflow_run_steps: RunStep[];
}

function check<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return (res.data ?? ([] as unknown)) as T;
}

export async function fetchWorkflows(): Promise<Workflow[]> {
  const rows = check<Workflow[]>(
    await supabase.from('workflows').select('*, workflow_steps(*)').order('created_at')
  );
  return rows.map((w) => ({ ...w, workflow_steps: [...w.workflow_steps].sort((a, b) => a.position - b.position) }));
}

export async function fetchRuns(): Promise<Run[]> {
  const rows = check<Run[]>(
    await supabase.from('workflow_runs').select('*, workflow_run_steps(*)').order('started_at', { ascending: false }).limit(50)
  );
  return rows.map((r) => ({ ...r, workflow_run_steps: [...r.workflow_run_steps].sort((a, b) => a.position - b.position) }));
}

export interface StepDraft {
  title: string;
  actor_kind: 'agent' | 'person';
  actor_id: string;
  requires_approval: boolean;
  approver_role: 'lead' | 'finance' | 'admin';
}

export async function createWorkflow(input: { name: string; description: string; module: string; steps: StepDraft[]; createdBy: string }) {
  if (!input.steps.length) throw new Error('Add at least one step');
  const { data, error } = await supabase
    .from('workflows')
    .insert({ name: input.name, description: input.description || null, module: input.module || null, created_by: input.createdBy })
    .select('id')
    .single();
  if (error) throw error;
  const wfId = (data as { id: string }).id;
  const { error: stepErr } = await supabase.from('workflow_steps').insert(
    input.steps.map((s, i) => ({
      workflow_id: wfId,
      position: i + 1,
      title: s.title,
      actor_kind: s.actor_kind,
      actor_id: s.actor_id || null,
      requires_approval: s.requires_approval,
      approver_role: s.requires_approval ? s.approver_role : null,
    }))
  );
  if (stepErr) {
    await supabase.from('workflows').delete().eq('id', wfId);
    throw stepErr;
  }
}

export async function setWorkflowActive(id: string, active: boolean) {
  const { error } = await supabase.from('workflows').update({ active }).eq('id', id);
  if (error) throw error;
}

export async function startWorkflow(id: string, subject: string) {
  const { error } = await supabase.rpc('start_workflow', { p_workflow: id, p_subject: subject });
  if (error) throw error;
}

export async function completeStep(runStepId: string, output: string) {
  const { error } = await supabase.rpc('complete_workflow_step', { p_run_step: runStepId, p_output: output || null });
  if (error) throw error;
}

export async function decideStep(runStepId: string, approve: boolean, note: string) {
  const { error } = await supabase.rpc('decide_workflow_step', { p_run_step: runStepId, p_approve: approve, p_note: note || null });
  if (error) throw error;
}
