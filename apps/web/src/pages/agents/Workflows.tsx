import { useState, type FormEvent } from 'react';
import { ActorChip, Card, Empty, ErrorBox } from '@/components/ui';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/form';
import { useAuth } from '@/core/auth';
import { fetchActors, type ActorRow } from '@/lib/core';
import { sinceLabel } from '@/lib/format';
import { useQuery } from '@/lib/useQuery';
import {
  completeStep, createWorkflow, decideStep, fetchRuns, fetchWorkflows, setWorkflowActive, startWorkflow,
  type Run, type RunStep, type StepDraft, type Workflow,
} from '@/lib/workflows';

const RUN_TONE = { running: 'agent', waiting_approval: 'warn', done: 'ok', rejected: 'bad', cancelled: 'muted' } as const;
const STEP_TONE = { in_progress: 'agent', waiting_approval: 'warn', approved: 'ok', done: 'ok', rejected: 'bad' } as const;

export default function Workflows() {
  const { isLeadOrAdmin, session, profile } = useAuth();
  const workflows = useQuery(fetchWorkflows);
  const runs = useQuery(fetchRuns);
  const actors = useQuery(fetchActors);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [starting, setStarting] = useState<Workflow | null>(null);
  const [acting, setActing] = useState<{ run: Run; step: RunStep; mode: 'complete' | 'decide' } | null>(null);
  const [err, setErr] = useState<unknown>(null);

  const actorById = (id: string | null) => (actors.data ?? []).find((a) => a.id === id);
  const wfById = (id: string) => (workflows.data ?? []).find((w) => w.id === id);
  const refresh = () => { workflows.refetch(); runs.refetch(); };

  const waiting = (runs.data ?? []).filter((r) => r.status === 'waiting_approval').length;
  const active = (runs.data ?? []).filter((r) => r.status === 'running').length;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Agents, humans & workflows</h1>
          <p className="mt-0.5 text-[13.5px] text-muted">
            Build a process once: which agent or person does each step, and where a human must approve. Every step becomes a task on the board.
          </p>
        </div>
        {isLeadOrAdmin && <Button className="ml-auto" onClick={() => setBuilderOpen(true)}>+ Workflow</Button>}
      </div>
      {err !== null && <ErrorBox error={err} />}

      <div className="flex flex-wrap gap-3 text-[13.5px]">
        <Badge tone="agent">{active} running</Badge>
        <Badge tone="warn">{waiting} waiting for approval</Badge>
        <Badge tone="muted">{(workflows.data ?? []).length} workflows</Badge>
      </div>

      <div className="grid gap-3.5 lg:grid-cols-2">
        {(workflows.data ?? []).map((w) => (
          <Card key={w.id} title={w.name} right={<Badge tone={w.active ? 'ok' : 'muted'}>{w.active ? 'Active' : 'Off'}</Badge>}>
            {w.description && <p className="mb-2.5 text-[13px] text-muted">{w.description}</p>}
            <ol className="flex flex-col gap-1.5">
              {w.workflow_steps.map((s) => {
                const a = actorById(s.actor_id);
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-[13px]">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-navy text-[11.5px] font-bold text-white">{s.position}</span>
                    <span className="font-semibold text-navy">{s.title}</span>
                    <span className="ml-auto flex items-center gap-1.5">
                      <Badge tone={s.actor_kind === 'agent' ? 'agent' : 'muted'}>{a ? a.display_name : s.actor_kind === 'agent' ? 'any agent' : 'any person'}</Badge>
                      {s.requires_approval && <Badge tone="warn">approval · {s.approver_role ?? 'lead'}</Badge>}
                    </span>
                  </li>
                );
              })}
            </ol>
            <div className="mt-3 flex gap-2">
              <Button disabled={!w.active} onClick={() => setStarting(w)}>Start run</Button>
              {isLeadOrAdmin && (
                <Button variant="ghost" onClick={async () => {
                  try { await setWorkflowActive(w.id, !w.active); refresh(); } catch (e) { setErr(e); }
                }}>{w.active ? 'Turn off' : 'Turn on'}</Button>
              )}
            </div>
          </Card>
        ))}
        {(workflows.data ?? []).length === 0 && <Empty>{workflows.loading ? 'Loading…' : 'No workflows yet.'}</Empty>}
      </div>

      <Card title="Runs" right="latest 50">
        {(runs.data ?? []).length === 0 ? <Empty>No runs yet. Start one from a workflow above.</Empty> : (
          <div className="flex flex-col divide-y divide-line">
            {(runs.data ?? []).map((r) => (
              <div key={r.id} className="py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold text-navy">{r.subject}</span>
                  <span className="text-[12.5px] text-muted">· {wfById(r.workflow_id)?.name ?? 'workflow'} · {sinceLabel(r.started_at)}</span>
                  <span className="ml-auto"><Badge tone={RUN_TONE[r.status]}>{r.status.replace('_', ' ')}</Badge></span>
                </div>
                <div className="mt-1.5 flex flex-col gap-1">
                  {r.workflow_run_steps.map((st) => {
                    const def = wfById(r.workflow_id)?.workflow_steps.find((s) => s.id === st.step_id);
                    const a = actorById(st.assignee_actor_id);
                    const canComplete = st.status === 'in_progress';
                    const canDecide = st.status === 'waiting_approval' && st.assignee_actor_id !== session?.user.id &&
                      (profile?.role === 'admin' || profile?.role === (def?.approver_role ?? 'lead'));
                    return (
                      <div key={st.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                        <span className="w-5 text-center font-bold text-muted">{st.position}</span>
                        <span>{def?.title ?? 'step'}</span>
                        {a && <ActorChip name={a.display_name} kind={a.kind} />}
                        <Badge tone={STEP_TONE[st.status]}>{st.status.replace('_', ' ')}</Badge>
                        {st.output && <span className="text-muted">“{st.output}”</span>}
                        <span className="ml-auto flex gap-1.5">
                          {canComplete && <Button variant="ghost" className="!px-2 !py-1 !text-[12.5px]" onClick={() => setActing({ run: r, step: st, mode: 'complete' })}>Mark done</Button>}
                          {canDecide && <Button className="!px-2 !py-1 !text-[12.5px]" onClick={() => setActing({ run: r, step: st, mode: 'decide' })}>Review</Button>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Builder
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        actors={actors.data ?? []}
        createdBy={session?.user.id ?? ''}
        onSaved={refresh}
      />
      <StartModal wf={starting} onClose={() => setStarting(null)} onSaved={refresh} />
      <ActModal acting={acting} onClose={() => setActing(null)} onSaved={refresh} />
    </div>
  );
}

function Builder({ open, onClose, actors, createdBy, onSaved }: {
  open: boolean; onClose: () => void; actors: ActorRow[]; createdBy: string; onSaved: () => void;
}) {
  const blank: StepDraft = { title: '', actor_kind: 'agent', actor_id: '', requires_approval: false, approver_role: 'lead' };
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [module, setModule] = useState('');
  const [steps, setSteps] = useState<StepDraft[]>([{ ...blank }, { ...blank, actor_kind: 'person', requires_approval: false }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const set = (i: number, patch: Partial<StepDraft>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const clean = steps.filter((s) => s.title.trim());
      if (clean.some((s) => s.actor_kind === 'agent' && !s.requires_approval && /send|pay|message|email/i.test(s.title))) {
        throw new Error('An agent step that sends messages or moves money must need human approval.');
      }
      await createWorkflow({ name, description, module, steps: clean, createdBy });
      setName(''); setDescription(''); setModule(''); setSteps([{ ...blank }]);
      onSaved(); onClose();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="New workflow" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 sm:col-span-1"><Label>NAME</Label><Input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Lead qualification" /></div>
          <div className="col-span-2 sm:col-span-1"><Label>MODULE</Label>
            <Select value={module} onChange={(e) => setModule(e.target.value)}>
              <option value="">—</option>
              {['scouting', 'pulse', 'eod', 'dsp', 'pate', 'brain'].map((m) => <option key={m}>{m}</option>)}
            </Select>
          </div>
          <div className="col-span-2"><Label>WHAT IT ACHIEVES</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        </div>

        <div className="flex flex-col gap-2">
          <Label>STEPS (IN ORDER)</Label>
          {steps.map((s, i) => (
            <div key={i} className="rounded-lg border border-line p-2.5">
              <div className="mb-2 flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-navy text-[11.5px] font-bold text-white">{i + 1}</span>
                <Input value={s.title} onChange={(e) => set(i, { title: e.target.value })} placeholder="What happens in this step" />
                {steps.length > 1 && <button type="button" className="text-[16px] text-muted hover:text-bad" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>×</button>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Select value={s.actor_kind} onChange={(e) => set(i, { actor_kind: e.target.value as StepDraft['actor_kind'], actor_id: '' })}>
                  <option value="agent">Done by an agent</option>
                  <option value="person">Done by a person</option>
                </Select>
                <Select value={s.actor_id} onChange={(e) => set(i, { actor_id: e.target.value })}>
                  <option value="">{s.actor_kind === 'agent' ? 'Any agent' : 'Anyone'}</option>
                  {actors.filter((a) => a.kind === s.actor_kind).map((a) => <option key={a.id} value={a.id}>{a.display_name}</option>)}
                </Select>
                <label className="flex items-center gap-2 text-[13px] text-[#40506B]">
                  <input type="checkbox" checked={s.requires_approval} onChange={(e) => set(i, { requires_approval: e.target.checked })} />
                  Needs human approval
                </label>
                {s.requires_approval && (
                  <Select value={s.approver_role} onChange={(e) => set(i, { approver_role: e.target.value as StepDraft['approver_role'] })}>
                    <option value="lead">Approved by a lead</option>
                    <option value="finance">Approved by finance</option>
                    <option value="admin">Approved by an admin</option>
                  </Select>
                )}
              </div>
            </div>
          ))}
          <Button type="button" variant="ghost" onClick={() => setSteps([...steps, { ...blank }])}>+ Add step</Button>
          <p className="text-[12px] text-muted">Rule: anything that messages a client or moves money needs a human approval step.</p>
        </div>
        {error !== null && <ErrorBox error={error} />}
        <Button type="submit" disabled={busy}>Save workflow</Button>
      </form>
    </Modal>
  );
}

function StartModal({ wf, onClose, onSaved }: { wf: Workflow | null; onClose: () => void; onSaved: () => void }) {
  const [subject, setSubject] = useState('');
  const [error, setError] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try { await startWorkflow(wf!.id, subject); setSubject(''); onSaved(); onClose(); } catch (err) { setError(err); }
  };
  return (
    <Modal open={!!wf} title={`Start · ${wf?.name ?? ''}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div><Label>FOR WHAT?</Label><Input value={subject} onChange={(e) => setSubject(e.target.value)} required placeholder="e.g. Licious coupon partners" /></div>
        {error !== null && <ErrorBox error={error} />}
        <Button type="submit">Start</Button>
      </form>
    </Modal>
  );
}

function ActModal({ acting, onClose, onSaved }: {
  acting: { run: Run; step: RunStep; mode: 'complete' | 'decide' } | null; onClose: () => void; onSaved: () => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<unknown>(null);
  const run = async (approve?: boolean) => {
    if (!acting) return;
    setError(null);
    try {
      if (acting.mode === 'complete') await completeStep(acting.step.id, text);
      else await decideStep(acting.step.id, !!approve, text);
      setText(''); onSaved(); onClose();
    } catch (err) { setError(err); }
  };
  return (
    <Modal open={!!acting} title={acting?.mode === 'decide' ? 'Review step' : 'Mark step done'} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {acting?.step.output && <p className="rounded-lg bg-canvas p-2.5 text-[13.5px]">Output: “{acting.step.output}”</p>}
        <div>
          <Label>{acting?.mode === 'decide' ? 'NOTE (WHY)' : 'WHAT WAS PRODUCED'}</Label>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={acting?.mode === 'decide' ? 'Optional' : 'e.g. 5 leads found'} />
        </div>
        {error !== null && <ErrorBox error={error} />}
        {acting?.mode === 'decide' ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="danger" onClick={() => run(false)}>Reject</Button>
            <Button onClick={() => run(true)}>Approve</Button>
          </div>
        ) : (
          <Button onClick={() => run()}>Done</Button>
        )}
        <p className="text-[12px] text-muted">Approving or rejecting an agent's step is scored on the Brain's feedback loop.</p>
      </div>
    </Modal>
  );
}
