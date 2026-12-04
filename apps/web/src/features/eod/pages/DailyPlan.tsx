import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, inputCls, Loading } from '@/features/eod/ui';
import { useQuery } from '@/lib/useQuery';
import { useSession } from '@/lib/session';
import { createPlanTask, listDeals, listPlanTasks } from '../api';
import { toNum } from '../validate';

export default function DailyPlan() {
  const { uid } = useSession();
  const tasks = useQuery(() => (uid ? listPlanTasks(uid) : Promise.resolve([])), [uid]);
  const deals = useQuery(listDeals, []);
  const [f, setF] = useState({ title: '', description: '', deadline: '', link_id: '', target_metric: '', baseline: '', expected: '' });
  const [err, setErr] = useState<unknown>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });

  async function add() {
    const e: Record<string, string> = {};
    if (!f.title.trim()) e.title = 'Task name is required';
    if (!f.target_metric.trim()) e.target_metric = 'Every planned task names the metric it should move';
    if (Number.isNaN(toNum(f.baseline))) e.baseline = 'Enter a number';
    if (Number.isNaN(toNum(f.expected))) e.expected = 'Enter a number';
    setFieldErr(e);
    if (Object.keys(e).length) return;
    setBusy(true); setErr(null);
    try {
      await createPlanTask({ title: f.title.trim(), description: f.description || null, deadline: f.deadline || null,
        link_id: f.link_id || null, target_metric: f.target_metric.trim(), baseline: toNum(f.baseline), expected: toNum(f.expected) });
      setF({ title: '', description: '', deadline: '', link_id: '', target_metric: '', baseline: '', expected: '' });
      tasks.refetch();
    } catch (x) { setErr(x); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <Card title="Add a task to today’s plan">
        <div className="grid gap-2.5 sm:grid-cols-2">
          <Field label="Task name" error={fieldErr.title}><Input value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
          <Field label="Deadline"><Input type="datetime-local" value={f.deadline} onChange={(e) => set('deadline', e.target.value)} /></Field>
          <Field label="Deal" hint={deals.error ? 'Deals could not be loaded' : undefined}>
            <select className={inputCls} value={f.link_id} disabled={!!deals.error} onChange={(e) => set('link_id', e.target.value)}>
              <option value="">No deal</option>
              {(deals.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.client?.name ?? '?'} × {d.vendor?.name ?? '?'}</option>)}
            </select>
          </Field>
          <Field label="What you will measure" error={fieldErr.target_metric}><Input value={f.target_metric} onChange={(e) => set('target_metric', e.target.value)} /></Field>
          <Field label="Where it is now (number)" error={fieldErr.baseline}><Input inputMode="decimal" value={f.baseline} onChange={(e) => set('baseline', e.target.value)} /></Field>
          <Field label="What you expect (number)" error={fieldErr.expected}><Input inputMode="decimal" value={f.expected} onChange={(e) => set('expected', e.target.value)} /></Field>
        </div>
        <div className="mt-2.5"><Field label="Description">
          <textarea className={inputCls} rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field></div>
        {!!err && <div className="mt-3"><ErrorBox error={err} /></div>}
        <Button className="mt-3" onClick={add} disabled={busy}>Add to plan</Button>
      </Card>
      <Card title="My tasks" right="move tasks on the Tasks page">
        {tasks.loading ? <Loading what="tasks" /> : tasks.error ? <ErrorBox error={tasks.error} retry={tasks.refetch} /> :
          !tasks.data?.length ? <Empty>No tasks yet. Plan your first task above.</Empty> : (
            <div className="overflow-x-auto"><table className="w-full text-left text-[14px]">
              <thead className="text-muted"><tr><th className="py-1">Task</th><th>Status</th><th>Deadline</th><th>Metric</th><th>Baseline</th><th>Expected</th><th>Actual</th></tr></thead>
              <tbody>{tasks.data.map((t) => (
                <tr key={t.id} className="border-t border-line">
                  <td className="py-1.5">{t.title}</td><td><Badge>{t.status}</Badge></td>
                  <td>{t.deadline?.slice(0, 10) ?? '–'}</td><td>{t.target_metric ?? '–'}</td>
                  <td>{t.baseline ?? '–'}</td><td>{t.expected ?? '–'}</td><td>{t.actual ?? '–'}</td></tr>))}
              </tbody></table></div>)}
      </Card>
    </div>
  );
}
