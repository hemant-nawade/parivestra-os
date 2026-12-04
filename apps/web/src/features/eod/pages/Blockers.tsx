import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, inputCls, Loading } from '@/features/eod/ui';
import { useQuery } from '@/lib/useQuery';
import { useSession } from '@/lib/session';
import { createBlocker, listBlockers, recentTaskLogs, updateBlocker } from '../api';
import type { Blocker } from '../types';

export default function Blockers() {
  const { uid, role } = useSession();
  const wide = role === 'lead' || role === 'admin';
  const [unresolvedOnly, setUnresolved] = useState(true);
  const q = useQuery(() => (uid ? listBlockers(uid, !wide) : Promise.resolve([])), [uid, wide]);
  const logs = useQuery(() => (uid ? recentTaskLogs(uid) : Promise.resolve([])), [uid]);
  const [desc, setDesc] = useState(''); const [prio, setPrio] = useState('3'); const [log, setLog] = useState('');
  const [err, setErr] = useState<unknown>(null); const [fe, setFe] = useState('');

  async function add() {
    if (!desc.trim()) { setFe('Describe what is blocking you'); return; }
    setFe(''); setErr(null);
    try { await createBlocker(desc.trim(), Number(prio), log || null); setDesc(''); q.refetch(); } catch (e) { setErr(e); }
  }
  async function move(b: Blocker, s: Blocker['status']) {
    try { await updateBlocker(b.id, s); q.refetch(); } catch (e) { setErr(e); }
  }
  const rows = (q.data ?? []).filter((b) => !unresolvedOnly || b.status !== 'resolved');

  return (
    <div className="space-y-4">
      <Card title="New blocker">
        <div className="grid gap-2.5 sm:grid-cols-3">
          <div className="sm:col-span-3"><Field label="Description" error={fe}><Input value={desc} onChange={(e) => setDesc(e.target.value)} /></Field></div>
          <Field label="Priority (1 = highest)"><select className={inputCls} value={prio} onChange={(e) => setPrio(e.target.value)}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select></Field>
          <Field label="Related task"><select className={inputCls} value={log} onChange={(e) => setLog(e.target.value)}>
            <option value="">None</option>{(logs.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></Field>
        </div>
        <Button className="mt-3" onClick={add}>Add blocker</Button>
      </Card>
      {!!err && <ErrorBox error={err} />}
      <Card title="Blockers" right={<label className="flex items-center gap-1.5"><input type="checkbox" checked={unresolvedOnly}
        onChange={(e) => setUnresolved(e.target.checked)} />Unresolved only</label>}>
        {q.loading ? <Loading what="blockers" /> : q.error ? <ErrorBox error={q.error} retry={q.refetch} /> :
          rows.length === 0 ? <Empty>No blockers to show.</Empty> : (
            <ul className="divide-y divide-line text-[14.5px]">{rows.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-2 py-2">
                <Badge tone={b.status === 'resolved' ? 'ok' : 'warn'}>{b.status.replace('_', ' ')}</Badge>
                <Badge>P{b.priority}</Badge><span className="flex-1">{b.description}</span>
                <span className="text-[12.5px] text-muted">{b.actors?.display_name ?? ''} · opened {b.created_at.slice(0, 10)}
                  {b.resolved_at && ` · resolved ${b.resolved_at.slice(0, 10)}`}</span>
                {b.status === 'open' && <Button variant="ghost" onClick={() => move(b, 'in_progress')}>In progress</Button>}
                {b.status !== 'resolved' && <Button variant="ghost" onClick={() => { if (window.confirm('Mark this blocker resolved?')) void move(b, 'resolved'); }}>Resolve</Button>}
              </li>))}</ul>)}
      </Card>
    </div>
  );
}
