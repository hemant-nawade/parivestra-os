import { supabase } from './supabase';
import type {
  ActorBias,
  ActorPerformance,
  ImprovementNote,
  MetricKind,
  OpenExpectation,
  ScoredRun,
  SubjectType,
} from './types';

/* ---------------------------------------------------------------------------
 * Writes — these three are what the other modules call.
 * They are also re-exported from the package root so Sneha, Ramsha, Nihal and
 * Anuradha can import them instead of writing raw rpc calls.
 * ------------------------------------------------------------------------ */

export interface RecordExpectationInput {
  subjectType: SubjectType;
  subjectId: string;
  actorId: string;
  metric: string;
  metricKind?: MetricKind;
  expectedValue?: number | null;
  expectedLabel?: string | null;
  confidence?: number | null;
  basis?: string | null;
}

/** Call this when the work starts, not when it finishes. */
export async function recordExpectation(input: RecordExpectationInput): Promise<string> {
  const { data, error } = await supabase.rpc('record_expectation', {
    p_subject_type: input.subjectType,
    p_subject_id: input.subjectId,
    p_actor_id: input.actorId,
    p_metric: input.metric,
    p_metric_kind: input.metricKind ?? 'numeric',
    p_expected_value: input.expectedValue ?? null,
    p_expected_label: input.expectedLabel ?? null,
    p_confidence: input.confidence ?? null,
    p_basis: input.basis ?? null,
  });
  if (error) throw error;
  return data as string;
}

export interface RecordOutcomeInput {
  subjectType: SubjectType;
  subjectId: string;
  metric: string;
  actualValue?: number | null;
  actualLabel?: string | null;
  proofUrl?: string | null;
  /** Required for agent / service-role calls, where there is no signed-in user. */
  recordedBy?: string | null;
}

/** Call this when the result is known. Scoring happens in the database. */
export async function recordOutcome(input: RecordOutcomeInput): Promise<string> {
  const { data, error } = await supabase.rpc('record_outcome', {
    p_subject_type: input.subjectType,
    p_subject_id: input.subjectId,
    p_metric: input.metric,
    p_actual_value: input.actualValue ?? null,
    p_actual_label: input.actualLabel ?? null,
    p_proof_url: input.proofUrl ?? null,
    p_recorded_by: input.recordedBy ?? null,
  });
  if (error) throw error;
  return data as string;
}

export interface ContextNote {
  note_id: string;
  note: string;
  avg_accuracy: number | null;
  evidence_n: number;
}

/**
 * Pull the notes that belong in the next run's context. Passing the subject
 * logs that the note was applied, which is how we can prove the loop closed.
 */
export async function getContextNotes(args: {
  actorId: string;
  scope: string;
  subjectType?: SubjectType;
  subjectId?: string;
  limit?: number;
}): Promise<ContextNote[]> {
  const { data, error } = await supabase.rpc('get_context_notes', {
    p_actor_id: args.actorId,
    p_scope: args.scope,
    p_subject_type: args.subjectType ?? null,
    p_subject_id: args.subjectId ?? null,
    p_limit: args.limit ?? 5,
  });
  if (error) throw error;
  return (data ?? []) as ContextNote[];
}

/* ---------------------------------------------------------------------------
 * Reads — used by the Brain UI.
 * ------------------------------------------------------------------------ */

