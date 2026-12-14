import PageTitle from '@/core/PageTitle';
import { Fragment, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { Button, Input, Label, Modal } from '@/components/form';
import { useAuth } from '@/core/auth';
import { useQuery } from '@/lib/useQuery';
import { inr } from '@/lib/format';
import {
  changeCommission, fetchMatrix, fetchPids, fetchStreamsLite, pick, PERIOD_LABEL, PIPELINE_TYPES,
  type MatrixCell, type Period, type StreamLite,
} from '@/lib/reporting';

/** One column per partner even if the sheet spells it differently (AppBoomBox / Appboombox, AppMonetize / Appmonetise). */
const partnerKey = (n: string) => n.toLowerCase().replace(/monetize/g, 'monetise').replace(/[^a-z0-9]/g, '');

const short = (n: number) => (n >= 1e7 ? `${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));

export default function MasterView() {
  const streams = useQuery(fetchStreamsLite);
  const matrix = useQuery(fetchMatrix);
  const [period, setPeriod] = useState<Period>('today');
  const [open, setOpen] = useState<string | null>(null);
  const [cell, setCell] = useState<{ s: StreamLite; c: MatrixCell } | null>(null);
  const [onlyLive, setOnlyLive] = useState(false);

  const cells = matrix.data ?? [];
  const rowSum = (sid: string, f: 'gross' | 'passed' | 'orders') => cells.filter((c) => c.stream_id === sid).reduce((a, c) => a + pick(c, period, f), 0);
  const rows = (streams.data ?? []).filter((s) => !onlyLive || s.live)
    .sort((a, b) => Number(b.live) - Number(a.live) || rowSum(b.id, 'gross') - rowSum(a.id, 'gross') || a.client_name.localeCompare(b.client_name));
  const partners = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of cells) if (!m.has(partnerKey(c.partner_name))) m.set(partnerKey(c.partner_name), c.partner_name);
    return [...m.values()].sort((a, b) => a.localeCompare(b));
  }, [cells]);
  const cellOf = (sid: string, p: string) => cells.find((c) => c.stream_id === sid && partnerKey(c.partner_name) === partnerKey(p));
  const colSum = (p: string) => cells.filter((c) => partnerKey(c.partner_name) === partnerKey(p) && rows.some((s) => s.id === c.stream_id)).reduce((a, c) => a + pick(c, period, 'passed'), 0);
  const total = (f: 'gross' | 'passed') => rows.reduce((a, s) => a + rowSum(s.id, f), 0);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle to="/reporting/master" />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-xl bg-soft p-1">
          {(['today', 'week', 'month'] as Period[]).map((p) => (
            <button key={p} onClick={() => setPeriod(p)}
              className={clsx('rounded-lg px-3 py-1.5 text-[13.5px] font-semibold', period === p ? 'bg-surface text-navy shadow-sm' : 'text-ink2')}>
              {PERIOD_LABEL[p]}
            </button>
          ))}
        </div>
        <label className="ml-2 flex items-center gap-2 text-[13.5px] text-ink2">
          <input type="checkbox" checked={onlyLive} onChange={(e) => setOnlyLive(e.target.checked)} /> Only pipelines that are on
        </label>
        <div className="ml-auto text-[13.5px] text-ink2">
          {PERIOD_LABEL[period]}: revenue <b className="text-navy">{inr(total('gross'))}</b> · to partners <b className="text-navy">{inr(total('passed'))}</b> · we keep <b className="text-ok">{inr(total('gross') - total('passed'))}</b>
        </div>
      </div>

      {(matrix.error ?? streams.error) != null && <ErrorBox error={matrix.error ?? streams.error} />}

      <Card title="Demand × supply" right="cell = commission going to that partner · click a cell to see PIDs or change the %">
        {matrix.loading || streams.loading ? <Empty>Loading…</Empty> : rows.length === 0 ? <Empty>No accounts yet. Add one in “Add accounts”.</Empty> : (
          <div className="overflow-x-auto">
            <table className="border-collapse text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-line text-[12px] font-semibold text-muted">
                  <th className="sticky left-0 z-10 min-w-[230px] bg-surface pb-2 pr-3">Demand (client)</th>
                  <th className="whitespace-nowrap pb-2 pr-3 text-right">Revenue</th>
                  <th className="whitespace-nowrap pb-2 pr-3 text-right">We keep</th>
                  {partners.map((p) => <th key={p} className="min-w-[96px] whitespace-nowrap px-2 pb-2 text-right">{p}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const gross = rowSum(s.id, 'gross'), passed = rowSum(s.id, 'passed');
                  return (
                    <Fragment key={s.id}>
                      <tr className="border-b border-line">
                        <td className="sticky left-0 z-10 bg-surface py-2 pr-3">
                          <button onClick={() => setOpen(open === s.id ? null : s.id)} className="flex items-center gap-1.5 text-left">
                            {open === s.id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            <span>
                              <span className="font-semibold text-navy">{s.client_name}</span>
                              <span className="text-muted"> · {s.sub_account}</span>
                              <span className="block text-[11.5px] text-muted">{PIPELINE_TYPES[s.pipeline_type]?.short} · {s.live ? 'on' : 'off'}</span>
                            </span>
                          </button>
                        </td>
                        <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{inr(gross)}</td>
                        <td className="whitespace-nowrap py-2 pr-3 text-right font-semibold tabular-nums text-ok">{inr(gross - passed)}</td>
                        {partners.map((p) => {
                          const c = cellOf(s.id, p);
                          if (!c) return <td key={p} className="px-2 py-2 text-right text-fieldline">·</td>;
                          const v = pick(c, period, 'passed'), o = pick(c, period, 'orders');
                          return (
                            <td key={p} className="px-1 py-1 text-right">
                              <button onClick={() => setCell({ s, c })}
                                className={clsx('w-full rounded-md px-1.5 py-1 text-right tabular-nums hover:ring-1 hover:ring-accent',
                                  v > 0 ? 'bg-ok/10 text-navy' : 'bg-soft text-muted', !c.active && 'line-through opacity-60')}>
                                <span className="block font-semibold">{v > 0 ? `₹${short(v)}` : '—'}</span>
                                <span className={clsx('block text-[11px]', (c.pass_pct ?? s.default_pass_pct) == null ? 'text-warn' : 'text-muted')}>
                                  {(c.pass_pct ?? s.default_pass_pct) == null ? '% not set' : `${c.pass_pct ?? s.default_pass_pct}%`}{o > 0 ? ` · ${short(o)} ord` : ''}
                                </span>
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                      {open === s.id && <PidRows stream={s} partners={partners} period={period} />}
                    </Fragment>
                  );
                })}
                <tr className="text-[12.5px] font-semibold text-ink2">
                  <td className="sticky left-0 z-10 bg-surface py-2 pr-3">Total to each partner</td>
                  <td /><td />
                  {partners.map((p) => <td key={p} className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{colSum(p) > 0 ? `₹${short(colSum(p))}` : '—'}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <CellModal sel={cell} period={period} onClose={() => setCell(null)} onChanged={() => { setCell(null); matrix.refetch(); }} />
    </div>
  );
}

function PidRows({ stream, partners, period }: { stream: StreamLite; partners: string[]; period: Period }) {
  const pids = useQuery(() => fetchPids(stream.id), [stream.id]);
  const matrix = useQuery(fetchMatrix);
  const destName = (id: string | null) => (matrix.data ?? []).find((c) => c.destination_id === id)?.partner_name ?? null;
  const list = (pids.data ?? []).filter((r) => pick(r, period, 'gross') > 0 || pick(r, period, 'orders') > 0)
    .sort((a, b) => pick(b, period, 'gross') - pick(a, period, 'gross'));
  if (pids.loading) return <tr><td colSpan={partners.length + 3} className="py-2 pl-8 text-[12.5px] text-muted">Loading PIDs…</td></tr>;
  if (list.length === 0) return <tr><td colSpan={partners.length + 3} className="py-2 pl-8 text-[12.5px] text-muted">No data for {PERIOD_LABEL[period].toLowerCase()}.</td></tr>;
  return (
    <>
      {list.map((r) => {
        const owner = destName(r.destination_id);
        return (
          <tr key={`${r.identifier}-${r.destination_id}`} className="border-b border-line/60 bg-canvas/60 text-[12.5px]">
            <td className="sticky left-0 z-10 bg-canvas py-1.5 pl-8 pr-3">
              <span className="font-medium text-navy">{r.identifier || '(no ID)'}</span>
              {!owner && <span className="ml-1.5 text-bad">no partner</span>}
            </td>
            <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums">{inr(pick(r, period, 'gross'))}</td>
            <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums text-ok">{inr(pick(r, period, 'gross') - pick(r, period, 'passed'))}</td>
            {partners.map((p) => (
              <td key={p} className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                {owner && partnerKey(owner) === partnerKey(p) ? `₹${short(pick(r, period, 'passed'))}` : ''}
              </td>
            ))}
          </tr>
        );
      })}
    </>
  );
}

function CellModal({ sel, period, onClose, onChanged }: { sel: { s: StreamLite; c: MatrixCell } | null; period: Period; onClose: () => void; onChanged: () => void }) {
  const { profile } = useAuth();
  const isLeadOrAdmin = !!profile; // you only see accounts you have access to (admin: all), so you can update them
  const pids = useQuery(() => (sel ? fetchPids(sel.s.id) : Promise.resolve([])), [sel?.s.id]);
  const [pct, setPct] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<unknown>(null);
  if (!sel) return null;
  const { s, c } = sel;
  const current = c.pass_pct ?? s.default_pass_pct;
  const mine = (pids.data ?? []).filter((r) => r.destination_id === c.destination_id);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try { await changeCommission(c.destination_id, Number(pct), reason); setPct(''); setReason(''); onChanged(); } catch (x) { setErr(x); }
  }
  return (
    <Modal open title={`${s.client_name} · ${s.sub_account} → ${c.partner_name}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-3 gap-2 text-center">
          {(['today', 'week', 'month'] as Period[]).map((p) => (
            <div key={p} className={clsx('rounded-xl p-2', p === period ? 'bg-accent/10' : 'bg-soft')}>
              <div className="text-[11.5px] font-semibold text-muted">{PERIOD_LABEL[p]}</div>
              <div className="text-[15px] font-semibold tabular-nums text-navy">{inr(pick(c, p, 'passed'))}</div>
              <div className="text-[11.5px] text-muted">{pick(c, p, 'orders')} orders · we keep {inr(pick(c, p, 'gross') - pick(c, p, 'passed'))}</div>
            </div>
          ))}
        </div>

        <div>
          <div className="mb-1 text-[13px] font-semibold text-navy">PIDs / tracking IDs · {PERIOD_LABEL[period].toLowerCase()}</div>
          {mine.length === 0 ? <p className="text-[13px] text-muted">No rows yet.</p> : (
            <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-xl border border-line">
              {mine.map((r) => (
                <li key={r.identifier} className="flex items-center justify-between px-3 py-1.5 text-[13px]">
                  <span className="font-medium text-navy">{r.identifier}</span>
                  <span className="tabular-nums text-ink2">{pick(r, period, 'orders')} ord · {inr(pick(r, period, 'passed'))}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {isLeadOrAdmin ? (
          <form onSubmit={submit} className="flex flex-col gap-2 rounded-xl border border-line p-3">
            <div className="text-[13.5px] text-ink2">Partner gets <b className="text-navy">{current ?? 'not set'}{current != null && '%'}</b>{current != null && <>, we keep <b className="text-navy">{100 - Number(current)}%</b></>}</div>
            <div className="grid grid-cols-[110px_1fr] gap-2">
              <div><Label>NEW %</Label><Input type="number" min={0} max={100} step="0.01" value={pct} onChange={(e) => setPct(e.target.value)} required /></div>
              <div><Label>WHY</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Rate agreed on call" required /></div>
            </div>
            {err !== null && <ErrorBox error={err} />}
            <div className="flex justify-between">
              <Link to={`/reporting/${s.id}`} className="text-[13px] font-semibold text-accent">Open account →</Link>
              <Button type="submit" className="!py-1.5">Change commission</Button>
            </div>
          </form>
        ) : (
          <Link to={`/reporting/${s.id}`} className="text-[13px] font-semibold text-accent">Open account →</Link>
        )}
      </div>
    </Modal>
  );
}
