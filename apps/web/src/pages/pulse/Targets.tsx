import { todayIST } from '@/lib/dates';
import PageTitle from '@/core/PageTitle';
import { useMemo, useState, type FormEvent } from 'react';
import { Button, Input, Label, Select } from '@/components/form';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { useAuth } from '@/core/auth';
import { fetchActors, fetchDeals, fetchParties } from '@/lib/core';
import { addHoliday, fetchHolidays, fetchTargets, removeHoliday, setTarget } from '@/lib/pulse';
import { useQuery } from '@/lib/useQuery';
import { inr } from '@/lib/format';

export default function Targets() {
  const { isLeadOrAdmin } = useAuth();
  const [month, setMonth] = useState(todayIST().slice(0, 7));
  const [dealId, setDealId] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const deals = useQuery(fetchDeals);
  const parties = useQuery(fetchParties);
  const actors = useQuery(fetchActors);
  const actorName = (id: string) => (actors.data ?? []).find((a) => a.id === id)?.display_name ?? '—';
  const targets = useQuery(() => fetchTargets(month), [month]);
  const partyNames = useMemo(() => new Map((parties.data ?? []).map((p) => [p.id, p.name])), [parties.data]);
  const liveDeals = (deals.data ?? []).filter((d) => d.status === 'live');

  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await setTarget(dealId, `${month}-01`, Number(amount));
      setAmount(''); targets.refetch();
    } catch (err) { setError(err); } finally { setBusy(false); }
  }

  return <div className="flex flex-col gap-3.5">
    <div><PageTitle to="/pulse/targets" /></div>
    {error !== null && <ErrorBox error={error} />}
    <p className="rounded-lg border border-line bg-canvas px-3 py-2 text-[12.5px] text-ink2"><b>Target basis:</b> money confirmed in Money received (gross, before vendor payout) until sir decides otherwise. Reporting shows commission <i>earned</i>; Money received shows cash <i>received</i>.</p>
    <Card title="Set a target" right={<Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="!w-40 !py-1" />}>
      {isLeadOrAdmin ? <form onSubmit={save} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <div><Label>DEAL</Label><Select value={dealId} onChange={(e) => setDealId(e.target.value)} required><option value="">Select deal</option>{liveDeals.map((d) => <option key={d.id} value={d.id}>{partyNames.get(d.brand_id) ?? 'Brand'} × {partyNames.get(d.partner_id) ?? 'Partner'}</option>)}</Select></div>
        <div><Label>MONTHLY TARGET (₹)</Label><Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="e.g. 500000" /></div>
        <Button type="submit" disabled={busy || !dealId || !amount || Number(amount) <= 0}>{busy ? 'Saving…' : 'Save target'}</Button>
      </form> : <p className="text-[13.5px] text-muted">Only a lead or admin can create or update monthly targets.</p>}
    </Card>
    <Card title={`Targets for ${new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}`} right={`${targets.data?.length ?? 0} deals`}>
      {targets.error !== null && <ErrorBox error={targets.error} />}
      {targets.loading && !targets.data ? <Empty>Loading targets…</Empty> : (targets.data ?? []).length === 0 ? <Empty>No targets set for this month.</Empty> : <div className="overflow-x-auto"><table className="w-full border-collapse"><thead><tr className="border-b border-line text-left text-[12.5px] font-semibold text-muted"><th className="pb-2">Deal</th><th className="pb-2">Target</th><th className="pb-2">Set by</th><th className="pb-2">Updated</th></tr></thead><tbody className="text-[13px] text-ink2">{(targets.data ?? []).map((t) => { const d = (deals.data ?? []).find((x) => x.id === t.deal_id); return <tr key={t.id} className="border-b border-line/60 last:border-0"><td className="py-2.5 font-semibold text-navy">{d ? `${partyNames.get(d.brand_id) ?? 'Brand'} × ${partyNames.get(d.partner_id) ?? 'Partner'}` : 'Deal'}</td><td className="py-2.5">{inr(Number(t.amount))}</td><td className="py-2.5">{actorName(t.set_by)}</td><td className="py-2.5">{new Date(t.updated_at ?? t.created_at).toLocaleDateString('en-IN')}</td></tr>; })}</tbody></table></div>}
    </Card>
      <HolidaysCard canEdit={isLeadOrAdmin} />
  </div>;
}

function HolidaysCard({ canEdit }: { canEdit: boolean }) {
  const list = useQuery(fetchHolidays);
  const [day, setDay] = useState('');
  const [label, setLabel] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const run = async (f: () => Promise<void>) => { setErr(null); try { await f(); list.refetch(); } catch (x) { setErr(x); } };
  return <Card title="Holidays (not counted as working days)" right={`${list.data?.length ?? 0} this year`}>
    {err !== null && <ErrorBox error={err} />}
    {canEdit && <form className="mb-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (day) run(async () => { await addHoliday(day, label); setDay(''); setLabel(''); }); }}>
      <div><Label>DATE</Label><Input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="!w-44" /></div>
      <div className="min-w-[180px] flex-1"><Label>NAME</Label><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Diwali" /></div>
      <Button type="submit" disabled={!day}>Add holiday</Button>
    </form>}
    {(list.data ?? []).length === 0 ? <Empty>No holidays added. Sundays are already skipped.</Empty> :
      <div className="flex flex-wrap gap-2">{(list.data ?? []).map((h) => <span key={h.day} className="inline-flex items-center gap-2 rounded-lg border border-line px-2.5 py-1 text-[13px]">
        <b>{new Date(`${h.day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</b> {h.label}
        {canEdit && <button type="button" className="text-muted hover:text-bad" title="Remove" onClick={() => run(() => removeHoliday(h.day))}>×</button>}
      </span>)}</div>}
  </Card>;
}
