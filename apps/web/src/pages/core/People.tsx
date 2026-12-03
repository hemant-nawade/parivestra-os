import { useState, type FormEvent } from 'react';
import { ActorChip, Card, Empty, ErrorBox } from '@/components/ui';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/form';
import { useAuth, type RoleName } from '@/core/auth';
import { createAgent, fetchActors, fetchAgents, fetchProfiles, setAgentKilled, setRole, type AgentRow } from '@/lib/core';
import { useQuery } from '@/lib/useQuery';

const AUTONOMY_HINT: Record<AgentRow['autonomy'], string> = {
  L0: 'observe',
  L1: 'suggest',
  L2: 'act with approval',
  L3: 'act alone within limits',
};

export default function People() {
  const { isAdmin, isLeadOrAdmin, profile, refreshProfile } = useAuth();
  const profiles = useQuery(fetchProfiles);
  const actors = useQuery(fetchActors);
  const agents = useQuery(fetchAgents);
  const [agentOpen, setAgentOpen] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  const actorName = (id: string | null) => (actors.data ?? []).find((a) => a.id === id)?.display_name ?? '—';
  const offline = (actors.data ?? []).filter((a) => a.kind === 'person' && !a.profile_id);

  if (profiles.error) return <ErrorBox error={profiles.error} />;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-end">
        <div>
          <h1 className="text-xl font-bold tracking-tight">People & agents</h1>
          <p className="mt-0.5 text-[12px] text-muted">
            Actors: anyone who does work. Tasks, credit and feedback scores attach to them.
          </p>
        </div>
        {isLeadOrAdmin && (
          <Button className="ml-auto" onClick={() => setAgentOpen(true)}>
            + Agent
          </Button>
        )}
      </div>

      {err !== null && <ErrorBox error={err} />}

      <Card title="People with a login" right={isAdmin ? 'admin can change roles' : undefined}>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-line text-left text-[9.5px] font-bold tracking-wider text-muted">
              <th className="pb-2 pr-2">NAME</th>
              <th className="pb-2 pr-2">EMAIL</th>
              <th className="pb-2">ROLE</th>
            </tr>
          </thead>
          <tbody className="text-[11.5px] text-[#40506B]">
            {(profiles.data ?? []).map((p) => (
              <tr key={p.id} className="border-b border-line/60 last:border-0">
                <td className="py-2 pr-2">
                  <ActorChip name={p.full_name || p.email || '—'} kind="person" />
                </td>
                <td className="py-2 pr-2">{p.email}</td>
                <td className="py-2">
                  {isAdmin && p.id !== profile?.id ? (
                    <select
                      value={p.role}
                      onChange={async (e) => {
                        try {
                          await setRole(p.id, e.target.value as RoleName);
                          profiles.refetch();
                          await refreshProfile();
                        } catch (error) {
                          setErr(error);
                        }
                      }}
                      className="rounded border border-line bg-white px-1.5 py-0.5 text-[11px]"
                    >
                      <option value="member">member (account owner)</option>
                      <option value="lead">lead</option>
                      <option value="finance">finance</option>
                      <option value="admin">admin</option>
                    </select>
                  ) : (
                    <Badge tone={p.role === 'admin' ? 'accent' : 'muted'}>{p.role}</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {offline.length > 0 && (
        <Card title="People without a login" right="from the sheet / demo data">
          <div className="flex flex-wrap gap-4">
            {offline.map((a) => (
              <ActorChip key={a.id} name={a.display_name} kind="person" />
            ))}
          </div>
        </Card>
      )}

      <Card title="Agents" right="job card · autonomy · kill switch">
        {(agents.data ?? []).length === 0 ? (
          <Empty>Koi agent nahi. "+ Agent" se pehla agent banao.</Empty>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-line text-left text-[9.5px] font-bold tracking-wider text-muted">
                <th className="pb-2 pr-2">AGENT</th>
                <th className="pb-2 pr-2">CODE</th>
                <th className="pb-2 pr-2">JOB</th>
                <th className="pb-2 pr-2">AUTONOMY</th>
                <th className="pb-2 pr-2">OWNER</th>
                <th className="pb-2 text-right">STATUS</th>
              </tr>
            </thead>
            <tbody className="text-[11.5px] text-[#40506B]">
              {(agents.data ?? []).map((g) => (
                <tr key={g.id} className="border-b border-line/60 last:border-0">
                  <td className="py-2 pr-2">
                    <ActorChip name={actorName(g.id)} kind="agent" />
                  </td>
                  <td className="py-2 pr-2 font-mono text-[11px]">{g.code}</td>
                  <td className="py-2 pr-2">{g.job}</td>
                  <td className="py-2 pr-2">
                    <Badge tone="agent">{g.autonomy}</Badge>{' '}
                    <span className="text-[10.5px] text-muted">{AUTONOMY_HINT[g.autonomy]}</span>
                  </td>
                  <td className="py-2 pr-2">{actorName(g.owner_actor_id)}</td>
                  <td className="py-2 text-right">
                    {isLeadOrAdmin ? (
                      <Button
                        variant={g.killed ? 'ghost' : 'danger'}
                        className="!px-2 !py-1 !text-[11px]"
                        onClick={async () => {
                          try {
                            await setAgentKilled(g.id, !g.killed);
                            agents.refetch();
                          } catch (error) {
                            setErr(error);
                          }
                        }}
                      >
                        {g.killed ? 'Turn on' : 'Kill switch'}
                      </Button>
                    ) : (
                      <Badge tone={g.killed ? 'bad' : 'ok'}>{g.killed ? 'off' : 'on'}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-[10.5px] text-muted">
          Put agents and people into processes in <a href="/workflows" className="font-semibold text-navy underline">Workflows</a>.
        </p>
      </Card>

      <AgentModal
        open={agentOpen}
        isAdmin={isAdmin}
        onClose={() => setAgentOpen(false)}
        onSaved={() => {
          agents.refetch();
          actors.refetch();
        }}
      />
    </div>
  );
}

function AgentModal({
  open,
  isAdmin,
  onClose,
  onSaved,
}: {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [job, setJob] = useState('');
  const [metric, setMetric] = useState('');
  const [autonomy, setAutonomy] = useState<AgentRow['autonomy']>('L0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createAgent({ name, code: code.toUpperCase(), job, autonomy, metric });
      setName('');
      setCode('');
      setJob('');
      setMetric('');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title="Add agent" onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <div>
          <Label>NAME</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Gap agent" />
        </div>
        <div>
          <Label>CODE</Label>
          <Input value={code} onChange={(e) => setCode(e.target.value)} required placeholder="AG-GAP-02" />
        </div>
        <div className="col-span-2">
          <Label>JOB</Label>
          <Input value={job} onChange={(e) => setJob(e.target.value)} required placeholder="What this agent does" />
        </div>
        <div>
          <Label>METRIC IT MUST MOVE</Label>
          <Input value={metric} onChange={(e) => setMetric(e.target.value)} placeholder="pairs_on_target" />
        </div>
        <div>
          <Label>AUTONOMY</Label>
          <Select value={autonomy} onChange={(e) => setAutonomy(e.target.value as AgentRow['autonomy'])}>
            <option value="L0">L0 · observe</option>
            <option value="L1">L1 · suggest</option>
            <option value="L2">L2 · act with approval</option>
            {isAdmin && <option value="L3">L3 · act alone within limits</option>}
          </Select>
        </div>
        {error !== null && (
          <div className="col-span-2">
            <ErrorBox error={error} />
          </div>
        )}
        <Button type="submit" disabled={busy} className="col-span-2">
          Create agent
        </Button>
      </form>
    </Modal>
  );
}
