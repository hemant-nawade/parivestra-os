import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { AlertTriangle, ArrowLeft, Brain, Copy, Plus, Radar, RefreshCw, Upload } from 'lucide-react';
import { Card, Empty, ErrorBox, Stat } from '@/components/ui';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/form';
import { useAuth } from '@/core/auth';
import { useQuery } from '@/lib/useQuery';
import { inr } from '@/lib/format';
import {
  addDestination, changeCommission, fetchChanges, fetchDestinations, fetchIssues, fetchKpis, fetchPartnerMtd, fetchRuns,
  fetchStream, guessColumns, ingest, overlappingIds, parseCsv, PIPELINE_TYPES, pushToBrain, remap, resolveIssue,
  streamToken, toIngestRows, updateDestination, updateStream,
  type ColumnMap, type Destination, type IngestResult,
} from '@/lib/reporting';
import { Switch } from './Snapshot';

const ISSUE_WORD: Record<string, string> = {
  unmapped_id: 'Unknown ID', ambiguous_id: 'ID under 2 partners', bad_date: 'Unreadable row',
  negative_value: 'Negative value', no_pass_pct: 'No % set',
};

export default function StreamDetail() {
  const { id = '' } = useParams();
  const { profile } = useAuth();
  const isLeadOrAdmin = !!profile; // you only see accounts you have access to (admin: all), so you can update them
  const stream = useQuery(() => fetchStream(id), [id]);
  const kpis = useQuery(fetchKpis);
  const dests = useQuery(() => fetchDestinations(id), [id]);
  const mtd = useQuery(() => fetchPartnerMtd(id), [id]);
  const runs = useQuery(() => fetchRuns(id), [id]);
  const issues = useQuery(() => fetchIssues(id), [id]);
  const destIds = (dests.data ?? []).map((d) => d.id).join(',');
  const changes = useQuery(() => fetchChanges(destIds ? destIds.split(',') : []), [destIds]);

  const [err, setErr] = useState<unknown>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Destination | null>(null);
  const [commission, setCommission] = useState<Destination | null>(null);
  const [loading, setLoading] = useState(false);
  const [connect, setConnect] = useState(false);

  const s = stream.data;
  const k = (kpis.data ?? []).find((x) => x.stream_id === id);
  const overlaps = useMemo(() => overlappingIds(dests.data ?? []), [dests.data]);
  const issueGroups = useMemo(() => {
    const m = new Map<string, { key: string; kind: string; identifier: string; detail: string; ids: string[] }>();
    for (const q of issues.data ?? []) {
      const key = `${q.kind}|${q.identifier}`;
      const g = m.get(key) ?? { key, kind: q.kind, identifier: q.identifier, detail: q.detail, ids: [] };
      g.ids.push(q.id); m.set(key, g);
    }
    return [...m.values()];
  }, [issues.data]);
  const mtdOf = (destId: string) => (mtd.data ?? []).find((m) => m.destination_id === destId);
  const destName = (destId: string) => (dests.data ?? []).find((d) => d.id === destId)?.partner_name ?? '—';
  const refreshAll = () => { stream.refetch(); kpis.refetch(); dests.refetch(); mtd.refetch(); runs.refetch(); issues.refetch(); changes.refetch(); };

  async function act(fn: () => Promise<unknown>, ok?: string) {
    setErr(null); setMsg(null);
    try { await fn(); if (ok) setMsg(ok); refreshAll(); } catch (e) { setErr(e); }
  }

  if (stream.error) return <ErrorBox error={stream.error} />;
  if (!s) return <Empty>Loading…</Empty>;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/reporting" className="inline-flex items-center gap-1 text-[13.5px] font-semibold text-accent"><ArrowLeft size={15} /> All pipelines</Link>

      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-[22px] font-bold tracking-tight text-navy">
            {s.client_name}{s.sub_account && <span className="text-ink2">· {s.sub_account}</span>}
            <Badge>{PIPELINE_TYPES[s.pipeline_type].short} · {PIPELINE_TYPES[s.pipeline_type].name}</Badge>
          </h1>
          <p className="mt-0.5 text-[14px] text-ink2">
            Source: {s.source_url ? <a href={s.source_url} target="_blank" rel="noreferrer" className="font-semibold text-accent">{s.source_label || s.source_url}</a> : (s.source_label || 'not set')}
            {s.how_it_runs && <> · {s.how_it_runs}</>}
          </p>
        </div>
        <label className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-[14px] font-semibold text-navy">
          {s.live ? 'Pipeline on' : 'Pipeline off'}
          <Switch on={s.live} disabled={!isLeadOrAdmin} onChange={() => act(() => updateStream(s.id, { live: !s.live }))} />
        </label>
      </div>

      <div className="flex flex-wrap gap-3">
        <Stat label="Revenue (MRR)" value={inr(k?.mrr)} sub={`week ${inr(k?.wrr)} · per day ${inr(k?.drr)}`} />
        <Stat label="We keep (MRC)" value={inr(k?.mrc)} sub={`week ${inr(k?.wrc)} · per day ${inr(k?.drc)}`} tone="ok" />
        <Stat label="Passed to partners" value={inr(k?.passed_mtd)} sub="this month" />
        <Stat label="Orders · sales" value={String(Number(k?.orders_mtd ?? 0))} sub={`${inr(k?.sales_mtd)} order value`} />
      </div>

      {err !== null && <ErrorBox error={err} />}
      {msg && <div className="rounded-xl border border-ok/30 bg-ok/10 px-4 py-2.5 text-[14px] font-medium text-ok">{msg}</div>}

      {overlaps.size > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-bad/30 bg-bad/10 px-4 py-3 text-[14px] text-bad">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <div>
            <b>These IDs are listed under more than one partner:</b>{' '}
            {[...overlaps].map(([idv, names]) => `${idv} (${names.join(', ')})`).join(' · ')}.
            Their rows will not be given to anyone until each ID has one partner.
          </div>
        </div>
      )}

      <Card title="Partners (destinations)" right={isLeadOrAdmin ? <Button className="!py-1.5" onClick={() => setAdding(true)}><Plus size={15} /> Add partner</Button> : undefined}>
        {(dests.data ?? []).length === 0 ? <Empty>No partners yet. Press “Add partner”.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line text-[12.5px] font-semibold text-muted">
                  <th className="pb-2 pr-3">Partner</th><th className="pb-2 pr-3">Tracking IDs</th>
                  <th className="pb-2 pr-3">Partner gets</th><th className="pb-2 pr-3">We keep</th>
                  <th className="pb-2 pr-3">Revenue (month)</th><th className="pb-2 pr-3">Passed</th><th className="pb-2 pr-3">Ours</th>
                  <th className="pb-2 pr-3">On</th><th className="pb-2" />
                </tr>
              </thead>
              <tbody>
                {(dests.data ?? []).map((d) => {
                  const m = mtdOf(d.id);
                  const pct = d.pass_pct ?? s.default_pass_pct;
                  return (
                    <tr key={d.id} className={clsx('border-b border-line text-[14px] last:border-0', !d.active && 'opacity-60')}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-navy">{d.partner_name}</div>
                        {d.destination_url
                          ? <a href={d.destination_url} target="_blank" rel="noreferrer" className="text-[12.5px] text-accent">{d.destination_label || 'partner sheet'}</a>
                          : <div className="text-[12.5px] text-muted">{d.destination_label}</div>}
                      </td>
                      <td className="max-w-[260px] py-2.5 pr-3">
                        <div className="flex flex-wrap gap-1">
                          {d.identifiers.length === 0 && <span className="text-[12.5px] text-muted">none yet</span>}
                          {d.identifiers.slice(0, 8).map((x) => (
                            <span key={x} className={clsx('rounded px-1.5 py-0.5 text-[12px]', overlaps.has(x) ? 'bg-bad/15 text-bad' : 'bg-soft text-ink2')}>{x}</span>
                          ))}
                          {d.identifiers.length > 8 && <span className="text-[12px] text-muted">+{d.identifiers.length - 8} more</span>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-semibold tabular-nums">
                        {pct == null ? <span className="text-warn">not set</span> : `${pct}%`}
                        {d.pass_pct == null && s.default_pass_pct != null && <div className="text-[11.5px] font-normal text-muted">default</div>}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 tabular-nums">{pct == null ? '—' : `${(100 - Number(pct)).toFixed(2).replace(/\.00$/, '')}%`}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 tabular-nums">{inr(m?.gross)}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 tabular-nums">{inr(m?.passed)}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 tabular-nums font-semibold text-ok">{inr(m?.ours)}</td>
                      <td className="py-2.5 pr-3"><Switch on={d.active} disabled={!isLeadOrAdmin} onChange={() => act(() => updateDestination(d.id, { active: !d.active }))} /></td>
                      <td className="whitespace-nowrap py-2.5 text-right">
                        {isLeadOrAdmin && (
                          <div className="flex justify-end gap-1.5">
                            <Button variant="ghost" className="!px-2.5 !py-1.5 !text-[13px]" onClick={() => setCommission(d)}>Change commission</Button>
                            <Button variant="ghost" className="!px-2.5 !py-1.5 !text-[13px]" onClick={() => setEditing(d)}>Edit IDs</Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Load data" right="CSV from the source sheet">
          <p className="mb-3 text-[13.5px] text-ink2">
            Open the source sheet → File → Download → <b>Comma-separated values (.csv)</b>, then load it here.
            Rows already loaded are skipped automatically.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!isLeadOrAdmin || !s.live} onClick={() => setLoading(true)}><Upload size={16} /> Load a CSV</Button>
            <Button variant="ghost" disabled={!isLeadOrAdmin} onClick={() => setConnect(true)}>Connect Apps Script</Button>
            <Button variant="ghost" disabled={!isLeadOrAdmin} onClick={() => act(async () => { const n = await remap(s.id); setMsg(`${n} row(s) matched to a partner.`); })}><RefreshCw size={15} /> Re-check unknown IDs</Button>
          </div>
          {!s.live && <p className="mt-2 text-[13px] text-warn">Switch the pipeline on to load data.</p>}

          <div className="mt-4 text-[13px] font-semibold text-muted">Last runs</div>
          {(runs.data ?? []).length === 0 ? <Empty>No data loaded yet.</Empty> : (
            <ul className="mt-1 divide-y divide-line">
              {(runs.data ?? []).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 py-2 text-[13.5px]">
                  <span className="text-ink2">{new Date(r.started_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  <Badge tone={r.status === 'done' ? 'ok' : r.status === 'failed' ? 'bad' : 'warn'}>{r.source.replace('_', ' ')}</Badge>
                  <span className="text-navy">{r.rows_new} new</span>
                  <span className="text-muted">{r.rows_duplicate} already there · {r.rows_unmapped} unknown ID · {r.rows_bad} unreadable</span>
                  {r.file_name && <span className="ml-auto truncate text-[12px] text-muted">{r.file_name}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Problems to check" right={`${(issues.data ?? []).length} rows · ${issueGroups.length} to fix`}>
          {issueGroups.length === 0 ? <Empty>No problems. All rows went to a partner.</Empty> : (
            <ul className="max-h-[360px] divide-y divide-line overflow-y-auto">
              {issueGroups.map((g) => (
                <li key={g.key} className="flex items-center gap-2 py-2 text-[13.5px]">
                  <Badge tone={g.kind === 'negative_value' || g.kind === 'no_pass_pct' ? 'warn' : 'bad'}>{ISSUE_WORD[g.kind] ?? g.kind}</Badge>
                  <span className="font-semibold text-navy">{g.identifier || '—'}</span>
                  {g.ids.length > 1 && <span className="text-[12.5px] font-semibold text-muted">×{g.ids.length}</span>}
                  <span className="min-w-0 flex-1 truncate text-ink2">{g.detail}</span>
                  {isLeadOrAdmin && <button className="text-[12.5px] font-semibold text-accent" onClick={() => act(() => Promise.all(g.ids.map(resolveIssue)))}>Mark done</button>}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[12.5px] text-muted">Unknown ID? Add it to the right partner with “Edit IDs”, then press “Re-check unknown IDs”.</p>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Commission changes" right="who changed what, and why">
          {(changes.data ?? []).length === 0 ? <Empty>No changes yet.</Empty> : (
            <ul className="divide-y divide-line">
              {(changes.data ?? []).map((c) => (
                <li key={c.id} className="py-2 text-[13.5px]">
                  <span className="font-semibold text-navy">{destName(c.destination_id)}</span>{' '}
                  <span className="text-ink2">{c.old_pass_pct ?? '—'}% → <b>{c.new_pass_pct ?? '—'}%</b></span>
                  <span className="text-muted"> · {new Date(c.changed_at).toLocaleDateString('en-IN')} · {c.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Next steps">
          <div className="flex flex-col gap-2">
            <Button variant="ghost" disabled={!isLeadOrAdmin} onClick={() => act(async () => { const n = await pushToBrain(s.id); setMsg(`${n} facts sent to the Brain (Company profiles → ${s.client_name}).`); })}>
              <Brain size={16} /> Send this month’s numbers to the Brain
            </Button>
            <Link to={`/scouting?q=${encodeURIComponent(s.sub_account || s.client_name)}`}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line px-3.5 py-2.5 text-[14px] font-semibold text-navy hover:bg-canvas">
              <Radar size={16} /> Find more partners for {s.sub_account || s.client_name}
            </Link>
          </div>
          <p className="mt-3 text-[12.5px] text-muted">The Brain gets the month’s revenue, our commission and orders as “seen” facts. Insights from a model come once AI is switched on.</p>
        </Card>
      </div>

      <AddPartnerModal open={adding} streamId={s.id} onClose={() => setAdding(false)} onDone={() => { setAdding(false); refreshAll(); }} />
      <EditIdsModal dest={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); refreshAll(); }} />
      <CommissionModal dest={commission} fallback={s.default_pass_pct} onClose={() => setCommission(null)} onDone={() => { setCommission(null); refreshAll(); }} />
      <LoadCsvModal open={loading} streamId={s.id} savedMap={s.column_map} onClose={() => setLoading(false)} onDone={(r) => { setLoading(false); setMsg(`Loaded: ${r.rows_new} new rows, ${r.rows_duplicate} already there, ${r.rows_unmapped} with unknown ID, ${r.rows_bad} unreadable.`); refreshAll(); }} />
      <ConnectModal open={connect} streamId={s.id} map={s.column_map} onClose={() => setConnect(false)} />
    </div>
  );
}

const splitIds = (t: string) => t.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);

function AddPartnerModal({ open, streamId, onClose, onDone }: { open: boolean; streamId: string; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: '', ids: '', pct: '', label: '', url: '' });
  const [err, setErr] = useState<unknown>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await addDestination({
        stream_id: streamId, partner_name: f.name.trim(), identifiers: splitIds(f.ids),
        pass_pct: f.pct === '' ? null : Number(f.pct), destination_label: f.label.trim(), destination_url: f.url.trim(),
      });
      setF({ name: '', ids: '', pct: '', label: '', url: '' });
      onDone();
    } catch (x) { setErr(x); }
  }
  return (
    <Modal open={open} title="Add a partner to this pipeline" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div><Label>PARTNER NAME</Label><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Affalliances" required /></div>
        <div>
          <Label>TRACKING IDS / PIDS (COMMA OR ONE PER LINE)</Label>
          <textarea rows={3} value={f.ids} onChange={(e) => setF({ ...f, ids: e.target.value })} placeholder="reet_home, ayush80"
            className="w-full rounded-lg border border-fieldline bg-surface px-3 py-2.5 text-[14.5px] outline-none focus:border-accent" />
        </div>
        <div><Label>% OF COMMISSION THE PARTNER GETS</Label><Input type="number" min={0} max={100} step="0.01" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} placeholder="e.g. 70 (we keep 30)" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>PARTNER SHEET NAME</Label><Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Parivestra x … Reports" /></div>
          <div><Label>PARTNER SHEET LINK</Label><Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://docs.google.com/…" /></div>
        </div>
        {err !== null && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit">Add partner</Button>
        </div>
      </form>
    </Modal>
  );
}

function EditIdsModal({ dest, onClose, onDone }: { dest: Destination | null; onClose: () => void; onDone: () => void }) {
  const [ids, setIds] = useState('');
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (dest && openFor !== dest.id) {
    setOpenFor(dest.id); setIds(dest.identifiers.join(', ')); setLabel(dest.destination_label); setUrl(dest.destination_url); setErr(null);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!dest) return;
    try { await updateDestination(dest.id, { identifiers: splitIds(ids), destination_label: label.trim(), destination_url: url.trim() }); setOpenFor(null); onDone(); } catch (x) { setErr(x); }
  }
  return (
    <Modal open={!!dest} title={`Edit ${dest?.partner_name ?? ''}`} onClose={() => { setOpenFor(null); onClose(); }}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div>
          <Label>TRACKING IDS / PIDS</Label>
          <textarea rows={4} value={ids} onChange={(e) => setIds(e.target.value)}
            className="w-full rounded-lg border border-fieldline bg-surface px-3 py-2.5 text-[14.5px] outline-none focus:border-accent" />
          <p className="mt-1 text-[12.5px] text-muted">Spaces and capital letters are ignored (“Ayush 24” = “ayush24”).</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>PARTNER SHEET NAME</Label><Input value={label} onChange={(e) => setLabel(e.target.value)} /></div>
          <div><Label>PARTNER SHEET LINK</Label><Input value={url} onChange={(e) => setUrl(e.target.value)} /></div>
        </div>
        {err !== null && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => { setOpenFor(null); onClose(); }}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function CommissionModal({ dest, fallback, onClose, onDone }: { dest: Destination | null; fallback: number | null; onClose: () => void; onDone: () => void }) {
  const [pct, setPct] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const current = dest?.pass_pct ?? fallback;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!dest) return;
    setErr(null);
    try { await changeCommission(dest.id, pct === '' ? null : Number(pct), reason); setPct(''); setReason(''); onDone(); } catch (x) { setErr(x); }
  }
  const n = pct === '' ? null : Number(pct);
  return (
    <Modal open={!!dest} title={`Change commission · ${dest?.partner_name ?? ''}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="rounded-xl bg-soft p-3 text-[14px] text-ink2">
          Current: partner gets <b className="text-navy">{current == null ? 'not set' : `${current}%`}</b>
          {current != null && <>, we keep <b className="text-navy">{100 - Number(current)}%</b></>}
        </div>
        <div><Label>NEW % THE PARTNER GETS</Label><Input type="number" min={0} max={100} step="0.01" value={pct} onChange={(e) => setPct(e.target.value)} placeholder="e.g. 70" required /></div>
        {n != null && !Number.isNaN(n) && <p className="text-[13.5px] text-ink2">On ₹1,00,000 of commission: partner gets ₹{(1000 * n).toLocaleString('en-IN')}, we keep ₹{(1000 * (100 - n)).toLocaleString('en-IN')}.</p>}
        <div><Label>WHY IS IT CHANGING?</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="New rate agreed on call, 11 Dec" required /></div>
        <p className="text-[12.5px] text-muted">New rows use the new %. Rows already loaded keep the % they came in with. Every change is logged.</p>
        {err !== null && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit">Save new commission</Button>
        </div>
      </form>
    </Modal>
  );
}

const FIELDS: [keyof ColumnMap, string, boolean][] = [
  ['date', 'Date', true], ['identifier', 'Tracking ID / PID', true], ['commission', 'Gross commission', true],
  ['orders', 'Orders (optional; empty = 1 per row)', false], ['sales', 'Order value / GMV (optional)', false],
];

function LoadCsvModal({ open, streamId, savedMap, onClose, onDone }: {
  open: boolean; streamId: string; savedMap: Partial<ColumnMap>; onClose: () => void; onDone: (r: IngestResult) => void;
}) {
  const [file, setFile] = useState<{ name: string; header: string[]; rows: string[][] } | null>(null);
  const [map, setMap] = useState<ColumnMap>({ date: '', identifier: '', orders: '', sales: '', commission: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setErr(null);
    const parsed = parseCsv(await f.text());
    const guess = guessColumns(parsed.header);
    const keep = (k: 'date' | 'identifier' | 'orders' | 'sales' | 'commission'): string => (savedMap[k] && parsed.header.includes(savedMap[k]!) ? savedMap[k]! : guess[k] ?? '');
    setMap({ date: keep('date'), identifier: keep('identifier'), orders: keep('orders'), sales: keep('sales'), commission: keep('commission'),
      filter_col: savedMap.filter_col && parsed.header.includes(savedMap.filter_col) ? savedMap.filter_col : (parsed.header.find((h) => h.toLowerCase() === 'tag') ?? ''),
      filter_val: savedMap.filter_val ?? (parsed.header.some((h) => h.toLowerCase() === 'tag') ? 'affiliate' : '') });
    setFile({ name: f.name, ...parsed });
  }

  async function load() {
    if (!file) return;
    if (!map.date || !map.identifier || !map.commission) { setErr(new Error('Pick the Date, Tracking ID and Gross commission columns.')); return; }
    setBusy(true); setErr(null);
    try {
      await updateStream(streamId, { column_map: map });
      const rows = toIngestRows(file.header, file.rows, map, { col: map.filter_col ?? '', value: map.filter_val ?? '' });
      if (rows.length === 0) throw new Error('No rows left after the filter. Check the filter value.');
      const r = await ingest(streamId, rows, file.name);
      setFile(null);
      onDone(r);
    } catch (x) { setErr(x); } finally { setBusy(false); }
  }

  const filtered = file ? toIngestRows(file.header, file.rows, map, { col: map.filter_col ?? '', value: map.filter_val ?? '' }) : [];
  const preview = filtered.slice(0, 5);
  return (
    <Modal open={open} title="Load data from a CSV" onClose={() => { setFile(null); onClose(); }}>
      <div className="flex flex-col gap-3">
        <input type="file" accept=".csv,text/csv,.tsv,text/tab-separated-values" onChange={pick}
          className="text-[14px] file:mr-3 file:rounded-lg file:border-0 file:bg-accent file:px-3 file:py-2 file:font-semibold file:text-white" />
        {file && (
          <>
            <p className="text-[13.5px] text-ink2">{file.rows.length} rows in <b>{file.name}</b>. Which column is which?</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {FIELDS.map(([key, label, req]) => (
                <div key={key}>
                  <Label>{label.toUpperCase()}{req ? ' *' : ''}</Label>
                  <Select value={map[key]} onChange={(e) => setMap({ ...map, [key]: e.target.value })}>
                    <option value="">— not in this file —</option>
                    {file.header.map((h) => <option key={h} value={h}>{h}</option>)}
                  </Select>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>ONLY ROWS WHERE (OPTIONAL)</Label>
                <Select value={map.filter_col ?? ''} onChange={(e) => setMap({ ...map, filter_col: e.target.value })}>
                  <option value="">— all rows —</option>
                  {file.header.map((h) => <option key={h} value={h}>{h}</option>)}
                </Select>
              </div>
              <div><Label>EQUALS</Label><Input value={map.filter_val ?? ''} onChange={(e) => setMap({ ...map, filter_val: e.target.value })} placeholder="affiliate" disabled={!map.filter_col} /></div>
            </div>
            <p className="text-[12.5px] text-ink2">{filtered.length} of {file.rows.length} rows will be loaded{!map.orders && ' · no orders column, so each row counts as 1 order'}.</p>
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead><tr className="bg-soft text-muted"><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">ID</th><th className="px-2 py-1.5">Orders</th><th className="px-2 py-1.5">Sales</th><th className="px-2 py-1.5">Commission</th></tr></thead>
                <tbody>
                  {preview.map((r, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="px-2 py-1">{String(r.date)}</td><td className="px-2 py-1">{String(r.identifier)}</td>
                      <td className="px-2 py-1">{String(r.orders)}</td><td className="px-2 py-1">{String(r.sales)}</td><td className="px-2 py-1">{String(r.commission)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[12.5px] text-muted">The column choice is saved for next time. All original columns are kept with each row.</p>
          </>
        )}
        {err !== null && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => { setFile(null); onClose(); }}>Cancel</Button>
          <Button onClick={load} disabled={!file || busy}>{busy ? 'Loading…' : `Load ${filtered.length} rows`}</Button>
        </div>
      </div>
    </Modal>
  );
}

function ConnectModal({ open, streamId, map, onClose }: { open: boolean; streamId: string; map: Partial<ColumnMap>; onClose: () => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [copied, setCopied] = useState(false);
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anon = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const config = `const PARIVESTRA = {
  supabaseUrl: '${url}',
  anonKey: '${anon}',
  streamId: '${streamId}',
  ingestToken: '${token ?? 'PRESS "SHOW KEY" FIRST'}',
  sourceSheetId: 'PASTE_SOURCE_SHEET_ID',
  sourceTab: 'PASTE_TAB_NAME',
  columns: { date: '${map.date ?? ''}', identifier: '${map.identifier ?? ''}', orders: '${map.orders ?? ''}', sales: '${map.sales ?? ''}', commission: '${map.commission ?? ''}' },
};`;
  return (
    <Modal open={open} title="Connect Apps Script (automatic daily push)" onClose={onClose}>
      <div className="flex flex-col gap-3 text-[13.5px] text-ink2">
        <ol className="list-decimal space-y-1 pl-5">
          <li>Open the source sheet → Extensions → Apps Script → paste the file <b>integrations/apps-script/push_to_parivestra.gs</b> from the GitHub repo.</li>
          <li>Replace its <code>PARIVESTRA</code> block with the one below, and fill the sheet ID and tab name.</li>
          <li>Run <code>pushToParivestra</code> once, allow access, then run <code>installDailyTrigger</code>. It then sends new rows every day.</li>
        </ol>
        {token === null ? (
          <Button variant="ghost" onClick={async () => { try { setToken(await streamToken(streamId)); } catch (x) { setErr(x); } }}>Show key</Button>
        ) : (
          <p className="text-warn">This key lets anyone load rows into this pipeline. Keep it inside the script only, never in chat or a sheet.</p>
        )}
        <pre className="max-h-64 overflow-auto rounded-xl bg-soft p-3 text-[12px] text-navy">{config}</pre>
        <Button variant="ghost" onClick={async () => { await navigator.clipboard.writeText(config); setCopied(true); }}><Copy size={15} /> {copied ? 'Copied' : 'Copy'}</Button>
        {err !== null && <ErrorBox error={err} />}
      </div>
    </Modal>
  );
}
