import PageTitle from '@/core/PageTitle';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { AlertTriangle, Plus } from 'lucide-react';
import { Card, Empty, ErrorBox, Stat } from '@/components/ui';
import { Badge, Button, Input, Label, Modal } from '@/components/form';
import { useAuth } from '@/core/auth';
import { useQuery } from '@/lib/useQuery';
import { inr } from '@/lib/format';
import { createStream, fetchKpis, PIPELINE_TYPES, updateStream, type StreamKpi } from '@/lib/reporting';

const TYPE_TONE: Record<number, 'agent' | 'accent' | 'warn' | 'muted'> = { 1: 'agent', 2: 'accent', 3: 'warn', 4: 'muted' };

export default function Snapshot() {
  const { profile, isAdmin } = useAuth();
  const isLeadOrAdmin = !!profile;
  const kpis = useQuery(fetchKpis);
  const [type, setType] = useState<number | 0>(0);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  const all = kpis.data ?? [];
  const shown = useMemo(() => all.filter((k) => !type || k.pipeline_type === type), [all, type]);
  const live = all.filter((k) => k.live);
  const sum = (f: keyof StreamKpi) => live.reduce((a, k) => a + Number(k[f] ?? 0), 0);
  const issues = all.reduce((a, k) => a + Number(k.open_issues), 0);

  async function toggle(k: StreamKpi) {
    setErr(null);
    try { await updateStream(k.stream_id, { live: !k.live }); kpis.refetch(); } catch (e) { setErr(e); }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle to="/reporting" />
        {isAdmin && <Button onClick={() => setCreating(true)}><Plus size={16} /> New pipeline</Button>}
      </div>

      <div className="flex flex-wrap gap-3">
        <Stat label="Revenue this month (MRR)" value={inr(sum('mrr'))} sub={`week ${inr(sum('wrr'))} · earned per day ${inr(sum('drr'))}`} />
        <Stat label="We keep this month (MRC)" value={inr(sum('mrc'))} sub={`week ${inr(sum('wrc'))} · per day ${inr(sum('drc'))}`} tone="ok" />
        <Stat label="Passed to partners" value={inr(sum('passed_mtd'))} sub="this month" />
        <Stat label="Pipelines on" value={`${live.length} of ${all.length}`} sub={`${all.reduce((a, k) => a + Number(k.partners), 0)} partner links`} />
        <Stat label="Problems to check" value={String(issues)} sub="unknown IDs, bad rows" tone={issues ? 'bad' : 'ok'} />
      </div>

      {err !== null && <ErrorBox error={err} />}
      {kpis.error !== null && <ErrorBox error={kpis.error} />}

      <Card title="Pipelines, month to date" right="R = revenue from the brand · C = what we keep">
        <div className="mb-3 flex flex-wrap gap-1 rounded-xl bg-soft p-1">
          {[0, 1, 2, 3, 4].map((t) => (
            <button key={t} onClick={() => setType(t)}
              className={clsx('rounded-lg px-3 py-1.5 text-[13.5px] font-semibold', type === t ? 'bg-surface text-navy shadow-sm' : 'text-ink2')}>
              {t === 0 ? 'All' : `${PIPELINE_TYPES[t].short} · ${PIPELINE_TYPES[t].name}`}
            </button>
          ))}
        </div>

        {kpis.loading ? <Empty>Loading…</Empty> : shown.length === 0 ? <Empty>No pipelines of this type yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line text-[12.5px] font-semibold text-muted">
                  <th className="pb-2 pr-3">Client</th><th className="pb-2 pr-3">Type</th><th className="pb-2 pr-3">On / off</th>
                  <th className="pb-2 pr-3">Partners</th><th className="pb-2 pr-3">MRR</th><th className="pb-2 pr-3">MRC</th>
                  <th className="pb-2 pr-3">Earned per day (DRR)</th><th className="pb-2 pr-3">Last data</th><th className="pb-2">Problems</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((k) => (
                  <tr key={k.stream_id} className="border-b border-line text-[14px] last:border-0">
                    <td className="py-2.5 pr-3">
                      <Link to={`/reporting/${k.stream_id}`} className="font-semibold text-navy hover:text-accent">{k.client_name}</Link>
                      <div className="text-[12.5px] text-muted">{k.sub_account}</div>
                    </td>
                    <td className="py-2.5 pr-3"><Badge tone={TYPE_TONE[k.pipeline_type]}>{PIPELINE_TYPES[k.pipeline_type]?.name}</Badge></td>
                    <td className="py-2.5 pr-3"><Switch on={k.live} disabled={!isLeadOrAdmin} onChange={() => toggle(k)} /></td>
                    <td className="whitespace-nowrap py-2.5 pr-3 tabular-nums">{k.partners}</td>
                    <td className="whitespace-nowrap py-2.5 pr-3 tabular-nums">{inr(k.mrr)}</td>
                    <td className="whitespace-nowrap py-2.5 pr-3 tabular-nums font-semibold text-ok">{inr(k.mrc)}</td>
                    <td className="whitespace-nowrap py-2.5 pr-3 tabular-nums">{inr(k.drr)}</td>
                    <td className="py-2.5 pr-3 text-[13px] text-ink2">{k.last_data_date ?? 'no data yet'}</td>
                    <td className="py-2.5">
                      {Number(k.open_issues) > 0
                        ? <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-bad"><AlertTriangle size={14} />{k.open_issues}</span>
                        : <span className="text-[13px] text-muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.filter((k) => Number(k.mrr) > 0 || k.live).map((k) => (
          <Link key={k.stream_id} to={`/reporting/${k.stream_id}`} className="rounded-2xl border border-line bg-surface p-4 transition hover:border-accent/40">
            <div className="mb-2 flex items-center gap-2">
              <span className="text-[15px] font-semibold text-navy">{k.client_name} · {k.sub_account}</span>
              <span className={clsx('ml-auto h-2.5 w-2.5 rounded-full', k.live ? 'bg-ok' : 'bg-muted/40')} title={k.live ? 'On' : 'Off'} />
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[['WRR', k.wrr], ['MRR', k.mrr], ['DRR', k.drr], ['WRC', k.wrc], ['MRC', k.mrc], ['DRC', k.drc]].map(([l, v]) => (
                <div key={l as string} className="rounded-lg bg-soft px-2 py-1.5">
                  <div className="text-[11.5px] font-semibold text-muted">{l}</div>
                  <div className="text-[13.5px] font-semibold tabular-nums text-navy">{inr(v as number)}</div>
                </div>
              ))}
            </div>
          </Link>
        ))}
      </div>

      <NewStreamModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

export function Switch({ on, onChange, disabled }: { on: boolean; onChange: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={onChange}
      className={clsx('relative inline-flex h-6 w-11 items-center rounded-full transition disabled:opacity-50', on ? 'bg-ok' : 'bg-fieldline')}>
      <span className={clsx('inline-block h-5 w-5 rounded-full bg-white shadow transition', on ? 'translate-x-5' : 'translate-x-0.5')} />
      <span className="sr-only">{on ? 'On' : 'Off'}</span>
    </button>
  );
}

function NewStreamModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [f, setF] = useState({ client: '', sub: '', type: 1, label: '', url: '', how: '', pct: '' });
  const [err, setErr] = useState<unknown>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const r = await createStream({
        client_name: f.client.trim(), sub_account: f.sub.trim(), pipeline_type: f.type as 1 | 2 | 3 | 4,
        source_label: f.label.trim(), source_url: f.url.trim(), how_it_runs: f.how.trim(),
        default_pass_pct: f.pct === '' ? null : Number(f.pct),
      });
      onClose();
      nav(`/reporting/${r.id}`);
    } catch (x) { setErr(x); }
  }
  return (
    <Modal open={open} title="New pipeline" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <div><Label>CLIENT (WHO PAYS US)</Label><Input value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })} placeholder="Hypd" required /></div>
          <div><Label>SUB-ACCOUNT (OPTIONAL)</Label><Input value={f.sub} onChange={(e) => setF({ ...f, sub: e.target.value })} placeholder="Meesho" /></div>
        </div>
        <div>
          <Label>HOW DOES THE DATA COME?</Label>
          <div className="grid gap-2 sm:grid-cols-2">
            {[1, 2, 3, 4].map((t) => (
              <button type="button" key={t} onClick={() => setF({ ...f, type: t })}
                className={clsx('rounded-xl border p-3 text-left', f.type === t ? 'border-accent bg-accent/5' : 'border-line')}>
                <div className="text-[14px] font-semibold text-navy">{PIPELINE_TYPES[t].short} · {PIPELINE_TYPES[t].name}</div>
                <div className="text-[12.5px] text-ink2">{PIPELINE_TYPES[t].example}</div>
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>SOURCE NAME</Label><Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="HYPD <> Parivestra | FY26-27" /></div>
          <div><Label>SOURCE LINK (OPTIONAL)</Label><Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://…" /></div>
        </div>
        <div><Label>DEFAULT % PASSED TO PARTNERS (OPTIONAL)</Label><Input type="number" min={0} max={100} step="0.01" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} placeholder="e.g. 70" /></div>
        <p className="text-[12.5px] text-muted">Next you add partners (destinations) and their tracking IDs. The pipeline starts switched off.</p>
        {err !== null && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit">Create pipeline</Button>
        </div>
      </form>
    </Modal>
  );
}
