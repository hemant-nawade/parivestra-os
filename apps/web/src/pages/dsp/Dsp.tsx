import { useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { Card, Empty, ErrorBox, Stat } from '@/components/ui';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/form';
import { useAuth } from '@/core/auth';
import { fetchDeals, fetchParties } from '@/lib/core';
import {
  addMediaFit, addOpportunity, convertOpportunity, createCampaign, decideMediaFit, fetchCampaigns,
  fetchIndustryGaps, fetchMediaMap, fetchOpportunities, setOpportunityStatus, suggestMediaWithAI,
  updateCampaignNumbers, type Campaign, type Opportunity,
} from '@/lib/dsp';
import { inr } from '@/lib/format';
import { useQuery } from '@/lib/useQuery';

type Tab = 'media' | 'opportunities' | 'campaigns';
const PRIORITY_TONE = { high: 'bad', medium: 'warn', low: 'muted' } as const;
const OPP_TONE = { new: 'agent', review: 'warn', approved: 'ok', converted: 'ok', dropped: 'muted' } as const;

export default function Dsp() {
  const [tab, setTab] = useState<Tab>('media');
  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">DSP · Media & opportunity map</h1>
        <p className="mt-0.5 text-[13.5px] text-muted">
          A separate flow: which media fits which industry, and which brands in related industries we should be selling to.
        </p>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-line pb-2">
        {([['media', 'Media mapping'], ['opportunities', 'Opportunity mapping'], ['campaigns', 'Campaigns & ROAS']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)}
            className={clsx('whitespace-nowrap rounded-md px-3 py-1.5 text-[14px] font-medium', tab === k ? 'bg-navy text-white' : 'text-[#55688B] hover:bg-canvas')}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'media' && <MediaTab />}
      {tab === 'opportunities' && <OpportunitiesTab />}
      {tab === 'campaigns' && <CampaignsTab />}
    </div>
  );
}