export async function fetchPerformance(): Promise<ActorPerformance[]> {
  const { data, error } = await supabase
    .from('v_actor_performance')
    .select('*')
    .order('accuracy_30d', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ActorPerformance[];
}

export async function fetchBias(): Promise<ActorBias[]> {
  const { data, error } = await supabase.from('v_actor_bias').select('*');
  if (error) throw error;
  return (data ?? []) as ActorBias[];
}

export async function fetchOpenExpectations(): Promise<OpenExpectation[]> {
  const { data, error } = await supabase
    .from('v_open_expectations')
    .select('*')
    .limit(50);
  if (error) throw error;
  return (data ?? []) as OpenExpectation[];
}

/**
 * Scored runs for the main table. feedback_scores holds the score; the
 * expectation and outcome come along so the UI can show expected vs actual
 * side by side.
 */
export async function fetchScoredRuns(limit = 40): Promise<ScoredRun[]> {
  const { data, error } = await supabase
    .from('feedback_scores')
    .select(
      `expectation_id, actor_id, metric, accuracy, signed_error, direction, scored_at,
       expectations!inner (
         subject_type, subject_id, metric_kind, expected_value, expected_label,
         actors!inner ( display_name, kind ),
         outcomes ( actual_value, actual_label )
       )`
    )
    .order('scored_at', { ascending: false })
    .limit(limit);
  if (error) throw error;

  type Row = {
    expectation_id: string;
    actor_id: string;
    metric: string;
    accuracy: number;
    signed_error: number | null;
    direction: ScoredRun['direction'];
    scored_at: string;
    expectations: {
      subject_type: ScoredRun['subject_type'];
      subject_id: string;
      metric_kind: ScoredRun['metric_kind'];
      expected_value: number | null;
      expected_label: string | null;
      actors: { display_name: string; kind: ScoredRun['actor_kind'] };
      // one-to-one in the schema, but PostgREST may still hand back an array
      outcomes:
        | { actual_value: number | null; actual_label: string | null }
        | { actual_value: number | null; actual_label: string | null }[]
        | null;
    };
  };

  return ((data ?? []) as unknown as Row[]).map((r) => {
    const outcome = Array.isArray(r.expectations.outcomes)
      ? r.expectations.outcomes[0]
      : r.expectations.outcomes;
    return {
      expectation_id: r.expectation_id,
      actor_id: r.actor_id,
      metric: r.metric,
      accuracy: r.accuracy,
      signed_error: r.signed_error,
      direction: r.direction,
      scored_at: r.scored_at,
      subject_type: r.expectations.subject_type,
      subject_id: r.expectations.subject_id,
      metric_kind: r.expectations.metric_kind,
      expected_value: r.expectations.expected_value,
      expected_label: r.expectations.expected_label,
      actual_value: outcome?.actual_value ?? null,
      actual_label: outcome?.actual_label ?? null,
      actor_name: r.expectations.actors.display_name,
      actor_kind: r.expectations.actors.kind,
    };
  });
}

export async function fetchNotes(): Promise<ImprovementNote[]> {
  const { data, error } = await supabase
    .from('improvement_notes')
    .select('*')
    .eq('status', 'active')
    .order('evidence_n', { ascending: false });
  if (error) throw error;
  return (data ?? []) as ImprovementNote[];
}

/** How many times each note has actually been fed into a later run. */
export async function fetchNoteUsage(): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('improvement_applications')
    .select('note_id');
  if (error) throw error;
  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as { note_id: string }[]) {
    counts[row.note_id] = (counts[row.note_id] ?? 0) + 1;
  }
  return counts;
}

/* ---------------------------------------------------------------------------
 * Draft notes from the scores — the suggestion step before a lead writes one.
 * Deliberately not auto-saved: a note goes into future prompts, so a human
 * approves it first.
 * ------------------------------------------------------------------------ */

export interface DraftNote {
  actorId: string;
  actorName: string;
  metric: string;
  scope: string;
  note: string;
  evidenceN: number;
  avgAccuracy: number;
}

export function draftNotesFromBias(bias: ActorBias[]): DraftNote[] {
  return bias
    .filter((b) => b.bias !== 'balanced' && b.accuracy < 0.8)
    .map((b) => {
      // direction is actual vs expected: 'over' = result came in ABOVE the
      // estimate, so the estimate was too low (and the other way round).
      const side = b.bias === 'over' ? 'too low' : 'too high';
      const pct = Math.round((1 - b.accuracy) * 100);
      return {
        actorId: b.actor_id,
        actorName: b.display_name,
        metric: b.metric,
        scope: b.metric,
        note:
          `${b.display_name} estimates ${b.metric} ${side} in ` +
          `${b.bias === 'over' ? b.over_count : b.under_count} of ${b.n} scored runs ` +
          `(off by about ${pct}% on average). Adjust the next estimate accordingly.`,
        evidenceN: b.n,
        avgAccuracy: b.accuracy,
      };
    });
}
