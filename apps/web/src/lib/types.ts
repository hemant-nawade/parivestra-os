export type ActorKind = 'person' | 'agent';

export type SubjectType =
  | 'task'
  | 'agent_run'
  | 'proposal'
  | 'lead'
  | 'campaign'
  | 'revenue_entry'
  | 'vendor_payment'
  | 'eod_report';

export type MetricKind = 'numeric' | 'ratio' | 'boolean' | 'categorical';

export type Direction = 'over' | 'under' | 'exact' | null;

export interface Actor {
  id: string;
  kind: ActorKind;
  display_name: string;
}

export interface Expectation {
  id: string;
  subject_type: SubjectType;
  subject_id: string;
  actor_id: string;
  metric: string;
  metric_kind: MetricKind;
  expected_value: number | null;
  expected_label: string | null;
  confidence: number | null;
  basis: string | null;
  created_at: string;
}

export interface FeedbackScore {
  expectation_id: string;
  actor_id: string;
  metric: string;
  accuracy: number;
  signed_error: number | null;
  direction: Direction;
  scored_at: string;
}

/** feedback_scores joined with its expectation and outcome, for the table view. */
export interface ScoredRun extends FeedbackScore {
  subject_type: SubjectType;
  subject_id: string;
  metric_kind: MetricKind;
  expected_value: number | null;
  expected_label: string | null;
  actual_value: number | null;
  actual_label: string | null;
  actor_name: string;
  actor_kind: ActorKind;
}

export interface ActorPerformance {
  actor_id: string;
  display_name: string;
  actor_kind: ActorKind;
  metric: string;
  accuracy_30d: number;
  accuracy_prev_30d: number | null;
  delta: number | null;
  scored_runs: number;
}

export interface ActorBias {
  actor_id: string;
  display_name: string;
  metric: string;
  n: number;
  accuracy: number;
  over_count: number;
  under_count: number;
  bias: 'over' | 'under' | 'balanced';
}

export interface OpenExpectation {
  id: string;
  subject_type: SubjectType;
  subject_id: string;
  metric: string;
  expected_value: number | null;
  expected_label: string | null;
  confidence: number | null;
  actor: string;
  actor_kind: ActorKind;
  created_at: string;
  open_for: string;
}

export interface ImprovementNote {
  id: string;
  actor_id: string | null;
  actor_kind: ActorKind | null;
  scope: string;
  note: string;
  evidence_n: number;
  avg_accuracy: number | null;
  status: 'active' | 'retired' | 'rejected';
  created_at: string;
}

export interface Insight {
  id: string;
  headline: string;
  detail: string | null;
  category: 'risk' | 'gap' | 'opportunity' | 'pattern';
  module: string | null;
  entity_id: string | null;
  rupee_value: number | null;
  confidence: number | null;
  found_by: string | null;
  found_on: string;
  acted_on: boolean;
}

export interface InsightEvidence {
  insight_id: string;
  ref_label: string;
  ref_url: string | null;
}

export interface EntityCard {
  id: string;
  kind: 'brand' | 'partner' | 'network' | 'person' | 'campaign';
  name: string;
  industry: string | null;
  track: string | null;
  summary: string | null;
  refreshed_at: string | null;
}

export interface EntityFact {
  id: string;
  entity_id: string;
  label: string;
  value: string;
  doc_id: string | null;
  source_note: string | null;
  valid_from: string;
}