// ---------------------------------------------------------------------------
function MediaTab() {
  const { isLeadOrAdmin } = useAuth();
  const map = useQuery(fetchMediaMap);
  const [industry, setIndustry] = useState('');
  const [channels, setChannels] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'save' | 'ai' | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [aiNote, setAiNote] = useState('');

  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy('save'); setErr(null);
    try {
      await addMediaFit(industry.trim(), channels.split(',').map((c) => c.trim()).filter(Boolean), reason);
      setIndustry(''); setChannels(''); setReason(''); map.refetch();
    } catch (x) { setErr(x); } finally { setBusy(null); }
  };
  const ai = async () => {
    if (!industry.trim()) { setErr(new Error('Type an industry first')); return; }
    setBusy('ai'); setErr(null); setAiNote('');
    try {
      const r = await suggestMediaWithAI(industry.trim());
      setAiNote(`AI suggested: ${r.channels.join(', ')} — saved as "suggested" for a lead to approve.`);
      map.refetch();
    } catch (x) { setErr(x); } finally { setBusy(null); }
  };

  return (
    <div className="flex flex-col gap-3.5">
      <Card title="Add a media fit" right="AI ideas stay 'suggested' until a lead approves">
        <form onSubmit={save} className="grid gap-3 md:grid-cols-[1fr_1.4fr_1.4fr_auto_auto] md:items-end">
          <div><Label>INDUSTRY</Label><Input value={industry} onChange={(e) => setIndustry(e.target.value)} required placeholder="Fashion e-commerce" /></div>
          <div><Label>MEDIA / CHANNELS (COMMA SEPARATED)</Label><Input value={channels} onChange={(e) => setChannels(e.target.value)} placeholder="Instagram, Meta Ads, Coupon partners" /></div>
          <div><Label>WHY IT FITS</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <Button type="submit" disabled={busy !== null || !channels.trim()}>Save</Button>
          <Button type="button" variant="ghost" disabled={busy !== null} onClick={ai}>{busy === 'ai' ? 'Thinking…' : '✦ Suggest with AI'}</Button>
        </form>
        {aiNote && <p className="mt-2 rounded-lg bg-agent/10 p-2 text-[13px] text-agent">{aiNote}</p>}
        {err !== null && <div className="mt-2"><ErrorBox error={err} /></div>}
      </Card>

      <Card title="Media map" right={`${(map.data ?? []).length} fits`}>
        {(map.data ?? []).length === 0 ? <Empty>{map.loading ? 'Loading…' : 'No media fits yet.'}</Empty> : (
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {(map.data ?? []).map((m) => (
              <div key={m.id} className="rounded-lg border border-line p-3">
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="text-[14px] font-semibold text-navy">{m.industry}</span>
                  <span className="ml-auto flex gap-1">
                    {m.source === 'ai' && <Badge tone="agent">AI</Badge>}
                    <Badge tone={m.status === 'approved' ? 'ok' : m.status === 'rejected' ? 'bad' : 'warn'}>{m.status}</Badge>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {m.channels.map((c) => <span key={c} className="rounded bg-canvas px-1.5 py-0.5 text-[12px] font-medium text-[#40506B]">{c}</span>)}
                </div>
                {m.reason && <p className="mt-1.5 text-[12.5px] text-muted">{m.reason}</p>}
                {isLeadOrAdmin && m.status === 'suggested' && (
                  <div className="mt-2 flex gap-1.5">
                    <Button className="!px-2 !py-1 !text-[12.5px]" onClick={async () => { try { await decideMediaFit(m.id, 'approved'); map.refetch(); } catch (x) { setErr(x); } }}>Approve</Button>
                    <Button variant="ghost" className="!px-2 !py-1 !text-[12.5px]" onClick={async () => { try { await decideMediaFit(m.id, 'rejected'); map.refetch(); } catch (x) { setErr(x); } }}>Reject</Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
function OpportunitiesTab() {
  const { isLeadOrAdmin, session } = useAuth();
  const opps = useQuery(fetchOpportunities);
  const gaps = useQuery(fetchIndustryGaps);
  const parties = useQuery(fetchParties);
  const [open, setOpen] = useState<{ industry?: string; party_id?: string } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const partyName = (id: string | null) => (parties.data ?? []).find((p) => p.id === id)?.name;
  const refresh = () => { opps.refetch(); gaps.refetch(); };
  const pipeline = (opps.data ?? []).filter((o) => !['converted', 'dropped'].includes(o.status)).reduce((s, o) => s + (o.estimated_value ?? 0), 0);

  const act = async (fn: () => Promise<void>) => { setErr(null); try { await fn(); refresh(); } catch (x) { setErr(x); } };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap gap-3">
        <Stat label="OPEN OPPORTUNITIES" value={String((opps.data ?? []).filter((o) => !['converted', 'dropped'].includes(o.status)).length)} />
        <Stat label="PIPELINE VALUE" value={inr(pipeline)} sub="estimated, not revenue" />
        <Stat label="CONVERTED TO TASKS" value={String((opps.data ?? []).filter((o) => o.status === 'converted').length)} tone="ok" />
      </div>
      {err !== null && <ErrorBox error={err} />}

      <Card title="Related-industry gaps" right="industries we already sell to · brands with no deal yet">
        {(gaps.data ?? []).length === 0 ? <Empty>No gaps found. Add brands with an industry in Deals & parties.</Empty> : (
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {(gaps.data ?? []).map((g) => (
              <div key={g.industry} className="rounded-lg border border-line p-3">
                <div className="flex items-center"><span className="text-[14px] font-semibold text-navy">{g.industry}</span>
                  <span className="ml-auto text-[12px] text-muted">{g.brands_with_deal}/{g.brands_total} brands with a deal</span></div>
                {g.open_brands.length === 0 ? <p className="mt-1.5 text-[12.5px] text-ok">Every known brand is covered.</p> : (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {g.open_brands.map((b, i) => (
                      <button key={b} onClick={() => setOpen({ industry: g.industry, party_id: g.open_brand_ids[i] })}
                        className="rounded-full border border-accent/40 px-2 py-0.5 text-[12.5px] font-semibold text-accent hover:bg-accent/10">
                        + {b}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Opportunities" right={<Button className="!px-2 !py-1 !text-[12.5px]" onClick={() => setOpen({})}>+ Opportunity</Button>}>
        {(opps.data ?? []).length === 0 ? <Empty>No opportunities yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
              <thead><tr className="border-b border-line text-left text-[11px] font-bold tracking-wider text-muted">
                <th className="pb-2 pr-2">INDUSTRY / BRAND</th><th className="pb-2 pr-2">TYPE</th><th className="pb-2 pr-2">PRIORITY</th>
                <th className="pb-2 pr-2">EST. VALUE</th><th className="pb-2 pr-2">STATUS</th><th className="pb-2 text-right">ACTION</th>
              </tr></thead>
              <tbody className="text-[13px] text-[#40506B]">
                {(opps.data ?? []).map((o: Opportunity) => {
                  const mine = o.created_by === session?.user.id || o.owner_actor_id === session?.user.id;
                  return (
                    <tr key={o.id} className="border-b border-line/60 last:border-0">
                      <td className="py-2 pr-2"><div className="font-semibold text-navy">{partyName(o.party_id) ?? o.industry}</div>
                        <div className="text-[11.5px] text-muted">{o.industry}{o.source === 'gap' ? ' · from gap map' : ''}</div>
                        {o.reason && <div className="max-w-xs text-[12px] text-muted">{o.reason}</div>}</td>
                      <td className="py-2 pr-2">{o.opportunity_type}</td>
                      <td className="py-2 pr-2"><Badge tone={PRIORITY_TONE[o.priority]}>{o.priority}</Badge></td>
                      <td className="py-2 pr-2 tabular-nums">{o.estimated_value != null ? inr(o.estimated_value) : '—'}</td>
                      <td className="py-2 pr-2"><Badge tone={OPP_TONE[o.status]}>{o.status}</Badge></td>
                      <td className="py-2 text-right">
                        <div className="flex justify-end gap-1.5">
                          {isLeadOrAdmin && ['new', 'review'].includes(o.status) && (
                            <Button variant="ghost" className="!px-2 !py-1 !text-[12.5px]" onClick={() => act(() => setOpportunityStatus(o.id, 'approved'))}>Approve</Button>
                          )}
                          {(isLeadOrAdmin || mine) && ['new', 'review', 'approved'].includes(o.status) && (
                            <Button className="!px-2 !py-1 !text-[12.5px]" onClick={() => act(() => convertOpportunity(o.id))}>→ Task</Button>
                          )}
                          {(isLeadOrAdmin || mine) && !['converted', 'dropped'].includes(o.status) && (
                            <Button variant="danger" className="!px-2 !py-1 !text-[12.5px]" onClick={() => act(() => setOpportunityStatus(o.id, 'dropped'))}>Drop</Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <OpportunityModal prefill={open} parties={(parties.data ?? []).filter((p) => p.tags.includes('brand'))} onClose={() => setOpen(null)} onSaved={refresh} />
    </div>
  );
}

function OpportunityModal({ prefill, parties, onClose, onSaved }: {
  prefill: { industry?: string; party_id?: string } | null; parties: { id: string; name: string; industry: string | null }[];
  onClose: () => void; onSaved: () => void;
}) {
  const [f, setF] = useState({ industry: '', party_id: '', opportunity_type: 'Coupon campaign', reason: '', priority: 'medium' as Opportunity['priority'], estimated_value: '' });
  const [error, setError] = useState<unknown>(null);
  const [lastPrefill, setLastPrefill] = useState(prefill);
  if (prefill !== lastPrefill) {
    setLastPrefill(prefill);
    if (prefill) setF((x) => ({ ...x, industry: prefill.industry ?? '', party_id: prefill.party_id ?? '' }));
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    try {
      await addOpportunity({
        industry: f.industry, party_id: f.party_id || null, opportunity_type: f.opportunity_type, reason: f.reason,
        priority: f.priority, estimated_value: f.estimated_value ? Number(f.estimated_value) : null,
        source: prefill?.party_id ? 'gap' : 'human',
      });
      onSaved(); onClose();
    } catch (x) { setError(x); }
  };
  return (
    <Modal open={!!prefill} title="Add opportunity" onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <div className="col-span-2 sm:col-span-1"><Label>INDUSTRY</Label><Input value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} required /></div>
        <div className="col-span-2 sm:col-span-1"><Label>BRAND (OPTIONAL)</Label>
          <Select value={f.party_id} onChange={(e) => {
            const p = parties.find((x) => x.id === e.target.value);
            setF({ ...f, party_id: e.target.value, industry: f.industry || p?.industry || '' });
          }}>
            <option value="">—</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select></div>
        <div className="col-span-2 sm:col-span-1"><Label>TYPE</Label>
          <Select value={f.opportunity_type} onChange={(e) => setF({ ...f, opportunity_type: e.target.value })}>
            {['Coupon campaign', 'CPS campaign', 'Influencer + CPS', 'Brand partnership', 'Lead generation', 'Media buy'].map((t) => <option key={t}>{t}</option>)}
          </Select></div>
        <div className="col-span-2 sm:col-span-1"><Label>PRIORITY</Label>
          <Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Opportunity['priority'] })}>
            <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
          </Select></div>
        <div className="col-span-2"><Label>WHY (EVIDENCE)</Label><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. same audience as Myntra; Hyzzo already delivers fashion" /></div>
        <div className="col-span-2"><Label>ESTIMATED VALUE (₹ / MONTH)</Label><Input type="number" min="0" value={f.estimated_value} onChange={(e) => setF({ ...f, estimated_value: e.target.value })} /></div>
        {error !== null && <div className="col-span-2"><ErrorBox error={error} /></div>}
        <Button type="submit" className="col-span-2">Save opportunity</Button>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
function CampaignsTab() {
  const camps = useQuery(fetchCampaigns);
  const parties = useQuery(fetchParties);
  const deals = useQuery(fetchDeals);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Campaign | null>(null);
  const partyName = (id: string | null) => (parties.data ?? []).find((p) => p.id === id)?.name ?? '—';
  const all = camps.data ?? [];
  const spend = all.reduce((s, c) => s + Number(c.spend), 0);
  const revenue = all.reduce((s, c) => s + Number(c.revenue), 0);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap gap-3">
        <Stat label="TOTAL SPEND" value={inr(spend)} />
        <Stat label="REVENUE" value={inr(revenue)} />
        <Stat label="BLENDED ROAS" value={spend > 0 ? `${(revenue / spend).toFixed(2)}x` : '—'} tone={spend > 0 && revenue / spend >= 3 ? 'ok' : 'warn'} />
      </div>
      <Card title="Campaigns" right={<Button className="!px-2 !py-1 !text-[12.5px]" onClick={() => setAdding(true)}>+ Campaign</Button>}>
        {all.length === 0 ? <Empty>No campaigns yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
              <thead><tr className="border-b border-line text-left text-[11px] font-bold tracking-wider text-muted">
                <th className="pb-2 pr-2">CAMPAIGN</th><th className="pb-2 pr-2">PLATFORM</th><th className="pb-2 pr-2">SPEND</th>
                <th className="pb-2 pr-2">CONV.</th><th className="pb-2 pr-2">REVENUE</th><th className="pb-2 pr-2">ROAS (PLAN)</th><th className="pb-2 pr-2">STATUS</th><th className="pb-2" />
              </tr></thead>
              <tbody className="text-[13px] text-[#40506B]">
                {all.map((c) => (
                  <tr key={c.id} className="border-b border-line/60 last:border-0">
                    <td className="py-2 pr-2"><div className="font-semibold text-navy">{c.name}</div><div className="text-[11.5px] text-muted">{partyName(c.brand_id)}</div></td>
                    <td className="py-2 pr-2 capitalize">{c.platform}</td>
                    <td className="py-2 pr-2 tabular-nums">{inr(c.spend)}</td>
                    <td className="py-2 pr-2 tabular-nums">{c.conversions}</td>
                    <td className="py-2 pr-2 tabular-nums">{inr(c.revenue)}</td>
                    <td className="py-2 pr-2 tabular-nums">
                      <b className={c.roas != null && c.expected_roas != null && c.roas < c.expected_roas ? 'text-bad' : 'text-navy'}>{c.roas != null ? `${c.roas}x` : '—'}</b>
                      <span className="text-muted"> ({c.expected_roas != null ? `${c.expected_roas}x` : '—'})</span>
                    </td>
                    <td className="py-2 pr-2"><Badge tone={c.status === 'active' ? 'ok' : c.status === 'paused' ? 'warn' : 'muted'}>{c.status}</Badge></td>
                    <td className="py-2 text-right"><Button variant="ghost" className="!px-2 !py-1 !text-[12.5px]" onClick={() => setEditing(c)}>Update</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-[12px] text-muted">Numbers are entered by hand in V1. Google / Meta read-only sync comes later. Ending a campaign scores its planned ROAS on the feedback loop.</p>
      </Card>
      <CampaignModal open={adding} onClose={() => setAdding(false)} onSaved={camps.refetch}
        brands={(parties.data ?? []).filter((p) => p.tags.includes('brand'))} deals={deals.data ?? []} />
      <UpdateModal c={editing} onClose={() => setEditing(null)} onSaved={camps.refetch} />
    </div>
  );
}

function CampaignModal({ open, onClose, onSaved, brands, deals }: {
  open: boolean; onClose: () => void; onSaved: () => void;
  brands: { id: string; name: string }[]; deals: { id: string; brand_id: string }[];
}) {
  const [f, setF] = useState({ name: '', brand_id: '', platform: 'meta' as Campaign['platform'], spend: '', expected_roas: '' });
  const [error, setError] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    try {
      await createCampaign({
        name: f.name, brand_id: f.brand_id || null, deal_id: deals.find((d) => d.brand_id === f.brand_id)?.id ?? null,
        platform: f.platform, status: 'active', spend: Number(f.spend) || 0, conversions: 0, revenue: 0,
        expected_roas: f.expected_roas ? Number(f.expected_roas) : null, period_start: new Date().toISOString().slice(0, 10),
      });
      setF({ name: '', brand_id: '', platform: 'meta', spend: '', expected_roas: '' }); onSaved(); onClose();
    } catch (x) { setError(x); }
  };
  return (
    <Modal open={open} title="Add campaign" onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Label>NAME</Label><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></div>
        <div><Label>BRAND</Label><Select value={f.brand_id} onChange={(e) => setF({ ...f, brand_id: e.target.value })}><option value="">—</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></div>
        <div><Label>PLATFORM</Label><Select value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value as Campaign['platform'] })}>{['meta', 'google', 'linkedin', 'youtube', 'affiliate', 'other'].map((p) => <option key={p}>{p}</option>)}</Select></div>
        <div><Label>BUDGET / SPEND (₹)</Label><Input type="number" min="0" value={f.spend} onChange={(e) => setF({ ...f, spend: e.target.value })} /></div>
        <div><Label>PLANNED ROAS (x)</Label><Input type="number" min="0" step="0.1" value={f.expected_roas} onChange={(e) => setF({ ...f, expected_roas: e.target.value })} placeholder="3.5" /></div>
        {error !== null && <div className="col-span-2"><ErrorBox error={error} /></div>}
        <Button type="submit" className="col-span-2">Save campaign</Button>
      </form>
    </Modal>
  );
}

function UpdateModal({ c, onClose, onSaved }: { c: Campaign | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ spend: '', conversions: '', revenue: '', status: 'active' as Campaign['status'] });
  const [last, setLast] = useState<Campaign | null>(null);
  const [error, setError] = useState<unknown>(null);
  if (c !== last) {
    setLast(c);
    if (c) setF({ spend: String(c.spend), conversions: String(c.conversions), revenue: String(c.revenue), status: c.status });
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    try {
      await updateCampaignNumbers(c!, { spend: Number(f.spend) || 0, conversions: Number(f.conversions) || 0, revenue: Number(f.revenue) || 0, status: f.status });
      onSaved(); onClose();
    } catch (x) { setError(x); }
  };
  return (
    <Modal open={!!c} title={`Update · ${c?.name ?? ''}`} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <div><Label>SPEND (₹)</Label><Input type="number" min="0" value={f.spend} onChange={(e) => setF({ ...f, spend: e.target.value })} /></div>
        <div><Label>CONVERSIONS</Label><Input type="number" min="0" value={f.conversions} onChange={(e) => setF({ ...f, conversions: e.target.value })} /></div>
        <div><Label>REVENUE (₹)</Label><Input type="number" min="0" value={f.revenue} onChange={(e) => setF({ ...f, revenue: e.target.value })} /></div>
        <div><Label>STATUS</Label><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Campaign['status'] })}>{['planned', 'active', 'paused', 'ended'].map((s) => <option key={s}>{s}</option>)}</Select></div>
        {error !== null && <div className="col-span-2"><ErrorBox error={error} /></div>}
        <Button type="submit" className="col-span-2">Save</Button>
      </form>
    </Modal>
  );
}
