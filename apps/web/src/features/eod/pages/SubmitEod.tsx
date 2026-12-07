import { AI_ENABLED } from '@/lib/llm';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, ErrorBox, Field, inputCls, Input } from '@/features/eod/ui';
import { todayIST } from '@/lib/session';
import { getProcessing, reportDetail, requestProcessing, submitReviewed } from '../api';
import EntryForm from '../EntryForm';
import type { Processing } from '../types';
import { Entry, emptyEntry, fromAi, hasErrors, toPayload, validateEntry, validateForm } from '../validate';

const DRAFT = 'eod:draft';
const ERR_TEXT: Record<string, string> = {
  ollama_unavailable: 'The AI service is not reachable.',
  ollama_timeout: 'The AI service took too long.',
  invalid_model_output: 'The AI returned output that failed validation.',
  max_attempts: 'Processing was tried several times and did not finish.',
};
const POLL_MS = 2000, GIVE_UP_MS = 180000;

type Step = 'form' | 'processing' | 'review';

export default function SubmitEod() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const editId = sp.get('edit');
  const today = todayIST();
  const [date, setDate] = useState(today);
  const [text, setText] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [blockers, setBlockers] = useState<string[]>([]);
  const [step, setStep] = useState<Step>('form');
  const [proc, setProc] = useState<Processing | null>(null);
  const [review, setReview] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [showErr, setShowErr] = useState(false);
  const key = useRef(crypto.randomUUID());   // one idempotency key per attempt

  // restore draft (never lose input when processing fails)
  useEffect(() => {
    if (editId) {
      reportDetail(editId).then((d) => {
        setDate(d.report.report_date); setText(d.report.body);
        setEntries(d.tasks.map((t) => ({ ...emptyEntry(), task: t.title, description: t.description ?? '', metric: t.metric ?? '',
          value: t.value?.toString() ?? '', source: t.source ?? '', source_ref: t.source_ref ?? '', target_metric: t.target_metric ?? '',
          target_link: t.target_link ?? '', baseline: t.baseline?.toString() ?? '', expected: t.expected?.toString() ?? '',
          actual: t.actual?.toString() ?? '', impact: t.impact?.toString() ?? '', proof_url: t.proof_url ?? '' })));
      }).catch(setError);
      return;
    }
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT) ?? 'null');
      if (d) { setDate(d.date ?? today); setText(d.text ?? ''); setEntries(d.entries ?? []); setBlockers(d.blockers ?? []); }
    } catch { /* ignore a corrupt draft */ }
  }, [editId, today]);
  useEffect(() => {
    if (step === 'form' && !editId) localStorage.setItem(DRAFT, JSON.stringify({ date, text, entries, blockers }));
  }, [date, text, entries, blockers, step, editId]);

  const errs = (needText: boolean) => validateForm(date, today, text, entries, needText);
  const entryErrs = entries.map(validateEntry);

  const poll = useCallback(async (id: string) => {
    const start = Date.now();
    while (Date.now() - start < GIVE_UP_MS) {
      const p = await getProcessing(id);
      setProc(p);
      if (p.status === 'extracted' || p.status === 'failed') return p;
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    throw new Error('Processing is taking longer than expected. Your draft is saved; try again or continue manually.');
  }, []);

  async function processWithAi() {
    setShowErr(true);
    if (hasErrors(errs(true)) || entryErrs.some(hasErrors)) return;
    setBusy(true); setError(null); setStep('processing');
    try {
      const first = await requestProcessing(key.current, date, text);
      setProc(first);
      const done = await poll(first.id);
      if (done.status === 'extracted' && done.ai_output) {
        // AI tasks keep their order (accuracy is scored by position); manual entries are appended.
        setReview([...done.ai_output.tasks.map(fromAi), ...entries]);
        setStep('review');
      }
    } catch (e) { setError(e); }
    finally { setBusy(false); }
  }

  async function saveWithoutAi() {
    setShowErr(true);
    if (hasErrors(errs(false)) || entryErrs.some(hasErrors)) return;
    setBusy(true); setError(null);
    try {
      const p = await requestProcessing(key.current, date, text || '(entered manually)', true);
      await finish(p.id, entries);
    } catch (e) { setError(e); setBusy(false); }
  }

  async function finish(id: string, list: Entry[]) {
    try {
      await submitReviewed(id, text, list.map(toPayload), blockers.filter((b) => b.trim()).map((d) => ({ description: d })));
      localStorage.removeItem(DRAFT);
      nav('/eod/history', { state: { saved: true } });
    } catch (e) { setError(e); setBusy(false); }
  }

  const failed = proc?.status === 'failed';
  const reviewErrs = review.map(validateEntry);

  if (step === 'processing') {
    return (
      <Card title="AI is reading your report">
        <div className="mb-3 text-[14px]" role="status">
          Status: <Badge tone={failed ? 'bad' : 'agent'}>{proc?.status ?? 'queued'}</Badge>
          {!failed && !error && <span className="ml-2 text-muted">Waiting for the extraction service…</span>}
        </div>
        {failed && <ErrorBox error={new Error(`${ERR_TEXT[proc!.error_code ?? ''] ?? 'Processing failed.'} Your report text is kept.`)} />}
        {!!error && <ErrorBox error={error} />}
        <div className="mt-3 flex gap-2">
          {(failed || !!error) && (
            <>
              <Button onClick={() => { key.current = crypto.randomUUID(); void processWithAi(); }} disabled={busy}>Try again</Button>
              <Button variant="ghost" onClick={() => { setStep('form'); setError(null); }}>Back to my draft</Button>
            </>
          )}
        </div>
      </Card>
    );
  }

  if (step === 'review' && proc) {
    const ai = proc.ai_output!;
    return (
      <div className="space-y-4">
        <Card title="1. What you wrote" right={<Badge tone="ok">your input</Badge>}>
          <pre className="whitespace-pre-wrap text-[14.5px]">{proc.original_text}</pre>
        </Card>
        <Card title="2. What the AI understood" right={<Badge tone="agent">AI · read only</Badge>}>
          <p className="mb-2 text-[13.5px] text-muted">
            Reported figures are claims, not confirmed. {ai.confidence !== null && `Model self-reported confidence: ${Math.round(ai.confidence * 100)}%.`}
          </p>
          {ai.missing_fields.length > 0 && (
            <ul className="mb-2 list-disc pl-5 text-[13.5px] text-warn">{ai.missing_fields.map((m) => <li key={m}>{m}</li>)}</ul>
          )}
          <pre className="max-h-48 overflow-auto rounded bg-canvas p-2 text-[13px]">{JSON.stringify(ai.tasks, null, 2)}</pre>
        </Card>
        <Card title="3. Fix anything wrong, then submit" right={<Badge tone="ok">this is what gets saved</Badge>}>
          <div className="space-y-3">
            {review.map((e, i) => (
              <div key={e.key}>
                <div className="mb-1">{e.fromAi ? <Badge tone="agent">from AI</Badge> : <Badge tone="plain">added by you</Badge>}</div>
                <EntryForm entry={e} errors={showErr ? reviewErrs[i] : {}}
                  onChange={(n) => setReview(review.map((x, j) => (j === i ? n : x)))}
                  onRemove={() => setReview(review.filter((_, j) => j !== i))} />
              </div>
            ))}
            <Button variant="ghost" onClick={() => setReview([...review, emptyEntry()])}>Add a task</Button>
          </div>
          {!!error && <div className="mt-3"><ErrorBox error={error} /></div>}
          <div className="mt-4 flex gap-2">
            <Button disabled={busy || review.length === 0} onClick={() => {
              setShowErr(true);
              if (reviewErrs.some(hasErrors)) return;
              if (window.confirm('Submit this reviewed report?')) { setBusy(true); void finish(proc.id, review); }
            }}>Confirm and submit</Button>
            <Button variant="ghost" onClick={() => setStep('form')}>Back to edit my draft</Button>
          </div>
        </Card>
      </div>
    );
  }

  const fe = showErr ? errs(true) : {};
  return (
    <Card title={editId ? 'Edit EOD report' : 'Report my day'}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Reporting date" error={fe.date}>
          <Input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <div className="mt-3">
        <Field label="What did you do today? Write normally, like a WhatsApp message. Add numbers and where they came from." error={fe.text}>
          <textarea className={inputCls} rows={6} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </div>
      <h3 className="mb-2 mt-5 text-[14.5px] font-semibold">Tasks (optional if you use AI)</h3>
      {showErr && errs(false).entries && !text && <p role="alert" className="mb-2 text-[12.5px] font-semibold text-bad">{errs(false).entries}</p>}
      <div className="space-y-3">
        {entries.map((e, i) => (
          <EntryForm key={e.key} entry={e} errors={showErr ? entryErrs[i] : {}}
            onChange={(n) => setEntries(entries.map((x, j) => (j === i ? n : x)))}
            onRemove={() => setEntries(entries.filter((_, j) => j !== i))} />
        ))}
      </div>
      <Button variant="ghost" className="mt-2" onClick={() => setEntries([...entries, emptyEntry()])}>Add a task</Button>
      <h3 className="mb-2 mt-5 text-[14.5px] font-semibold">Anything stopping your work?</h3>
      {blockers.map((b, i) => (
        <div key={i} className="mb-2 flex gap-2">
          <Input value={b} aria-label={`Blocker ${i + 1}`} onChange={(e) => setBlockers(blockers.map((x, j) => (j === i ? e.target.value : x)))} />
          <Button variant="ghost" onClick={() => setBlockers(blockers.filter((_, j) => j !== i))}>Remove</Button>
        </div>
      ))}
      <Button variant="ghost" onClick={() => setBlockers([...blockers, ''])}>Add a problem</Button>
      {!!error && <div className="mt-3"><ErrorBox error={error} /></div>}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button onClick={saveWithoutAi} disabled={busy}>Submit report</Button>
        <Button variant="ghost" onClick={processWithAi} disabled={busy || !AI_ENABLED} title={AI_ENABLED ? undefined : 'AI is not switched on yet'}>
          {AI_ENABLED ? 'Check with AI' : 'Check with AI (coming soon)'}
        </Button>
      </div>
      <p className="mt-2 text-[12.5px] text-muted">Your draft is stored in this browser until you submit.</p>
    </Card>
  );
}
