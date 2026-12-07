import { AI_ENABLED } from '@/lib/llm';
import { statusLabel } from '@/lib/labels';
import PageTitle from '@/core/PageTitle';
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
        <PageTitle to="/dsp" />
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-line pb-2">
        {([['media', '1. Best channels per industry'], ['opportunities', '2. New brands to approach'], ['campaigns', '3. Ad results']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)}
            className={clsx('whitespace-nowrap rounded-md px-3 py-1.5 text-[14px] font-medium', tab === k ? 'bg-accent text-white' : 'text-ink2 hover:bg-canvas')}>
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
      <Card title="Add a channel idea" right="AI ideas wait until a lead approves them">
        <form onSubmit={save} className="grid gap-3 md:grid-cols-[1fr_1.4fr_1.4fr_auto_auto] md:items-end">
          <div><Label>INDUSTRY</Label><Input value={industry} onChange={(e) => setIndustry(e.target.value)} required placeholder="Fashion e-commerce" /></div>
          <div><Label>CHANNELS (SEPARATE WITH COMMAS)</Label><Input value={channels} onChange={(e) => setChannels(e.target.value)} placeholder="Instagram, Meta Ads, Coupon partners" /></div>
          <div><Label>WHY IT FITS</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <Button type="submit" disabled={busy !== null || !channels.trim()}>Save</Button>
          <Button type="button" variant="ghost" disabled={busy !== null || !AI_ENABLED} title={AI_ENABLED ? undefined : 'AI is not switched on yet'} onClick={ai}>{busy === 'ai' ? 'Thinking…' : AI_ENABLED ? 'Ask AI for ideas' : 'AI ideas (coming soon)'}</Button>
        </form>
        {aiNote && <p className="mt-2 rounded-lg bg-agent/10 p-2 text-[13px] text-agent">{aiNote}</p>}
        {err !== null && <div className="mt-2"><ErrorBox error={err} /></div>}
      </Card>

      <Card title="Channels by industry" right={`${(map.data ?? []).length} ideas`}>
        {(map.data ?? []).length === 0 ? <Empty>{map.loading ? 'Loading…' : 'No channel ideas yet.'}</Empty> : (
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {(map.data ?? []).map((m) => (
              <div key={m.id} className="rounded-lg border border-line p-3">
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="text-[14px] font-semibold text-navy">{m.industry}</span>
                  <span className="ml-auto flex gap-1">
                    {m.source === 'ai' && <Badge tone="agent">AI</Badge>}
                    <Badge tone={m.status === 'approved' ? 'ok' : m.status === 'rejected' ? 'bad' : 'warn'}>{statusLabel(m.status)}</Badge>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {m.channels.map((c) => <span key={c} className="rounded bg-canvas px-1.5 py-0.5 text-[12px] font-medium text-ink2">{c}</span>)}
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
        <Stat label="Brands to approach" value={String((opps.data ?? []).filter((o) => !['converted', 'dropped'].includes(o.status)).length)} />
        <Stat label="Possible value / month" value={inr(pipeline)} sub="an estimate, not real money yet" />
        <Stat label="Turned into tasks" value={String((opps.data ?? []).filter((o) => o.status === 'converted').length)} tone="ok" />
      </div>
      {err !== null && <ErrorBox error={err} />}

      <Card title="Brands we are missing" right="industries we already work in · brands with no deal yet (click one)">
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

      <Card title="Brand ideas" right={<Button className="!px-2 !py-1 !text-[12.5px]" onClick={() => setOpen({})}>+ Brand idea</Button>}>
        {(opps.data ?? []).length === 0 ? <Empty>No brand ideas yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
              <thead><tr className="border-b border-line text-left text-[12.5px] font-semibold text-muted">
                <th className="pb-2 pr-2">Industry / brand</th><th className="pb-2 pr-2">Type</th><th className="pb-2 pr-2">Priority</th>
                <th className="pb-2 pr-2">Possible value</th><th className="pb-2 pr-2">Status</th><th className="pb-2 text-right">Next step</th>
              </tr></thead>
              <tbody className="text-[13px] text-ink2">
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
                      <td className="py-2 pr-2"><Badge tone={OPP_TONE[o.status]}>{statusLabel(o.status)}</Badge></td>
                      <td className="py-2 text-right">
                        <div className="flex justify-end gap-1.5">
                          {isLeadOrAdmin && ['new', 'review'].includes(o.status) && (
                            <Button variant="ghost" className="!px-2 !py-1 !text-[12.5px]" onClick={() => act(() => setOpportunityStatus(o.id, 'approved'))}>Approve</Button>
                          )}
                          {(isLeadOrAdmin || mine) && ['new', 'review', 'approved'].includes(o.status) && (
                            <Button className="!px-2 !py-1 !text-[12.5px]" onClick={() => act(() => convertOpportunity(o.id))}>Make a task</Button>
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
    <Modal open={!!prefill} title="Add a brand idea" onClose={onClose}>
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
        <Button type="submit" className="col-span-2">Save</Button>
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
        <Stat label="Spent on ads" value={inr(spend)} />
        <Stat label="Money earned" value={inr(revenue)} />
        <Stat label="Return on ad spend" sub="₹ earned for every ₹1 spent" value={spend > 0 ? `${(revenue / spend).toFixed(2)}x` : '—'} tone={spend > 0 && revenue / spend >= 3 ? 'ok' : 'warn'} />
      </div>
      <Card title="Ad campaigns" right={<Button className="!px-2 !py-1 !text-[12.5px]" onClick={() => setAdding(true)}>+ Campaign</Button>}>
        {all.length === 0 ? <Empty>No campaigns yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
              <thead><tr className="border-b border-line text-left text-[12.5px] font-semibold text-muted">
                <th className="pb-2 pr-2">Campaign</th><th className="pb-2 pr-2">Platform</th><th className="pb-2 pr-2">Spend</th>
                <th className="pb-2 pr-2">Sales</th><th className="pb-2 pr-2">Revenue</th><th className="pb-2 pr-2">Return (planned)</th><th className="pb-2 pr-2">Status</th><th className="pb-2" />
              </tr></thead>
              <tbody className="text-[13px] text-ink2">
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
                    <td className="py-2 pr-2"><Badge tone={c.status === 'active' ? 'ok' : c.status === 'paused' ? 'warn' : 'muted'}>{statusLabel(c.status)}</Badge></td>
                    <td className="py-2 text-right"><Button variant="ghost" className="!px-2 !py-1 !text-[12.5px]" onClick={() => setEditing(c)}>Update</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-[12px] text-muted">Numbers are typed in by hand for now; automatic Google / Meta numbers come later. When a campaign ends, its planned vs real return is scored.</p>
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
        <div><Label>PLANNED RETURN (x)</Label><Input type="number" min="0" step="0.1" value={f.expected_roas} onChange={(e) => setF({ ...f, expected_roas: e.target.value })} placeholder="3.5" /></div>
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
        <div><Label>SALES</Label><Input type="number" min="0" value={f.conversions} onChange={(e) => setF({ ...f, conversions: e.target.value })} /></div>
        <div><Label>REVENUE (₹)</Label><Input type="number" min="0" value={f.revenue} onChange={(e) => setF({ ...f, revenue: e.target.value })} /></div>
        <div><Label>STATUS</Label><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Campaign['status'] })}>{['planned', 'active', 'paused', 'ended'].map((s) => <option key={s}>{s}</option>)}</Select></div>
        {error !== null && <div className="col-span-2"><ErrorBox error={error} /></div>}
        <Button type="submit" className="col-span-2">Save</Button>
      </form>
    </Modal>
  );
}
