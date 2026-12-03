export interface AiTask {
  task: string; metric: string | null; value: number | null; source: string | null;
  source_ref: string | null; blocker: string | null; target_metric: string | null;
  target_link: string | null; baseline: number | null; expected: number | null; actual: number | null;
}
export interface AiOutput { tasks: AiTask[]; blockers: string[]; missing_fields: string[]; confidence: number | null }
export type ProcStatus = 'pending' | 'processing' | 'extracted' | 'failed' | 'submitted';
export interface Processing {
  id: string; actor_id: string; report_date: string; original_text: string; status: ProcStatus;
  error_code: string | null; ai_output: AiOutput | null; report_id: string | null; created_at: string;
}
export interface TaskLog {
  id: string; title: string; description: string | null; metric: string | null; value: number | null;
  source: string | null; source_ref: string | null; target_metric: string | null; target_link: string | null;
  baseline: number | null; expected: number | null; actual: number | null; impact: number | null; proof_url: string | null;
}
export interface Report {
  id: string; actor_id: string; report_date: string; body: string; status: string; created_at: string; updated_at: string;
  actors?: { display_name: string } | null;
}
export interface Blocker {
  id: string; description: string; priority: number; status: 'open' | 'in_progress' | 'resolved';
  created_at: string; updated_at: string; resolved_at: string | null; task_log_id: string | null; report_id: string | null;
  actors?: { display_name: string } | null;
}
export interface Leave {
  id: string; actor_id: string; leave_type: string; start_date: string; end_date: string; reason: string | null;
  status: 'pending' | 'approved' | 'rejected'; decided_at: string | null; decision_note: string | null;
  actors?: { display_name: string } | null;
}
export interface PlanTask {
  id: string; title: string; status: string; deadline: string | null; target_metric: string | null;
  baseline: number | null; expected: number | null; actual: number | null; link_id: string | null; origin: string | null;
}
export interface Version { id: string; version: number; created_at: string; original_text: string | null; ai_output: AiOutput | null; corrected_output: { tasks: unknown[]; blockers: unknown[] } | null }
