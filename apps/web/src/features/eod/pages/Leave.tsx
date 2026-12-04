import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, inputCls, Loading } from '@/features/eod/ui';
import { useQuery } from '@/lib/useQuery';
import { useSession } from '@/lib/session';
import { decideLeave, listLeaves, requestLeave } from '../api';
import type { Leave as L } from '../types';

const tone = { pending: 'warn', approved: 'ok', rejected: 'bad' } as const;

export default function Leave() {
  const { uid, role } = useSession();
  const canDecide = role === 'lead' || role === 'admin';
  const q = useQuery(listLeaves, []);
  const [f, setF] = useState({ type: '', start: '', end: '', reason: '' });
  const [fe, setFe] = useState<Record<string, string>>({});
  const [err, setErr] = useState<unknown>(null);
  const types = [...new Set((q.data ?? []).map((l) => l.leave_type).filter(Boolean))];
  const mine = (q.data ?? []).filter((l) => l.actor_id === uid);
  const pending = (q.data ?? []).filter((l) => l.status === 'pending' && l.actor_id !== uid);

  async function submit() {
    const e: Record<string, string> = {};
    if (!f.type.trim()) e.type = 'Leave type is required';
    if (!f.start) e.start = 'Pick a start date';
    if (!f.end) e.end = 'Pick an end date';
    if (f.start && f.end && f.end < f.start) e.end = 'End date is before the start date';
    setFe(e); if (Object.keys(e).length) return;
    setErr(null);
    try { await requestLeave(f.type.trim(), f.start, f.end, f.reason.trim() || null); setF({ type: '', start: '', end: '', reason: '' }); q.refetch(); }
    catch (x) { setErr(x); }
  }
  async function decide(l: L, d: 'approved' | 'rejected') {
    const note = d === 'rejected' ? window.prompt('Reason for rejecting (optional)') : null;
    if (d === 'rejected' && note === null) return;
    try { await decideLeave(l.id, d, note || null); q.refetch(); } catch (x) { setErr(x); }
  }

  return (
    <div className="space-y-4">
      <Card title="Request leave">
        <div className="grid gap-2.5 sm:grid-cols-3">
          <Field label="Leave type" error={fe.type} hint="Pick an existing type or type a new one">
            <Input list="leave-types" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} />
            <datalist id="leave-types">{types.map((t) => <option key={t} value={t} />)}</datalist></Field>
          <Field label="Start date" error={fe.start}><Input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
          <Field label="End date" error={fe.end}><Input type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
        </div>
        <div className="mt-2.5"><Field label="Reason"><textarea className={inputCls} rows={2} value={f.reason}
          onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field></div>
        {!!err && <div className="mt-3"><ErrorBox error={err} /></div>}
        <Button className="mt-3" onClick={submit}>Request leave</Button>
      </Card>
      {canDecide && (
        <Card title="Waiting for your decision">
          {pending.length === 0 ? <Empty>No pending requests.</Empty> : pending.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center gap-2 border-t border-line py-2 text-[14.5px] first:border-0">
              <span className="font-semibold">{l.actors?.display_name}</span><span>{l.leave_type}</span>
              <span className="text-muted">{l.start_date} to {l.end_date}</span><span className="flex-1 text-muted">{l.reason}</span>
              <Button onClick={() => decide(l, 'approved')}>Approve</Button>
              <Button variant="danger" onClick={() => decide(l, 'rejected')}>Reject</Button>
            </div>))}
        </Card>)}
      <Card title="My leave history">
        {q.loading ? <Loading what="leave" /> : q.error ? <ErrorBox error={q.error} retry={q.refetch} /> :
          mine.length === 0 ? <Empty>No leave requests yet.</Empty> : mine.map((l) => (
            <div key={l.id} className="flex flex-wrap gap-2 border-t border-line py-2 text-[14.5px] first:border-0">
              <Badge tone={tone[l.status]}>{l.status}</Badge><span>{l.leave_type}</span>
              <span className="text-muted">{l.start_date} to {l.end_date}</span>
              {l.decision_note && <span className="text-muted">· {l.decision_note}</span>}
            </div>))}
      </Card>
    </div>
  );
}
