import { todayIST } from '@/lib/dates';
import { statusLabel } from '@/lib/labels';
import PageTitle from '@/core/PageTitle';
import { useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/form';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { useAuth } from '@/core/auth';
import { fetchDeals } from '@/lib/core';
import { supabase } from '@/lib/supabase';
import { addAdjustment, confirmEntry, createProofSignedUrl, fetchEntries, rejectEntry, reportRevenue, type RevenueEntry, type RevenueStatus, findDuplicateEntry } from '@/lib/pulse';
import { useQuery } from '@/lib/useQuery';
import { inr } from '@/lib/format';

const STATUS_TONE: Record<RevenueStatus, 'warn' | 'ok' | 'bad'> = { reported: 'warn', confirmed: 'ok', rejected: 'bad' };

export default function RevenueEntries() {
  const { profile } = useAuth();
  const canReview = ['finance', 'lead', 'admin'].includes(profile?.role ?? 'member');
  const [status, setStatus] = useState<'all' | RevenueStatus>('all');
  const [reportOpen, setReportOpen] = useState(false);
  const [adjusting, setAdjusting] = useState<RevenueEntry | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const entries = useQuery(() => fetchEntries({ status }), [status]);
  const deals = useQuery(fetchDeals);

  async function refresh() { entries.refetch(); }
  async function review(entry: RevenueEntry, action: 'confirm' | 'reject') {
    setActionError(null);
    try {
      if (action === 'confirm') await confirmEntry(entry.id);
      else {
        const reason = window.prompt('Reason for rejecting this revenue report:');
        if (reason === null) return;
        await rejectEntry(entry.id, reason);
      }
      refresh();
    } catch (err) { setActionError(err); }
  }

  async function openProof(path: string) {
    try { const url = await createProofSignedUrl(path); window.open(url, '_blank', 'noopener,noreferrer'); }
    catch (err) { setActionError(err); }
  }

  return <div className="flex flex-col gap-3.5">
    <div className="flex flex-wrap items-end gap-3"><div><PageTitle to="/pulse/entries" /></div><div className="ml-auto"><Button onClick={() => setReportOpen(true)}>+ Add money received</Button></div></div>
    {actionError !== null && <ErrorBox error={actionError} />}
    <Card title="All entries" right={<Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="!w-32 !py-1"><option value="all">All</option><option value="reported">Waiting for check</option><option value="confirmed">Confirmed</option><option value="rejected">Rejected</option></Select>}>
      {entries.error !== null && <ErrorBox error={entries.error} />}
      {entries.loading && !entries.data ? <Empty>Loading revenue entries…</Empty> : (entries.data ?? []).length === 0 ? <Empty>No revenue entries found.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[850px] border-collapse"><thead><tr className="border-b border-line text-left text-[12.5px] font-semibold text-muted"><th className="pb-2 pr-3">Deal and date</th><th className="pb-2 pr-3">Amount</th><th className="pb-2 pr-3">Added by</th><th className="pb-2 pr-3">Proof</th><th className="pb-2 pr-3">Status</th><th className="pb-2">Actions</th></tr></thead><tbody className="text-[13px] text-ink2">{(entries.data ?? []).map((entry) => <tr key={entry.id} className="border-b border-line/60 last:border-0"><td className="py-2.5 pr-3"><div className="font-semibold text-navy">{entry.deal_label}</div><div className="mt-0.5 text-[11px] text-muted">{entry.entry_date}{entry.adjusts_entry_id ? ' · correction' : ''}</div>{entry.note && <div className="mt-1 max-w-xs text-[11.5px] text-muted">{entry.note}</div>}</td><td className="py-2.5 pr-3 font-semibold tabular-nums">{inr(Number(entry.amount))}</td><td className="py-2.5 pr-3">{entry.reporter_name}</td><td className="py-2.5 pr-3">{entry.proof_url ? <button className="font-semibold text-accent underline" onClick={() => openProof(entry.proof_url!)}>View proof</button> : '—'}</td><td className="py-2.5 pr-3"><Badge tone={STATUS_TONE[entry.status]}>{statusLabel(entry.status)}</Badge></td><td className="py-2.5"><div className="flex flex-wrap gap-1.5">{entry.status === 'reported' && canReview && entry.reported_by === profile?.id && <span className="text-[12px] text-muted">Needs another person to check</span>}{entry.status === 'reported' && canReview && entry.reported_by !== profile?.id && <><Button className="!px-2 !py-1" onClick={() => review(entry, 'confirm')}>Confirm</Button><Button variant="danger" className="!px-2 !py-1" onClick={() => review(entry, 'reject')}>Reject</Button></>}{entry.status === 'confirmed' && !entry.adjusts_entry_id && <Button variant="ghost" className="!px-2 !py-1" onClick={() => setAdjusting(entry)}>Fix mistake</Button>}</div></td></tr>)}</tbody></table></div>}
    </Card>
    <ReportModal open={reportOpen} deals={deals.data ?? []} onClose={() => setReportOpen(false)} onSaved={refresh} />
    <AdjustmentModal entry={adjusting} onClose={() => setAdjusting(null)} onSaved={refresh} />
  </div>;
}

function ReportModal({ open, deals, onClose, onSaved }: { open: boolean; deals: { id: string; brand_id: string; partner_id: string; status: string }[]; onClose: () => void; onSaved: () => void }) {
  const [dealId, setDealId] = useState('');
  const [entryDate, setEntryDate] = useState(todayIST());
  const [amount, setAmount] = useState('');
  const [proofFile, setProofFile] = useState<File | undefined>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [dupOk, setDupOk] = useState('');
  // Party names are fetched with the existing deals' foreign-key IDs.
  const [partyNames, setPartyNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let active = true;
    supabase.from('parties').select('id,name').then(({ data, error }) => {
      if (active && !error && data) setPartyNames(new Map(data.map((p) => [p.id, p.name])));
    });
    return () => { active = false; };
  }, []);
  const activeDeals = deals.filter((d) => d.status === 'live');
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const key = `${dealId}|${entryDate}|${Number(amount)}`;
      if (dupOk !== key && await findDuplicateEntry(dealId, entryDate, Number(amount))) {
        setDupOk(key);
        throw new Error(`This deal already has ${inr(Number(amount))} on ${entryDate}. Already added? If this is a second, separate payment, press Save again.`);
      }
      await reportRevenue({ dealId, entryDate, amount: Number(amount), proofFile, note });
      setDupOk('');
      setDealId(''); setAmount(''); setProofFile(undefined); setNote(''); onSaved(); onClose();
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  return <Modal open={open} title="Add money received" onClose={onClose}><form onSubmit={submit} className="flex flex-col gap-3">
    <div><Label>DEAL</Label><Select value={dealId} onChange={(e) => setDealId(e.target.value)} required><option value="">Select live deal</option>{activeDeals.map((d) => <option key={d.id} value={d.id}>{partyNames.get(d.brand_id) ?? 'Brand'} × {partyNames.get(d.partner_id) ?? 'Partner'}</option>)}</Select></div>
    <div className="grid grid-cols-2 gap-3"><div><Label>ENTRY DATE</Label><Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required /></div><div><Label>AMOUNT (₹)</Label><Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="e.g. 25000" /></div></div>
    <div><Label>PROOF (SCREENSHOT OR PDF, REQUIRED)</Label><Input type="file" accept="image/*,.pdf" onChange={(e) => setProofFile(e.target.files?.[0])} required /></div>
    <div><Label>NOTE</Label><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional context" /></div>
    {error !== null && <ErrorBox error={error} />}<Button type="submit" disabled={busy || !dealId || !proofFile}>{busy ? 'Submitting…' : 'Save'}</Button>
  </form></Modal>;
}

function AdjustmentModal({ entry, onClose, onSaved }: { entry: RevenueEntry | null; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function submit(e: FormEvent) {
    e.preventDefault(); if (!entry) return; setBusy(true); setError(null);
    try { await addAdjustment(entry.id, Number(amount), note); setAmount(''); setNote(''); onSaved(); onClose(); }
    catch (err) { setError(err); } finally { setBusy(false); }
  }
  return <Modal open={!!entry} title="Fix a mistake" onClose={onClose}><form onSubmit={submit} className="flex flex-col gap-3">
    <p className="text-[12.5px] text-muted">Original: {entry?.deal_label} · {inr(entry ? Number(entry.amount) : 0)}. Entries are never edited. Instead, add a correction: use a minus amount if too much was entered (e.g. -5000), or a plus amount if something was missed.</p>
    <div><Label>CORRECTION AMOUNT (₹)</Label><Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="e.g. -5000" /></div>
    <div><Label>REASON</Label><Input value={note} onChange={(e) => setNote(e.target.value)} required placeholder="Explain the correction" /></div>
    {error !== null && <ErrorBox error={error} />}<Button type="submit" disabled={busy || !amount || Number(amount) === 0 || !note.trim()}>{busy ? 'Saving…' : 'Save correction'}</Button>
  </form></Modal>;
}
