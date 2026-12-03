import { useState } from 'react';
import clsx from 'clsx';
import { Card, ErrorBox } from '@/components/ui';
import { Badge, Select } from '@/components/form';
import { useAuth } from '@/core/auth';
import { fetchActors } from '@/lib/core';
import { supabase } from '@/lib/supabase';
import { useQuery } from '@/lib/useQuery';

type Status = 'open' | 'in_progress' | 'blocked' | 'done';
interface Row {
  id: string; title: string; detail: string | null; module: string | null; status: Status | 'cancelled';
  priority: number; assignee_actor_id: string | null; created_by_actor_id: string | null;
  target_metric: string | null; expected: number | null; due_on: string | null;
}

const COLUMNS: { key: Status; label: string; dot: string }[] = [
  { key: 'open', label: 'To do', dot: 'bg-[#94A3B8]' },
  { key: 'in_progress', label: 'In progress', dot: 'bg-agent' },
  { key: 'blocked', label: 'Blocked / needs approval', dot: 'bg-warn' },
  { key: 'done', label: 'Done', dot: 'bg-ok' },
];

async function fetchBoard(): Promise<Row[]> {
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const { data, error } = await supabase
    .from('tasks')
    .select('id, title, detail, module, status, priority, assignee_actor_id, created_by_actor_id, target_metric, expected, due_on')
    .or(`status.in.(open,in_progress,blocked),and(status.eq.done,updated_at.gte.${since})`)
    .order('priority')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as Row[];
}

export default function Tasks() {
  const { session, isLeadOrAdmin } = useAuth();
  const me = session?.user.id;
  const board = useQuery(fetchBoard);
  const actors = useQuery(fetchActors);
  const [module, setModule] = useState('all');
  const [who, setWho] = useState<'all' | 'mine' | 'agents'>('all');
  const [err, setErr] = useState<unknown>(null);

  const actor = (id: string | null) => (actors.data ?? []).find((a) => a.id === id);
  const rows = (board.data ?? []).filter((t) => {
    if (module !== 'all' && t.module !== module) return false;
    if (who === 'mine' && t.assignee_actor_id !== me) return false;
    if (who === 'agents' && actor(t.assignee_actor_id)?.kind !== 'agent') return false;
    return true;
  });
  const modules = [...new Set((board.data ?? []).map((t) => t.module).filter(Boolean))] as string[];

  const move = async (t: Row, status: Status) => {
    setErr(null);
    const { error } = await supabase.from('tasks').update({ status, done_at: status === 'done' ? new Date().toISOString() : null }).eq('id', t.id);
    if (error) setErr(error);
    else board.refetch();
  };
  const canMove = (t: Row) => isLeadOrAdmin || t.assignee_actor_id === me || t.created_by_actor_id === me;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Task board</h1>
          <p className="mt-0.5 text-[12px] text-muted">People and agents post and pick up work here. Red deals, workflows and DSP opportunities all land on this board.</p>
        </div>
        <div className="ml-auto flex gap-2">
          <Select value={who} onChange={(e) => setWho(e.target.value as typeof who)} className="!w-32 !py-1">
            <option value="all">Everyone</option>
            <option value="mine">Mine</option>
            <option value="agents">Agents</option>
          </Select>
          <Select value={module} onChange={(e) => setModule(e.target.value)} className="!w-32 !py-1">
            <option value="all">All modules</option>
            {modules.map((m) => <option key={m} value={m}>{m}</option>)}
          </Select>
        </div>
      </div>
      {(err !== null || board.error !== null) && <ErrorBox error={err ?? board.error} />}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((c) => {
          const items = rows.filter((t) => t.status === c.key);
          return (
            <Card key={c.key} title={c.label} right={<span className="flex items-center gap-1.5"><span className={clsx('h-2 w-2 rounded-full', c.dot)} />{items.length}</span>}>
              <div className="flex flex-col gap-2">
                {items.length === 0 && <p className="py-4 text-center text-[11.5px] text-muted">Nothing here</p>}
                {items.map((t) => {
                  const a = actor(t.assignee_actor_id);
                  return (
                    <div key={t.id} className="rounded-lg border border-line p-2.5">
                      <div className="mb-1 flex items-center gap-1.5">
                        <Badge tone={t.priority <= 1 ? 'bad' : t.priority === 2 ? 'warn' : 'muted'}>P{t.priority}</Badge>
                        {t.module && <Badge tone="muted">{t.module}</Badge>}
                        {t.due_on && <span className="ml-auto text-[10px] text-muted">due {t.due_on}</span>}
                      </div>
                      <div className="text-[12px] font-semibold leading-snug text-navy">{t.title}</div>
                      {t.detail && <div className="mt-0.5 line-clamp-2 text-[10.5px] text-muted">{t.detail}</div>}
                      {t.target_metric && (
                        <div className="mt-1 text-[10.5px] text-[#55688B]">
                          {t.target_metric}{t.expected != null ? ` · expected ${Number(t.expected).toLocaleString('en-IN')}` : ''}
                        </div>
                      )}
                      <div className="mt-2 flex items-center gap-2">
                        <span className={clsx('rounded px-1.5 py-[1px] text-[10px] font-semibold', a?.kind === 'agent' ? 'bg-agent/10 text-agent' : 'bg-[#F2F4F8] text-[#55688B]')}>
                          {a ? `${a.kind === 'agent' ? '⚙ ' : ''}${a.display_name}` : 'Unassigned'}
                        </span>
                        {canMove(t) && (
                          <select
                            aria-label={`Move ${t.title}`}
                            value={t.status}
                            onChange={(e) => move(t, e.target.value as Status)}
                            className="ml-auto max-w-[8.5rem] rounded border border-line bg-white px-1 py-0.5 text-[10.5px]"
                          >
                            {COLUMNS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                          </select>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
