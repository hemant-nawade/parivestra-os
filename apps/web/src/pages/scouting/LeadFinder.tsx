import PageTitle from '@/core/PageTitle';
import { useMemo, useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { AlertTriangle, ExternalLink, Mail, Phone, Plus, Search, X } from 'lucide-react';
import { Card, Empty, ErrorBox, Stat } from '@/components/ui';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/form';
import { useAuth } from '@/core/auth';
import { fetchActors } from '@/lib/core';
import { useQuery } from '@/lib/useQuery';
import { analyzeLead, humanAge } from '@/lib/scoutParse';
import {
  addKeyword, addLead, convertLead, DAILY_LIMITS, fetchKeywords, fetchLeads, toggleKeyword, updateLead,
  type LeadStatus, type ScoutLead,
} from '@/lib/scouting';

type Tab = 'new' | 'progress' | 'closed' | 'all';
const TABS: [Tab, string][] = [['new', 'New'], ['progress', 'In progress'], ['closed', 'Won / lost'], ['all', 'All']];
const STATUSES: LeadStatus[] = ['New', 'Reviewed', 'Contacted', 'Won', 'Lost'];
const STATUS_TONE: Record<LeadStatus, 'agent' | 'warn' | 'accent' | 'ok' | 'muted'> = {
  New: 'agent', Reviewed: 'warn', Contacted: 'accent', Won: 'ok', Lost: 'muted',
};
const SITE_NAME = { linkedin: 'LinkedIn', indiamart: 'IndiaMART', tradeindia: 'TradeIndia', web: 'Web' } as const;
const STATE_NAME = { observed: 'Seen by a person', inferred: 'Guessed by rules', verified: 'Checked' } as const;

export default function LeadFinder() {
  const { session } = useAuth();
  const me = session?.user.id ?? '';
  const leads = useQuery(fetchLeads);
  const keywords = useQuery(fetchKeywords);
  const actors = useQuery(fetchActors);
  const [tab, setTab] = useState<Tab>('new');
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [intentOnly, setIntentOnly] = useState(false);
  const [adding, setAdding] = useState(false);
  const [converting, setConverting] = useState<ScoutLead | null>(null);
  const [err, setErr] = useState<unknown>(null);

  const people = (actors.data ?? []).filter((a) => a.kind === 'person');
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.display_name ?? '—';

  const all = leads.data ?? [];
  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return all.filter((l) => {
      if (tab === 'new' && l.status !== 'New') return false;
      if (tab === 'progress' && !['Reviewed', 'Contacted'].includes(l.status)) return false;
      if (tab === 'closed' && !['Won', 'Lost'].includes(l.status)) return false;
      if (intentOnly && l.intent !== 'High') return false;
      if (ql && !`${l.author_name} ${l.post_text} ${l.vertical} ${l.geo} ${l.keywords.join(' ')}`.toLowerCase().includes(ql)) return false;
      return true;
    });
  }, [all, tab, q, intentOnly]);

  const today = new Date().toISOString().slice(0, 10);
  const mineToday = all.filter((l) => l.added_by === me && l.captured_at.slice(0, 10) === today);
  const count = (s: LeadStatus) => all.filter((l) => l.status === s).length;

  async function setStatus(l: ScoutLead, status: LeadStatus) {
    setErr(null);
    try { await updateLead(l.id, { status }); leads.refetch(); } catch (e) { setErr(e); }
  }
  async function setOwner(l: ScoutLead, owner: string) {
    setErr(null);
    try { await updateLead(l.id, { owner_actor_id: owner || null }); leads.refetch(); } catch (e) { setErr(e); }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle to="/scouting" />
        <Button onClick={() => setAdding(true)}><Plus size={16} /> Add a lead</Button>
      </div>

      <div className="flex flex-wrap gap-3">
        <Stat label="New leads" value={String(count('New'))} sub={`${all.filter((l) => l.status === 'New' && l.intent === 'High').length} clearly asking`} />
        <Stat label="Being followed up" value={String(count('Reviewed') + count('Contacted'))} sub={`${count('Contacted')} contacted`} />
        <Stat label="Won" value={String(count('Won'))} sub={`${count('Lost')} lost`} tone={count('Won') ? 'ok' : undefined} />
        <Stat label="My captures today" value={String(mineToday.length)}
          sub={`limit: LinkedIn ${DAILY_LIMITS.linkedin} · IndiaMART ${DAILY_LIMITS.indiamart} · web ${DAILY_LIMITS.web}`} />
      </div>

      {err !== null && <ErrorBox error={err} />}
      {leads.error !== null && <ErrorBox error={leads.error} />}

      <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-xl bg-soft p-1">
              {TABS.map(([k, label]) => (
                <button key={k} onClick={() => setTab(k)}
                  className={clsx('rounded-lg px-3 py-1.5 text-[13.5px] font-semibold', tab === k ? 'bg-surface text-navy shadow-sm' : 'text-ink2')}>
                  {label}
                </button>
              ))}
            </div>
            <label className="ml-1 flex items-center gap-2 text-[13.5px] text-ink2">
              <input type="checkbox" checked={intentOnly} onChange={(e) => setIntentOnly(e.target.checked)} /> Only people clearly asking
            </label>
            <div className="relative ml-auto w-full sm:w-64">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, text, industry…" className="pl-9" />
            </div>
          </div>

          {leads.loading ? <Empty>Loading…</Empty> : shown.length === 0 ? (
            <Empty>No leads here yet. Press “Add a lead” and paste a LinkedIn post.</Empty>
          ) : (
            <ul className="flex flex-col gap-3">
              {shown.map((l) => (
                <li key={l.id} className="rounded-xl border border-line p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold text-navy">{l.author_name || 'Unknown author'}</span>
                    <Badge tone={l.intent === 'High' ? 'ok' : 'muted'}>{l.intent === 'High' ? 'Clearly asking' : 'Just mentions it'}</Badge>
                    <Badge tone={STATUS_TONE[l.status]}>{l.status}</Badge>
                    <span className="text-[12.5px] text-muted">{SITE_NAME[l.site]} · posted {humanAge(l.post_date)}</span>
                    <a href={l.post_url} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-[13px] font-semibold text-accent">
                      Open post <ExternalLink size={14} />
                    </a>
                  </div>

                  <p className="mt-2 line-clamp-3 whitespace-pre-line text-[14px] leading-relaxed text-ink2">{l.post_text}</p>

                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {l.lead_types.map((t) => <Badge key={t} tone="accent">{t}</Badge>)}
                    {l.vertical && <Badge>{l.vertical}</Badge>}
                    {l.campaign_models.map((m) => <Badge key={m}>{m}</Badge>)}
                    {l.geo && <Badge>{l.geo}</Badge>}
                    {l.keywords.map((k) => <Badge key={k} tone="agent">#{k}</Badge>)}
                  </div>

                  {(l.contacts.emails?.length || l.contacts.phones?.length) ? (
                    <div className="mt-2 flex flex-wrap gap-3 text-[13px] text-ink2">
                      {l.contacts.emails?.map((e) => <span key={e} className="inline-flex items-center gap-1"><Mail size={14} />{e}</span>)}
                      {l.contacts.phones?.map((p) => <span key={p} className="inline-flex items-center gap-1"><Phone size={14} />{p}</span>)}
                    </div>
                  ) : null}

                  {l.compliance_flag && (
                    <div className="mt-2 flex items-center gap-1.5 text-[13px] font-medium text-bad">
                      <AlertTriangle size={15} /> Risky category ({l.compliance_terms.join(', ')}). Check with a lead before contacting.
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    <Select value={l.status} onChange={(e) => setStatus(l, e.target.value as LeadStatus)} className="!w-36 !py-1.5">
                      {STATUSES.map((s) => <option key={s}>{s}</option>)}
                    </Select>
                    <Select value={l.owner_actor_id ?? ''} onChange={(e) => setOwner(l, e.target.value)} className="!w-44 !py-1.5">
                      <option value="">No owner yet</option>
                      {people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
                    </Select>
                    <span className="text-[12px] text-muted" title="PIOS information state">{STATE_NAME[l.info_state]} · added by {nameOf(l.added_by)}</span>
                    {l.task_id ? (
                      <Badge tone="ok">Company + task created</Badge>
                    ) : (
                      <Button variant="ghost" className="ml-auto !py-1.5" onClick={() => setConverting(l)}>Make company + task</Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <KeywordsPanel keywords={keywords} />
      </div>

      <AddLeadModal open={adding} onClose={() => setAdding(false)} me={me}
        keywords={(keywords.data ?? []).filter((k) => k.active).map((k) => k.keyword)}
        onSaved={() => { setAdding(false); leads.refetch(); }} />
      <ConvertModal lead={converting} onClose={() => setConverting(null)} onDone={() => { setConverting(null); leads.refetch(); }} />
    </div>
  );
}

function KeywordsPanel({ keywords }: { keywords: ReturnType<typeof useQuery<Awaited<ReturnType<typeof fetchKeywords>>>> }) {
  const [kw, setKw] = useState('');
  const [err, setErr] = useState<unknown>(null);
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!kw.trim()) return;
    setErr(null);
    try { await addKeyword(kw); setKw(''); keywords.refetch(); } catch (x) { setErr(x); }
  }
  return (
    <Card title="Words we look for" right="leads must mention one">
      <form onSubmit={add} className="mb-3 flex gap-2">
        <Input value={kw} onChange={(e) => setKw(e.target.value)} placeholder="e.g. CPA network" />
        <Button type="submit" className="!px-3"><Plus size={16} /></Button>
      </form>
      {err !== null && <ErrorBox error={err} />}
      <div className="flex flex-wrap gap-1.5">
        {(keywords.data ?? []).map((k) => (
          <button key={k.id} onClick={async () => { await toggleKeyword(k); keywords.refetch(); }}
            title={k.active ? 'Click to pause' : 'Click to turn on'}
            className={clsx('rounded-full border px-2.5 py-1 text-[13px]', k.active ? 'border-agent/30 bg-agent/10 text-agent' : 'border-line text-muted line-through')}>
            {k.keyword}
          </button>
        ))}
      </div>
      <p className="mt-3 text-[12.5px] leading-snug text-muted">
        Automatic search (Google for public LinkedIn posts every hour) needs a Serper key and comes later. For now, leads are added by hand.
      </p>
    </Card>
  );
}

function AddLeadModal({ open, onClose, onSaved, keywords, me }: {
  open: boolean; onClose: () => void; onSaved: () => void; keywords: string[]; me: string;
}) {
  const [f, setF] = useState({ url: '', author: '', text: '', age: '', tag: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const a = useMemo(() => analyzeLead(f.text, f.url, keywords, f.age), [f.text, f.url, f.age, keywords]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!a.post_url) { setErr('Paste the link to the post or page.'); return; }
    setBusy(true);
    try {
      await addLead({
        ...a, contacts: a.contacts, author_name: f.author.trim(), post_text: f.text.trim(), tag: f.tag.trim(),
        source: 'manual', info_state: 'observed',
      }, me);
      setF({ url: '', author: '', text: '', age: '', tag: '' });
      onSaved();
    } catch (x) { setErr(x instanceof Error ? x.message : String((x as { message?: string })?.message ?? x)); }
    finally { setBusy(false); }
  }

  return (
    <Modal open={open} title="Add a lead" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div><Label>LINK TO THE POST OR PAGE</Label><Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://www.linkedin.com/posts/…" required /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>WHO POSTED IT</Label><Input value={f.author} onChange={(e) => setF({ ...f, author: e.target.value })} placeholder="Name" /></div>
          <div><Label>HOW OLD (OPTIONAL)</Label><Input value={f.age} onChange={(e) => setF({ ...f, age: e.target.value })} placeholder="3h, 2d, 1w" /></div>
        </div>
        <div>
          <Label>POST TEXT (COPY AND PASTE)</Label>
          <textarea value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} rows={6}
            className="w-full rounded-lg border border-fieldline bg-surface px-3 py-2.5 text-[14.5px] outline-none focus:border-accent" />
        </div>

        {(f.text || f.url) && (
          <div className="rounded-xl bg-soft p-3 text-[13px] text-ink2">
            <div className="mb-1.5 font-semibold text-navy">What the rules found</div>
            <div className="flex flex-wrap gap-1.5">
              <Badge tone={a.intent === 'High' ? 'ok' : 'muted'}>{a.intent === 'High' ? 'Clearly asking' : 'Just mentions it'}</Badge>
              {a.lead_types.map((t) => <Badge key={t} tone="accent">{t}</Badge>)}
              {a.vertical && <Badge>{a.vertical}</Badge>}
              {a.campaign_models.map((m) => <Badge key={m}>{m}</Badge>)}
              {a.geo && <Badge>{a.geo}</Badge>}
              {a.keywords.map((k) => <Badge key={k} tone="agent">#{k}</Badge>)}
              {a.post_date && <Badge>posted {humanAge(a.post_date)}</Badge>}
            </div>
            {a.keywords.length === 0 && f.text && <div className="mt-1.5 text-warn">None of our words are in this post. You can still save it.</div>}
            {a.compliance_flag && <div className="mt-1.5 text-bad">Risky category: {a.compliance_terms.join(', ')}</div>}
          </div>
        )}

        {err && <div className="flex items-center gap-2 rounded-lg bg-bad/10 px-3 py-2 text-[13.5px] text-bad"><X size={15} />{err}</div>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save lead'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function ConvertModal({ lead, onClose, onDone }: { lead: ScoutLead | null; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState('agency');
  const [err, setErr] = useState<unknown>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!lead) return;
    setErr(null);
    try { await convertLead(lead.id, name || lead.author_name, kind); setName(''); onDone(); } catch (x) { setErr(x); }
  }
  return (
    <Modal open={!!lead} title="Make company + follow-up task" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p className="text-[13.5px] text-ink2">This adds the company to “Deals & companies” and puts a follow-up task on the Tasks page.</p>
        <div><Label>COMPANY NAME</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={lead?.author_name || 'Company'} /></div>
        <div><Label>WHAT KIND</Label>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="agency">Agency</option><option value="affiliate_network">Affiliate network</option>
            <option value="brand">Brand (advertiser)</option><option value="individual">Individual / publisher</option>
          </Select>
        </div>
        {err !== null && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit">Create</Button>
        </div>
      </form>
    </Modal>
  );
}
