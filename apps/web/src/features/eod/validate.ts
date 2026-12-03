import type { AiTask } from './types';

/** Form state: everything is a string so inputs stay controlled. */
export interface Entry {
  key: string; fromAi: boolean;
  task: string; description: string; metric: string; value: string; source: string; source_ref: string;
  target_metric: string; target_link: string; baseline: string; expected: string; actual: string;
  impact: string; proof_url: string; note: string;
}
export type Errors = Partial<Record<keyof Entry, string>>;
const NUM = ['value', 'baseline', 'expected', 'actual'] as const;

let counter = 0;
export const emptyEntry = (fromAi = false): Entry => ({
  key: `e${Date.now()}_${counter++}`, fromAi, task: '', description: '', metric: '', value: '', source: '', source_ref: '',
  target_metric: '', target_link: '', baseline: '', expected: '', actual: '', impact: '', proof_url: '', note: '',
});

export const toNum = (v: string): number | null => {
  if (v.trim() === '') return null;
  const x = Number(v.replace(/,/g, ''));
  return Number.isFinite(x) ? x : NaN;
};
const str = (v: number | string | null) => (v === null || v === undefined ? '' : String(v));

export function fromAi(t: AiTask): Entry {
  return { ...emptyEntry(true), task: t.task, metric: str(t.metric), value: str(t.value), source: str(t.source),
    source_ref: str(t.source_ref), target_metric: str(t.target_metric), target_link: str(t.target_link),
    baseline: str(t.baseline), expected: str(t.expected), actual: str(t.actual), note: str(t.blocker) };
}

/** Mirrors the database rules R1/R3 so errors show before the RPC rejects. */
export function validateEntry(e: Entry): Errors {
  const err: Errors = {};
  if (!e.task.trim()) err.task = 'Task name is required';
  for (const f of NUM) if (Number.isNaN(toNum(e[f]))) err[f] = 'Enter a number';
  const val = toNum(e.value);
  if (val !== null && !Number.isNaN(val) && !e.source.trim()) err.source = 'Add a source for this value';
  const imp = toNum(e.impact);
  if (imp !== null && (!Number.isInteger(imp) || imp < 1 || imp > 5)) err.impact = 'Impact is 1 to 5';
  if (imp !== null && imp >= 3) {
    if (val === null) err.value = 'Impact 3 or higher needs a metric value';
    if (!e.proof_url.trim()) err.proof_url = 'Impact 3 or higher needs proof';
  }
  if (!e.target_metric.trim() && (toNum(e.baseline) !== null || toNum(e.expected) !== null))
    err.target_metric = 'Name the target metric for baseline or expected';
  return err;
}

export interface FormErrors { date?: string; text?: string; entries?: string }
export function validateForm(date: string, today: string, text: string, entries: Entry[], needText: boolean): FormErrors {
  const err: FormErrors = {};
  if (!date) err.date = 'Pick the reporting date';
  else if (date > today) err.date = 'The reporting date cannot be in the future';
  if (needText && !text.trim()) err.text = 'Describe your work before processing';
  if (!needText && entries.length === 0) err.entries = 'Add at least one task entry';
  return err;
}

export const hasErrors = (e: object) => Object.keys(e).length > 0;

export function toPayload(e: Entry) {
  const o = (v: string) => (v.trim() === '' ? null : v.trim());
  return { task: e.task.trim(), description: o(e.description), metric: o(e.metric), value: toNum(e.value),
    source: o(e.source), source_ref: o(e.source_ref), target_metric: o(e.target_metric),
    target_link: o(e.target_link), baseline: toNum(e.baseline), expected: toNum(e.expected),
    actual: toNum(e.actual), impact: toNum(e.impact), proof_url: o(e.proof_url), note: o(e.note) };
}
