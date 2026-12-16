import PageTitle from '@/core/PageTitle';
import { useMemo, useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { Download, Eye, Mail, Search, Send } from 'lucide-react';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/form';
import { useAuth } from '@/core/auth';
import { useQuery } from '@/lib/useQuery';
import { inr } from '@/lib/format';
import {
  downloadText, EMAIL_TEMPLATES, exportRows, fetchAllDestinations, fetchSchedules, fetchStreamsLite, requestSend, rowsToCsv, saveSchedule,
  type Destination, type EmailSchedule, type ExportRow, type StreamLite,
} from '@/lib/reporting';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const today = () => new Date();
const daysAgo = (n: number) => { const d = today(); d.setDate(d.getDate() - n); return iso(d); };
const monthStart = () => { const d = today(); return iso(new Date(d.getFullYear(), d.getMonth(), 1)); };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FREQ = { daily: 'Every day', weekly: 'Every week', monthly: 'Every month' } as const;

export default function Reports() {
  const streams = useQuery(fetchStreamsLite);
  const dests = useQuery(fetchAllDestinations);
  const schedules = useQuery(fetchSchedules);
  const [sending, setSending] = useState('');
  const [sendErr, setSendErr] = useState<unknown>(null);
  const [q, setQ] = useState('');
  const [view, setView] = useState<{ d: Destination; s: StreamLite } | null>(null);
  const [mail, setMail] = useState<{ d: Destination; s: StreamLite } | null>(null);
  const [onlyMail, setOnlyMail] = useState(false);

  const streamOf = (id: string) => (streams.data ?? []).find((s) => s.id === id);
  const schedOf = (id: string) => (schedules.data ?? []).find((e) => e.destination_id === id);
  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return (dests.data ?? [])
      .map((d) => ({ d, s: streamOf(d.stream_id)! }))
      .filter(({ d, s }) => s && (!ql || `${d.partner_name} ${s.client_name} ${s.sub_account}`.toLowerCase().includes(ql)))
      .filter(({ d }) => !onlyMail || schedOf(d.id)?.active)
      .sort((a, b) => `${a.s.client_name}${a.s.sub_account}${a.d.partner_name}`.localeCompare(`${b.s.client_name}${b.s.sub_account}${b.d.partner_name}`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dests.data, streams.data, schedules.data, q, onlyMail]);
  const on = (schedules.data ?? []).filter((e) => e.active).length;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle to="/reporting/reports" />
      {(dests.error ?? schedules.error) != null && <ErrorBox error={dests.error ?? schedules.error} />}

      <Card title="Partner reports" right={`${list.length} reports · ${on} with email on`}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-72">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search partner or client…" className="pl-9" />
          </div>
          <label className="flex items-center gap-2 text-[13.5px] text-ink2">
            <input type="checkbox" checked={onlyMail} onChange={(e) => setOnlyMail(e.target.checked)} /> Only reports with email on
          </label>
        </div>

        {sendErr !== null && <div className="mb-3"><ErrorBox error={sendErr} /></div>}
        {dests.loading ? <Empty>Loading…</Empty> : list.length === 0 ? <Empty>No reports yet. Add a partner to an account first.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line text-[12.5px] font-semibold text-muted">
                  <th className="pb-2 pr-3">Report (demand → supply)</th><th className="pb-2 pr-3">Email</th>
                  <th className="pb-2 pr-3">Last sent</th><th className="pb-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map(({ d, s }) => {
                  const e = schedOf(d.id);
                  return (
                    <tr key={d.id} className={clsx('border-b border-line text-[14px] last:border-0', !d.active && 'opacity-60')}>
                      <td className="py-2.5 pr-3">
                        <span className="font-semibold text-navy">{s.client_name} · {s.sub_account}</span>
                        <span className="text-muted"> → </span>
                        <span className="font-semibold text-navy">{d.partner_name}</span>
                        {!s.live && <span className="ml-2 text-[12px] text-warn">account off</span>}
                      </td>
                      <td className="py-2.5 pr-3 text-[13px]">
                        {e?.active
                          ? <><Badge tone="ok">{FREQ[e.frequency]}</Badge> <span className="text-ink2">{e.recipients.join(', ')}</span></>
                          : <span className="text-muted">off</span>}
                      </td>
                      <td className="py-2.5 pr-3 text-[13px] text-ink2">
                        {e?.send_now_at ? <span className="font-semibold text-warn">Sending…</span>
                          : e?.last_error ? <span className="text-bad">failed: {e.last_error}</span>
                          : e?.last_sent_at ? <>{e.last_period} <span className="text-muted">· {new Date(e.last_sent_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></> : '—'}
                      </td>
                      <td className="whitespace-nowrap py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button variant="ghost" className="!px-2.5 !py-1.5 !text-[13px]" onClick={() => setView({ d, s })}><Eye size={14} /> View CSV</Button>
                          <Button variant="ghost" className="!px-2.5 !py-1.5 !text-[13px]" onClick={() => setMail({ d, s })}><Mail size={14} /> Email</Button>
                          <Button className="!px-2.5 !py-1.5 !text-[13px]" disabled={!e || !e.recipients.length || !!e.send_now_at || sending === e.id}
                            title={!e || !e.recipients.length ? 'Set up the email first' : 'Email this report now'}
                            onClick={async () => {
                              if (!e) return; setSending(e.id); setSendErr(null);
                              try {
                                await requestSend(e.id); schedules.refetch();
                                [6000, 15000, 40000].forEach((ms) => setTimeout(() => schedules.refetch(), ms));
                              } catch (x) { setSendErr(x); } finally { setSending(''); }
                            }}>
                            <Send size={14} /> Send now
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-[12.5px] text-muted">
          Emails go out from the company Google account through Apps Script (<code>integrations/apps-script/send_parivestra_reports.gs</code>), one script per account, checked every hour.
        </p>
      </Card>

      <CsvModal sel={view} onClose={() => setView(null)} />
      <EmailModal sel={mail} existing={mail ? schedOf(mail.d.id) : undefined} onClose={() => setMail(null)} onSaved={() => { setMail(null); schedules.refetch(); }} />
    </div>
  );
}

function CsvModal({ sel, onClose }: { sel: { d: Destination; s: StreamLite } | null; onClose: () => void }) {
  const [from, setFrom] = useState(daysAgo(1));
  const [to, setTo] = useState(daysAgo(1));
  const [rows, setRows] = useState<ExportRow[] | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  if (!sel) return null;
  const name = `${sel.d.partner_name}_${sel.s.client_name}_${sel.s.sub_account}_${from}_to_${to}`.replace(/[^A-Za-z0-9_-]+/g, '_') + '.csv';
  async function load(f = from, t = to) {
    setBusy(true); setErr(null);
    try { setRows(await exportRows(sel!.d.id, f, t)); } catch (x) { setErr(x); } finally { setBusy(false); }
  }
  const quick = (f: string, t: string) => { setFrom(f); setTo(t); void load(f, t); };
  const sum = (k: 'orders' | 'partner_commission') => (rows ?? []).reduce((a, r) => a + Number(r[k]), 0);
  return (
    <Modal open title={`${sel.s.client_name} · ${sel.s.sub_account} → ${sel.d.partner_name}`} onClose={() => { setRows(null); onClose(); }}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-1.5">
          <Button variant="ghost" className="!py-1.5 !text-[13px]" onClick={() => quick(daysAgo(1), daysAgo(1))}>Yesterday</Button>
          <Button variant="ghost" className="!py-1.5 !text-[13px]" onClick={() => quick(iso(today()), iso(today()))}>Today</Button>
          <Button variant="ghost" className="!py-1.5 !text-[13px]" onClick={() => quick(daysAgo(7), daysAgo(1))}>Last 7 days</Button>
          <Button variant="ghost" className="!py-1.5 !text-[13px]" onClick={() => quick(monthStart(), iso(today()))}>This month</Button>
        </div>
        <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <div><Label>FROM</Label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><Label>TO</Label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <Button onClick={() => load()} disabled={busy}>{busy ? '…' : 'Show'}</Button>
        </div>
        {err !== null && <ErrorBox error={err} />}
        {rows && (
          <>
            <div className="text-[13.5px] text-ink2">{rows.length} rows · {sum('orders')} orders · partner commission <b className="text-navy">{inr(sum('partner_commission'))}</b></div>
            <div className="max-h-72 overflow-auto rounded-xl border border-line">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead className="sticky top-0 bg-soft text-muted"><tr><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">PID / ID</th><th className="px-2 py-1.5 text-right">Orders</th><th className="px-2 py-1.5 text-right">Order value</th><th className="px-2 py-1.5 text-right">Commission</th></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="px-2 py-1">{r.row_date}</td><td className="px-2 py-1">{r.identifier}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{r.orders}</td><td className="px-2 py-1 text-right tabular-nums">{inr(r.sales)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{inr(r.partner_commission)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && <Empty>No rows for these dates.</Empty>}
            </div>
            <Button onClick={() => downloadText(name, rowsToCsv(rows))} disabled={rows.length === 0}><Download size={16} /> Download CSV</Button>
          </>
        )}
      </div>
    </Modal>
  );
}

const splitMails = (t: string) => t.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

function EmailModal({ sel, existing, onClose, onSaved }: {
  sel: { d: Destination; s: StreamLite } | null; existing?: EmailSchedule; onClose: () => void; onSaved: () => void;
}) {
  const { profile } = useAuth();
  const isLeadOrAdmin = !!profile; // you only see accounts you have access to (admin: all), so you can update them
  const [f, setF] = useState<Record<string, string | boolean>>({});
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  if (sel && loadedFor !== sel.d.id) {
    setLoadedFor(sel.d.id);
    setErr(null);
    const tpl = EMAIL_TEMPLATES[sel.s.pipeline_type === 3 ? 'appsflyer' : 'delivery'];
    setF({
      sender: existing?.sender_name ?? tpl.sender,
      to: existing?.recipients.join(', ') ?? '', cc: existing?.cc.join(', ') ?? '',
      frequency: existing?.frequency ?? 'daily', hour: String(existing?.send_hour ?? 10),
      weekday: String(existing?.weekday ?? 1), monthDay: String(existing?.month_day ?? 1),
      subject: existing?.subject ?? tpl.subject,
      body: existing?.body ?? tpl.body,
      csv: existing?.attach_csv ?? true, active: existing?.active ?? true,
    });
  }
  if (!sel) return null;
  const set = (k: string, v: string | boolean) => setF({ ...f, [k]: v });
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const to = splitMails(String(f.to));
    if (f.active && to.length === 0) { setErr(new Error('Add at least one email address.')); return; }
    try {
      await saveSchedule({
        destination_id: sel!.d.id, recipients: to, cc: splitMails(String(f.cc)),
        frequency: f.frequency as EmailSchedule['frequency'], send_hour: Number(f.hour), weekday: Number(f.weekday), month_day: Number(f.monthDay),
        subject: String(f.subject), body: String(f.body), attach_csv: Boolean(f.csv), active: Boolean(f.active),
        sender_name: String(f.sender).trim() || 'Parivestra delivery team',
      });
      setLoadedFor(null);
      onSaved();
    } catch (x) { setErr(x); }
  }
  const close = () => { setLoadedFor(null); onClose(); };
  return (
    <Modal open title={`Email automation · ${sel.d.partner_name}`} onClose={close}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p className="text-[13.5px] text-ink2">{sel.s.client_name} · {sel.s.sub_account} → {sel.d.partner_name}</p>
        <label className="flex items-center gap-2 text-[14px] font-semibold text-navy">
          <input type="checkbox" checked={Boolean(f.active)} onChange={(e) => set('active', e.target.checked)} /> Send this report automatically (daily by default, from the hourly runner)
        </label>
        <div><Label>SEND TO (COMMA SEPARATED)</Label><Input value={String(f.to)} onChange={(e) => set('to', e.target.value)} placeholder="ops@partner.com, reports@partner.com" /></div>
        <div><Label>CC (OPTIONAL)</Label><Input value={String(f.cc)} onChange={(e) => set('cc', e.target.value)} placeholder="krishna@parivestra.com" /></div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <Label>HOW OFTEN</Label>
            <Select value={String(f.frequency)} onChange={(e) => set('frequency', e.target.value)}>
              <option value="daily">Every day (recommended)</option><option value="weekly">Every week</option>
            </Select>
          </div>
          {f.frequency === 'weekly' && (
            <div><Label>ON</Label><Select value={String(f.weekday)} onChange={(e) => set('weekday', e.target.value)}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></div>
          )}
          {f.frequency === 'monthly' && (
            <div><Label>ON DAY</Label><Select value={String(f.monthDay)} onChange={(e) => set('monthDay', e.target.value)}>{Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</Select></div>
          )}
          <div>
            <Label>AT (IST)</Label>
            <Select value={String(f.hour)} onChange={(e) => set('hour', e.target.value)}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${h % 12 || 12}:00 ${h < 12 ? 'am' : 'pm'}`}</option>)}
            </Select>
          </div>
        </div>
        <p className="text-[12.5px] text-muted">Every day = yesterday’s data · every week = the last 7 days · every month = last month.</p>
        <div>
          <Label>TEMPLATE</Label>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(EMAIL_TEMPLATES) as (keyof typeof EMAIL_TEMPLATES)[]).map((k) => (
              <Button key={k} type="button" variant="ghost" className="!py-1.5 !text-[13px]"
                onClick={() => setF({ ...f, sender: EMAIL_TEMPLATES[k].sender, subject: EMAIL_TEMPLATES[k].subject, body: EMAIL_TEMPLATES[k].body })}>
                {EMAIL_TEMPLATES[k].label}
              </Button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><Label>SENDER NAME</Label><Input value={String(f.sender)} onChange={(e) => set('sender', e.target.value)} /></div>
          <div><Label>SUBJECT</Label><Input value={String(f.subject)} onChange={(e) => set('subject', e.target.value)} /></div>
        </div>
        <div>
          <Label>MESSAGE</Label>
          <textarea rows={7} value={String(f.body)} onChange={(e) => set('body', e.target.value)}
            className="w-full rounded-lg border border-fieldline bg-surface px-3 py-2.5 text-[14px] outline-none focus:border-accent" />
          <p className="mt-1 text-[12px] text-muted">Fills in automatically: {'{partner} {client} {sub_account} {period} {orders} {sales} {commission}'}. Templates are the ones vendors get today.</p>
        </div>
        <label className="flex items-center gap-2 text-[13.5px] text-ink2">
          <input type="checkbox" checked={Boolean(f.csv)} onChange={(e) => set('csv', e.target.checked)} /> Attach the CSV
        </label>
        {err !== null && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
          <Button type="submit" disabled={!isLeadOrAdmin}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
