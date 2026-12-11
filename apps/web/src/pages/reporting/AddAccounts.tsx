import PageTitle from '@/core/PageTitle';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { Button, Input, Label, Select } from '@/components/form';
import { useAuth } from '@/core/auth';
import { useQuery } from '@/lib/useQuery';
import { addDestination, createStream, fetchAllDestinations, fetchStreamsLite, PIPELINE_TYPES } from '@/lib/reporting';

const empty = { client: '', sub: '', type: 1, label: '', url: '', pct: '' };
const emptySupply = { stream: '', name: '', ids: '', pct: '', label: '', url: '' };

export default function AddAccounts() {
  const { isLeadOrAdmin } = useAuth();
  const streams = useQuery(fetchStreamsLite);
  const dests = useQuery(fetchAllDestinations);
  const [d, setD] = useState(empty);
  const [s, setS] = useState(emptySupply);
  const [err, setErr] = useState<unknown>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function addDemand(e: FormEvent) {
    e.preventDefault();
    setErr(null); setMsg(null);
    try {
      const r = await createStream({
        client_name: d.client.trim(), sub_account: d.sub.trim(), pipeline_type: d.type as 1 | 2 | 3 | 4,
        source_label: d.label.trim(), source_url: d.url.trim(), default_pass_pct: d.pct === '' ? null : Number(d.pct),
      });
      setMsg(`Demand added: ${d.client}${d.sub ? ` · ${d.sub}` : ''}. Now add its supply partners.`);
      setS({ ...emptySupply, stream: r.id });
      setD(empty);
      streams.refetch();
    } catch (x) { setErr(x); }
  }

  async function addSupply(e: FormEvent) {
    e.preventDefault();
    setErr(null); setMsg(null);
    if (!s.stream) { setErr(new Error('Pick the demand account first. Supply can only be added to an existing demand.')); return; }
    try {
      await addDestination({
        stream_id: s.stream, partner_name: s.name.trim(), identifiers: s.ids.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean),
        pass_pct: s.pct === '' ? null : Number(s.pct), destination_label: s.label.trim(), destination_url: s.url.trim(),
      });
      setMsg(`Supply added: ${s.name}.`);
      setS({ ...emptySupply, stream: s.stream });
      dests.refetch();
    } catch (x) { setErr(x); }
  }

  const count = (sid: string) => (dests.data ?? []).filter((x) => x.stream_id === sid).length;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle to="/reporting/accounts" />
      {err !== null && <ErrorBox error={err} />}
      {msg && <div className="rounded-xl border border-ok/30 bg-ok/10 px-4 py-2.5 text-[14px] font-medium text-ok">{msg}</div>}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="1. Add demand" right="the client who pays us">
          <form onSubmit={addDemand} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div><Label>CLIENT</Label><Input value={d.client} onChange={(e) => setD({ ...d, client: e.target.value })} placeholder="EaseMyTrip" required /></div>
              <div><Label>SUB-ACCOUNT</Label><Input value={d.sub} onChange={(e) => setD({ ...d, sub: e.target.value })} placeholder="AppsFlyer / Meesho" /></div>
            </div>
            <div>
              <Label>TYPE</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {[1, 2, 3, 4].map((t) => (
                  <button type="button" key={t} onClick={() => setD({ ...d, type: t })}
                    className={clsx('rounded-xl border p-2.5 text-left', d.type === t ? 'border-accent bg-accent/5' : 'border-line')}>
                    <div className="text-[13.5px] font-semibold text-navy">{PIPELINE_TYPES[t].short} · {PIPELINE_TYPES[t].name}</div>
                    <div className="text-[12px] text-ink2">{PIPELINE_TYPES[t].example}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>INPUT SOURCE</Label><Input value={d.label} onChange={(e) => setD({ ...d, label: e.target.value })} placeholder="AppsFlyer app / client sheet" /></div>
              <div><Label>SOURCE LINK</Label><Input value={d.url} onChange={(e) => setD({ ...d, url: e.target.value })} placeholder="https://…" /></div>
            </div>
            <div><Label>DEFAULT % TO PARTNERS (OPTIONAL)</Label><Input type="number" min={0} max={100} step="0.01" value={d.pct} onChange={(e) => setD({ ...d, pct: e.target.value })} placeholder="e.g. 70" /></div>
            <Button type="submit" disabled={!isLeadOrAdmin}>Add demand</Button>
          </form>
        </Card>

        <Card title="2. Add supply" right="a partner who gets this client’s report">
          <form onSubmit={addSupply} className="flex flex-col gap-3">
            <div>
              <Label>FOR WHICH DEMAND</Label>
              <Select value={s.stream} onChange={(e) => setS({ ...s, stream: e.target.value })} required>
                <option value="">— pick a demand account —</option>
                {(streams.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.client_name}{x.sub_account ? ` · ${x.sub_account}` : ''}</option>)}
              </Select>
            </div>
            <div><Label>PARTNER NAME</Label><Input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} placeholder="Mobavenue" required /></div>
            <div>
              <Label>PIDS / TRACKING IDS (COMMA OR ONE PER LINE)</Label>
              <textarea rows={3} value={s.ids} onChange={(e) => setS({ ...s, ids: e.target.value })} placeholder="vfine_int, wabermedi1ck_int"
                className="w-full rounded-lg border border-fieldline bg-surface px-3 py-2.5 text-[14.5px] outline-none focus:border-accent" />
            </div>
            <div><Label>% OF COMMISSION THE PARTNER GETS</Label><Input type="number" min={0} max={100} step="0.01" value={s.pct} onChange={(e) => setS({ ...s, pct: e.target.value })} placeholder="e.g. 70" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>DESTINATION (PARTNER SHEET)</Label><Input value={s.label} onChange={(e) => setS({ ...s, label: e.target.value })} placeholder="Parivestra x … Reports" /></div>
              <div><Label>SHEET LINK</Label><Input value={s.url} onChange={(e) => setS({ ...s, url: e.target.value })} placeholder="https://docs.google.com/…" /></div>
            </div>
            <Button type="submit" disabled={!isLeadOrAdmin}>Add supply</Button>
          </form>
        </Card>
      </div>

      <Card title="All accounts" right={`${(streams.data ?? []).length} demand accounts`}>
        {(streams.data ?? []).length === 0 ? <Empty>No accounts yet.</Empty> : (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {(streams.data ?? []).map((x) => (
              <Link key={x.id} to={`/reporting/${x.id}`} className="flex items-center gap-3 rounded-xl border border-line p-3 hover:border-accent/40">
                <span className={clsx('h-2.5 w-2.5 rounded-full', x.live ? 'bg-ok' : 'bg-muted/40')} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-navy">{x.client_name} · {x.sub_account}</span>
                  <span className="block text-[12.5px] text-muted">{PIPELINE_TYPES[x.pipeline_type]?.short} · {count(x.id)} supply partners</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
