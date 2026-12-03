/**
 * Public surface for the rest of the monorepo.
 *
 *   import { recordExpectation, recordOutcome, getContextNotes, callLLM } from '@/index';
 */
export {
  recordExpectation,
  recordOutcome,
  getContextNotes,
  type RecordExpectationInput,
  type RecordOutcomeInput,
  type ContextNote,
} from './lib/feedback';

export { callLLM, callLLMJson, type ChatMessage } from './lib/llm';

export type { MetricKind, SubjectType, ActorKind } from './lib/types';
