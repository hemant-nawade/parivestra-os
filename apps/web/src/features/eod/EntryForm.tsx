import { Field, Input, inputCls } from '@/features/eod/ui';
import type { Entry, Errors } from './validate';

const TXT: [keyof Entry, string][] = [
  ['task', 'Task name'], ['metric', 'Metric (count, ₹, %)'], ['value', 'Actual value'], ['source', 'Source'],
  ['source_ref', 'Source reference'], ['target_metric', 'Target metric'], ['target_link', 'Target link'],
  ['baseline', 'Baseline'], ['expected', 'Expected result'], ['actual', 'Actual result'],
  ['impact', 'Impact (1 to 5)'], ['proof_url', 'Supporting proof (link)'],
];

export default function EntryForm({ entry, errors, onChange, onRemove, readOnlyKeys = [] }: {
  entry: Entry; errors: Errors; onChange: (e: Entry) => void; onRemove?: () => void; readOnlyKeys?: (keyof Entry)[];
}) {
  const set = (k: keyof Entry, v: string) => onChange({ ...entry, [k]: v });
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="grid gap-2.5 sm:grid-cols-2">
        {TXT.map(([k, label]) => (
          <Field key={k} label={label} error={errors[k]}>
            <Input value={String(entry[k])} readOnly={readOnlyKeys.includes(k)}
              inputMode={['value', 'baseline', 'expected', 'actual', 'impact'].includes(k) ? 'decimal' : undefined}
              placeholder={entry.fromAi && String(entry[k]) === '' ? 'Missing: fill in or leave empty' : undefined}
              onChange={(ev) => set(k, ev.target.value)} />
          </Field>
        ))}
      </div>
      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
        <Field label="Task description">
          <textarea className={inputCls} rows={2} value={entry.description} onChange={(ev) => set('description', ev.target.value)} />
        </Field>
        <Field label="Notes">
          <textarea className={inputCls} rows={2} value={entry.note} onChange={(ev) => set('note', ev.target.value)} />
        </Field>
      </div>
      {onRemove && <button type="button" className="mt-2 text-[13.5px] font-semibold text-bad" onClick={onRemove}>Remove entry</button>}
    </div>
  );
}
