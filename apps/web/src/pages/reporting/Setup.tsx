import PageTitle from '@/core/PageTitle';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowRight, CheckCircle2, Clock, ExternalLink, KeyRound, LogIn, Pencil, Play, Plus, Trash2, Upload, XCircle } from 'lucide-react';
import { Card, Empty, ErrorBox } from '@/components/ui';
import { Button, Input, Label, Modal, Select } from '@/components/form';
import { useAuth } from '@/core/auth';
import { useQuery } from '@/lib/useQuery';
import { fetchActors } from '@/lib/core';
import { inr } from '@/lib/format';
import {
  fetchDashClients, type DashClient,
  changeCommission, EMAIL_TEMPLATES, fetchSchedules, saveSchedule, type EmailSchedule, deleteVendor, fetchSetupClients, fetchSetupVendors, fetchStreamMembers, hourLabel, mailNowUrl, requestFetch, requestRun, runnerKey, setSalesPct, saveClient, setMailNowUrl, saveVendor, setStreamMembers, SHEET_PRESETS,
  type ColumnMap, type SetupClient, type SetupVendor,
} from '@/lib/reporting';
import { Switch } from './Switch';
import UploadModal from './UploadModal';

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';

function Status({ status, at, error, rows }: { status: string; at: string | null; error?: string; rows?: number | null }) {
  if (!status) return <span className="inline-flex items-center gap-1 text-[12.5px] text-muted"><Clock size={14} /> Not run yet</span>;
  if (status === 'ok') return (
    <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-ok">
      <CheckCircle2 size={14} /> {when(at)}{rows != null ? ` · ${rows} rows` : ''}
    </span>
  );
  return <span title={error} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-bad"><XCircle size={14} /> {error || 'Failed'}</span>;
}

/** Status of the portal helper for one account: is the helper PC on, and what did the last "Fetch now" do. */
function FetchLine({ c }: { c: SetupClient }) {
  const seen = c.helper_seen_at ? Date.now() - new Date(c.helper_seen_at).getTime() : Infinity;
  const online = seen < 5 * 60 * 1000;
  const st = c.fetch_status ?? '';
  const tone = st === 'ok' ? 'text-ok' : st === 'error' ? 'text-bad' : st === 'need_login' ? 'text-warn' : 'text-ink2';
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-canvas px-3 py-2 text-[13px]">
      <span className={clsx('inline-flex items-center gap-1.5 font-semibold', online ? 'text-ok' : 'text-warn')}>
        <span className={clsx('h-2 w-2 rounded-full', online ? 'bg-ok' : 'bg-warn')} />
        {online ? 'Helper PC is on' : 'Helper PC is off'}
      </span>
      {!online && <span className="text-muted">Start it: <code className="font-mono">node helper.js listen</code> (or run_helper.bat), then press Fetch now.</span>}
      {st === 'requested' && <span className="text-ink2">Waiting for the helper PC to pick it up…</span>}
      {st === 'running' && <span className="text-ink2">Fetching… {c.fetch_msg}</span>}
      {st === 'need_login' && <span className="font-semibold text-warn">Captcha needed: go to the helper PC, solve it and click Login.</span>}
      {(st === 'ok' || st === 'error') && <span className={clsx('font-medium', tone)}>{st === 'ok' ? '✓' : '✕'} {c.fetch_msg}{c.fetch_at ? ` · ${when(c.fetch_at)}` : ''}</span>}
    </div>
  );
}

/** Upload / portal-helper account: vendors get a Google Sheet, prices are settled at month end. */
const isUp = (c: SetupClient) => c.source_label === 'upload';
const shortUrl = (u: string) => (u.includes('docs.google.com') ? 'Google Sheet' : u.replace(/^https?:\/\//, '').slice(0, 28));

export default function Setup() {
  const { profile, isAdmin } = useAuth();
  const isLeadOrAdmin = !!profile; // members only see the accounts an admin gave them, and can update those
  const members = useQuery(fetchStreamMembers);
  const people = useQuery(fetchActors);
  const clients = useQuery(fetchSetupClients);
  const dash = useQuery(fetchDashClients);
  const vendors = useQuery(fetchSetupVendors);
  const [editClient, setEditClient] = useState<SetupClient | 'new' | null>(null);
  const [editVendor, setEditVendor] = useState<{ client: SetupClient; vendor: SetupVendor | null } | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [saved, setSaved] = useState('');
  const [running, setRunning] = useState<Record<string, string>>({});
  const [uploadFor, setUploadFor] = useState<SetupClient | null>(null);
  const [uploadMsg, setUploadMsg] = useState('');
  const [datesFor, setDatesFor] = useState<SetupClient | null>(null);
  const schedules = useQuery(fetchSchedules);
  const mailOf = (vendorId: string) => (schedules.data ?? []).find((e) => e.destination_id === vendorId);
  async function runNow(c: SetupClient) {
    if (c.af_app_id) { setDatesFor(c); return; }      // AppsFlyer: pick the dates first
    await startRun(c);
  }
  async function startRun(c: SetupClient, dates?: { from: string; to: string; email: boolean }) {
    setErr(null);
    try {
      const how = await requestRun(c.id, dates);
      setRunning((r) => ({ ...r, [c.id]: how === 'instant' ? 'Running… (about 1 minute)' : 'Queued, runs within 5 minutes' }));
      [20000, 45000, 90000, 180000].forEach((ms) => setTimeout(() => { clients.refetch(); dash.refetch(); }, ms));
      setTimeout(() => setRunning((r) => { const n = { ...r }; delete n[c.id]; return n; }), 180000);
    } catch (x) { setErr(x); }
  }

  async function fetchNow(c: SetupClient) {
    setErr(null);
    try { await requestFetch(c.id); clients.refetch(); } catch (x) { setErr(x); }
  }
  // while a "Fetch now" is in progress, look again every 5 seconds so the status line follows the helper
  const fetching = (clients.data ?? []).some((c) => ['requested', 'running', 'need_login'].includes(c.fetch_status ?? ''));
  useEffect(() => {
    if (!fetching) return;
    const t = setInterval(() => { clients.refetch(); }, 5000);
    return () => clearInterval(t);
  }, [fetching]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => { clients.refetch(); vendors.refetch(); members.refetch(); schedules.refetch(); };
  const act = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); refresh(); } catch (x) { setErr(x); } };

  // a client counts as linked once its sheet tab is saved here (older rows only had a dashboard link)
  const list = (clients.data ?? []).filter((c) => c.source_tab || c.af_app_id || c.email_query || c.portal_key || c.source_label === 'upload' || (vendors.data ?? []).some((v) => v.stream_id === c.id && v.dest_sheet_url))
    .sort((a, b) => Number(b.live) - Number(a.live));
  const rest = (clients.data ?? []).filter((c) => !list.includes(c));

  return (
    <div className="flex flex-col gap-4">
      <PageTitle to="/reporting/setup" />
      {(err ?? clients.error ?? vendors.error) != null && <ErrorBox error={err ?? clients.error ?? vendors.error} />}
      {uploadMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-ok/30 bg-ok/10 px-4 py-2.5 text-[13.5px] font-semibold text-ok">
          <CheckCircle2 size={16} /> Uploaded · {uploadMsg}
          <button className="ml-auto text-[12.5px] font-semibold text-ok/80" onClick={() => setUploadMsg('')}>Close</button>
        </div>
      )}
      {saved && (
        <div className="flex items-center gap-2 rounded-xl border border-ok/30 bg-ok/10 px-4 py-2.5 text-[14px] font-semibold text-ok">
          <CheckCircle2 size={16} /> Saved: {saved}
          <button className="ml-auto text-[12.5px] font-semibold text-ok/80" onClick={() => setSaved('')}>Close</button>
        </div>
      )}

      {/* how it works */}
      <section className="rounded-2xl border border-accent/25 bg-accent/5 p-4">
        <div className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold text-navy">
          <span className="rounded-lg bg-surface px-2.5 py-1 shadow-sm">Client sheet</span>
          <ArrowRight size={16} className="text-muted" />
          <span className="rounded-lg bg-surface px-2.5 py-1 shadow-sm">Filter by vendor’s unique ID</span>
          <ArrowRight size={16} className="text-muted" />
          <span className="rounded-lg bg-surface px-2.5 py-1 shadow-sm">Vendor’s commission %</span>
          <ArrowRight size={16} className="text-muted" />
          <span className="rounded-lg bg-surface px-2.5 py-1 shadow-sm">Vendor sheet</span>
        </div>
        <p className="mt-2 text-[13.5px] text-ink2">
          Runs <b>by itself every day</b>, each account at its own time. Nothing to download or upload. Add a client once, add its vendors,
          and the data flows. The dashboard, Master view and the Brain fill up from the same run.
          New here? Read the <Link to="/reporting/guide" className="font-semibold text-accent">Guide (Type 1–4)</Link>.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {isAdmin && <Button onClick={() => setEditClient('new')}><Plus size={16} /> Add client sheet</Button>}
          {isAdmin && <Button variant="ghost" onClick={() => setShowKey(true)}><KeyRound size={15} /> Runner key</Button>}
        </div>
      </section>

      {clients.loading ? <Empty>Loading…</Empty> : list.length === 0 && (
        <Empty>{isAdmin ? 'No client sheet linked yet. Click “Add client sheet”, or edit one of the accounts below.'
          : (clients.data ?? []).length === 0 ? 'No account is given to you yet. Ask an admin to add you to your accounts.' : 'Your accounts have no client sheet linked yet.'}</Empty>
      )}

      {list.map((c) => {
        const vs = (vendors.data ?? []).filter((v) => v.stream_id === c.id);
        return (
          <Card key={c.id}>
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-[17px] font-bold tracking-tight">{c.client_name}{c.sub_account ? ` · ${c.sub_account}` : ''}</h2>
                  <Switch on={c.live} disabled={!isLeadOrAdmin} onChange={() => act(() => saveClient(c.id, { live: !c.live }))} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink2">
                  {c.af_app_id
                    ? <span>AppsFlyer app <b className="font-mono">{c.af_app_id}</b>{c.af_report_type === 'raw' ? ' · raw report' : c.af_report_type === 'p360' ? ' · P360 report' : ' · aggregated report'} · event{c.af_events.length > 1 ? 's' : ''}: <b>{c.af_events.join(', ') || 'all'}</b>{Number(c.af_rate ?? 0) > 0 && <> · <b>₹{Number(c.af_rate)}</b> per event</>}{c.af_campaigns && c.af_campaigns !== 'ALL' ? <> · campaign: <b>{c.af_campaigns}</b></> : null}</span>
                    : c.source_label === 'upload'
                    ? <span>Data by <b>Upload file</b> / portal helper{c.sales_commission_pct != null && <> · commission = <b>{Number(c.sales_commission_pct)}% of sales</b></>}{c.column_map?.filter_col ? <> · only rows where <b>{c.column_map.filter_col} = {c.column_map.filter_val}</b></> : null}</span>
                    : c.email_query
                    ? <span>Report by email · Gmail search <b className="font-mono">{c.email_query}</b>{c.af_rate != null && <> · <b>₹{Number(c.af_rate)}</b> per row</>}</span>
                    : c.source_url
                    ? <a href={c.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-accent">{shortUrl(c.source_url)} <ExternalLink size={12} /></a>
                    : <span className="text-warn">No client sheet link</span>}
                  {c.source_tab && !c.af_app_id && <span>Tab: <b>{c.source_tab}</b></span>}
                  {!c.af_app_id && <span>Client gives us <b>{Number(c.client_share_pct)}%</b></span>}
                  <span>Runs daily at <b>{hourLabel(c.run_hour ?? 9)}</b></span>
                  {isAdmin && <span>Who can see: <b>{(members.data ?? []).filter((m) => m.stream_id === c.id).map((m) => m.display_name).join(', ') || 'admins only'}</b></span>}
                  <Status status={c.last_run_status} at={c.last_run_at} error={c.last_run_error} />
                </div>
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                {running[c.id] && <span className="text-[12.5px] font-semibold text-warn">{running[c.id]}</span>}
                <Button variant="ghost" className="!py-1.5" disabled={!isLeadOrAdmin || !c.live || !!running[c.id]}
                  title={!c.live ? 'Switch the account on first' : isUp(c) ? 'Write the vendors’ Google Sheets again' : 'Run this account now (no need to open Apps Script)'}
                  onClick={() => runNow(c)}><Play size={14} /> {isUp(c) ? 'Update sheets' : 'Run now'}</Button>
                {c.portal_key && (
                  <Button className="!py-1.5" disabled={!isLeadOrAdmin || ['requested', 'running', 'need_login'].includes(c.fetch_status ?? '')}
                    title="Opens the portal on the helper PC. If the login expired, solve the captcha there."
                    onClick={() => fetchNow(c)}><LogIn size={14} /> Fetch now</Button>
                )}
                <Button variant="ghost" className="!py-1.5" disabled={!isLeadOrAdmin} title="Excel or CSV: client's daily report (WhatsApp) or a portal export"
                  onClick={() => { setUploadMsg(''); setUploadFor(c); }}><Upload size={14} /> Upload file</Button>
                <Button variant="ghost" className="!py-1.5" disabled={!isLeadOrAdmin} onClick={() => setEditClient(c)}><Pencil size={14} /> Edit</Button>
                <Button className="!py-1.5" disabled={!isLeadOrAdmin} onClick={() => setEditVendor({ client: c, vendor: null })}><Plus size={15} /> Add vendor</Button>
              </div>
            </div>

            {c.portal_key && <FetchLine c={c} />}
            {(isUp(c) ? Number((dash.data ?? []).find((x) => x.stream_id === c.id)?.gross_month ?? 0) > 0 : !c.af_app_id || Number(c.af_rate ?? 0) > 0) && <MoneyStrip d={(dash.data ?? []).find((x) => x.stream_id === c.id)} clientOnly={!!c.af_app_id} />}

            {vs.length === 0 ? <div className="mt-3"><Empty>No vendors yet.</Empty></div> : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[720px] text-[13.5px]">
                  <thead>
                    <tr className="border-b border-line text-left text-[12px] font-semibold uppercase tracking-wide text-muted">
                      <th className="py-2 pr-3">Vendor</th><th className="py-2 pr-3">Unique IDs</th>
                      <th className="py-2 pr-3">{c.af_app_id ? 'Campaign filter' : 'Vendor gets'}</th><th className="py-2 pr-3">Sends to</th>
                      <th className="py-2 pr-3">Last run</th><th className="py-2 pr-3">On</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {vs.map((v) => (
                      <tr key={v.id} className={clsx('border-b border-line/60 align-top', !v.active && 'opacity-50')}>
                        <td className="py-2.5 pr-3 font-semibold">{v.partner_name}</td>
                        <td className="py-2.5 pr-3">
                          <div className="flex max-w-[220px] items-center gap-1.5" title={v.identifiers.join('\n')}>
                            {v.identifiers[0] && <span className="max-w-[140px] truncate rounded bg-soft px-1.5 py-0.5 font-mono text-[11.5px]">{v.identifiers[0]}</span>}
                            {v.identifiers.length > 1 && <span className="whitespace-nowrap text-[11.5px] text-muted">{v.identifiers.length} IDs</span>}
                          </div>
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-3">
                          {c.af_app_id ? (v.campaigns || <span className="text-muted">All campaigns</span>) : isUp(c) && v.pass_pct == null ? <span className="text-muted">At month end</span> : v.pass_pct == null ? <span className="text-warn">% not set</span> : <><b>{Number(v.pass_pct)}%</b> <span className="text-muted">{v.pct_basis === 'sales' ? 'of order value' : 'of our share'}</span></>}
                        </td>
                        <td className="py-2.5 pr-3">
                          {v.dest_sheet_url && !c.af_app_id && <a href={v.dest_sheet_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-accent">Sheet · {v.dest_tab} <ExternalLink size={12} /></a>}
                          {mailOf(v.id)?.active && mailOf(v.id)!.recipients.length > 0
                            ? <span className="block max-w-[220px] truncate" title={mailOf(v.id)!.recipients.join(', ')}>Email · {mailOf(v.id)!.recipients.join(', ')}</span>
                            : v.sheet_auto && !v.dest_sheet_url && isUp(c) ? <span className="text-muted">Google Sheet is being created…</span>
                            : (c.af_app_id || !v.dest_sheet_url) && <span className="text-warn">No email added</span>}
                          {mailOf(v.id)?.last_error && <span className="block max-w-[220px] text-[12px] text-bad">{mailOf(v.id)!.last_error}</span>}
                        </td>
                        <td className="py-2.5 pr-3">{c.af_app_id || !v.dest_sheet_url ? (mailOf(v.id)?.last_sent_at ? <span className="text-[12.5px] text-ok">Sent {when(mailOf(v.id)!.last_sent_at!)}</span> : '—') : v.dest_sheet_url ? <Status status={v.last_status} at={v.last_delivered_at} error={v.last_error} rows={v.last_rows} /> : '—'}</td>
                        <td className="py-2.5 pr-3"><Switch on={v.active} disabled={!isLeadOrAdmin} onChange={() => act(() => saveVendor(v.id, { active: !v.active }))} /></td>
                        <td className="py-2.5 text-right">
                          {isLeadOrAdmin && <button className="text-[12.5px] font-semibold text-accent" onClick={() => setEditVendor({ client: c, vendor: v })}>Edit</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        );
      })}

      {rest.length > 0 && (
        <Card title="Accounts not set up yet: click one to set it up">
          <div className="flex flex-wrap gap-2">
            {rest.map((c) => (
              <button key={c.id} disabled={!isLeadOrAdmin} onClick={() => setEditClient(c)}
                className="rounded-lg border border-line px-3 py-1.5 text-[13.5px] font-medium hover:bg-canvas disabled:opacity-60">
                {c.client_name}{c.sub_account ? ` · ${c.sub_account}` : ''} <span className="text-accent">+ set up</span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-[12.5px] text-muted">
            Older tools (manual CSV, per-account page) are still under <Link to="/reporting" className="text-accent">Dashboard</Link>.
          </p>
        </Card>
      )}

      {editClient && <ClientModal isAdmin={isAdmin} people={(people.data ?? []).filter((a) => a.kind === 'person')} access={(members.data ?? []).filter((m) => editClient !== 'new' && m.stream_id === editClient.id).map((m) => m.actor_id)} client={editClient === 'new' ? null : editClient} onClose={() => setEditClient(null)} onSaved={(n) => { setEditClient(null); setSaved(n); refresh(); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
      {editVendor && <VendorModal client={editVendor.client} vendor={editVendor.vendor} mail={editVendor.vendor ? mailOf(editVendor.vendor.id) : undefined} onClose={() => setEditVendor(null)} onSaved={(n) => { setEditVendor(null); setSaved(n); refresh(); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
      {datesFor && <DatesModal client={datesFor} onClose={() => setDatesFor(null)} onRun={(d) => { const c = datesFor; setDatesFor(null); startRun(c, d); }} />}
      {showKey && <KeyModal onClose={() => setShowKey(false)} />}
      {uploadFor && <UploadModal open streamId={uploadFor.id} title={`${uploadFor.client_name}${uploadFor.sub_account ? ` · ${uploadFor.sub_account}` : ''}`}
        savedMap={uploadFor.column_map ?? {}} savedRate={uploadFor.af_rate} vendors={(vendors.data ?? []).filter((v) => v.stream_id === uploadFor.id)} onClose={() => setUploadFor(null)}
        onDone={(r) => { const n = uploadFor; setUploadFor(null); refresh(); dash.refetch();
          setUploadMsg(`${n.client_name}${n.sub_account ? ` · ${n.sub_account}` : ''}: ${r.rows_new} new rows loaded, ${r.rows_duplicate} already there${r.rows_unmapped ? `, ${r.rows_unmapped} without a vendor` : ''}${r.rows_bad ? `, ${r.rows_bad} unreadable` : ''}.`);
          window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

const SHEET_URL = /^https:\/\/docs\.google\.com\/spreadsheets\/d\//;

function Field({ label, hint, required, missing, missingText, children }: { label: string; hint?: string; required?: boolean; missing?: boolean; missingText?: string; children: ReactNode }) {
  return (
    <div>
      <Label>{label}{required && <span className="text-bad"> *</span>}</Label>
      <div className={clsx(missing && '[&_input]:!border-bad [&_input]:!bg-bad/5')}>{children}</div>
      {missing ? <p className="mt-1 text-[12px] font-medium text-bad">{missingText ?? 'Fill this in'}</p>
        : hint ? <p className="mt-1 text-[12px] text-muted">{hint}</p> : null}
    </div>
  );
}

function ClientModal({ client, onClose, onSaved, isAdmin, people, access }: {
  client: SetupClient | null; onClose: () => void; onSaved: (name: string) => void;
  isAdmin: boolean; people: { id: string; display_name: string }[]; access: string[];
}) {
  const [runHour, setRunHour] = useState(client?.run_hour ?? 9);
  const [source, setSource] = useState<'sheet' | 'email' | 'upload' | 'af'>(client?.af_app_id || client?.pipeline_type === 3 ? 'af' : client?.email_query ? 'email' : client?.source_label === 'upload' ? 'upload' : 'sheet');
  const [mail, setMail] = useState({ query: client?.email_query ?? '', rate: client?.email_query && client.af_rate != null ? String(Number(client.af_rate)) : '' });
  const [af, setAf] = useState({
    app: client?.af_app_id ?? '', events: (client?.af_events ?? []).join(', '), campaigns: client?.af_campaigns || 'ALL',
    reattr: client?.af_reattr ?? false, countBy: client?.af_count_by ?? 'event_counter',
    rate: client?.af_rate == null ? '' : String(Number(client.af_rate)), sales: client?.af_sales_rate == null ? '' : String(Number(client.af_sales_rate)),
    type: (client?.af_report_type ?? 'aggregated') as 'aggregated' | 'raw' | 'p360',
  });
  const isAf = source === 'af';
  const isMail = source === 'email';
  const isUpload = source === 'upload';
  const [portal, setPortal] = useState(client?.portal_key ?? '');
  const [salesPct, setSalesPctF] = useState(client?.sales_commission_pct != null ? String(Number(client.sales_commission_pct)) : '');
  const [who, setWho] = useState<string[]>(access);
  const cm = (client?.column_map ?? {}) as Partial<ColumnMap>;
  const [f, setF] = useState({
    client: client?.client_name ?? '', account: client?.sub_account ?? '', url: client?.source_url ?? '',
    share: String(client?.client_share_pct ?? 100),
  });
  const [cols, setCols] = useState<ColumnMap>({
    date: cm.date ?? '', identifier: cm.identifier ?? '', orders: cm.orders ?? '', sales: cm.sales ?? '',
    commission: cm.commission ?? '', filter_col: cm.filter_col ?? '', filter_val: cm.filter_val ?? '', sheet_name: cm.sheet_name ?? '',
  });
  const [tabs, setTabs] = useState<string[]>(() => { const t = (client?.source_tab ?? '').split(',').map((x) => x.trim()).filter(Boolean); return t.length ? t : ['']; });
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  function preset(k: string) {
    const p = SHEET_PRESETS[k];
    if (!p || k === 'custom') return;            // "type them myself" keeps what is already typed
    setCols({ ...p.cols });
    if (p.tab) setTabs([p.tab]);
    setF((x) => ({ ...x, share: String(p.share) }));
  }

  const need = isUpload ? {
    client: !f.client.trim(), share: !(Number(f.share) > 0 && Number(f.share) <= 100),
    url: false, tab: false, filter: false, date: false, identifier: false, commission: false, sales: false, app: false, events: false, rate: false,
  } : isAf ? {
    client: !f.client.trim(), app: !af.app.trim(), events: af.type !== 'p360' && !af.events.trim(), rate: af.rate !== '' && !(Number(af.rate) >= 0),
    url: false, tab: false, filter: false, date: false, identifier: false, commission: false, sales: false, share: false,
  } : {
    client: !f.client.trim(), url: isMail ? !mail.query.trim() : !SHEET_URL.test(f.url.trim()), tab: false,
    filter: !!cols.filter_col?.trim() !== !!cols.filter_val?.trim(),
    date: !cols.date.trim(), identifier: !cols.identifier.trim(), commission: isMail ? (!cols.commission.trim() && !(Number(mail.rate) > 0)) : false,
    sales: !cols.sales.trim() && salesPct.trim() !== '',
    share: !(Number(f.share) > 0 && Number(f.share) <= 100), app: false, events: false, rate: false,
  };
  const missing = Object.values(need).filter(Boolean).length;
  const miss = (k: keyof typeof need) => tried && need[k];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setTried(true);
    if (missing > 0) return;
    setBusy(true);
    try {
      const common = { client_name: f.client.trim(), sub_account: f.account.trim(), run_hour: runHour, portal_key: portal.trim().toLowerCase(), ...(client ? {} : { live: true }) };
      const savedRow = await saveClient(client?.id ?? null, isUpload ? {
        ...common, pipeline_type: 4, source_url: '', source_tab: '', source_label: 'upload', client_share_pct: Number(f.share),
        ...(client?.email_query ? { email_query: '' } : {}),
      } : isAf ? {
        ...common, pipeline_type: 3, client_share_pct: 100,
        af_app_id: af.app.trim(), af_events: af.events.split(',').map((x) => x.trim()).filter(Boolean),
        af_campaigns: af.campaigns.trim() || 'ALL', af_reattr: af.reattr && af.type === 'aggregated', af_count_by: af.countBy, af_report_type: af.type,
        af_rate: af.rate === '' ? null : Number(af.rate), af_sales_rate: af.sales === '' ? null : Number(af.sales),
      } : isMail ? {
        ...common, pipeline_type: 1, source_url: '', source_tab: '', email_query: mail.query.trim(), client_share_pct: Number(f.share),
        ...(client?.source_label === 'upload' ? { source_label: '' } : {}),
        af_app_id: '', af_rate: mail.rate === '' ? null : Number(mail.rate),
        column_map: Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, (v ?? '').trim()])) as unknown as ColumnMap,
      } : {
        ...common, source_url: f.url.trim(), source_tab: tabs.map((x) => x.trim()).filter(Boolean).join(', '), client_share_pct: Number(f.share),
        ...(client?.email_query ? { email_query: '' } : {}), ...(client?.source_label === 'upload' ? { source_label: '' } : {}),
        column_map: Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, (v ?? '').trim()])) as unknown as ColumnMap,
      });
      const sp = salesPct.trim() === '' ? null : Number(salesPct);
      if (!isAf && sp !== (client?.sales_commission_pct != null ? Number(client.sales_commission_pct) : null)) {
        if (sp !== null && !(sp > 0 && sp <= 100)) throw new Error('Commission % of sales must be between 0 and 100.');
        await setSalesPct(savedRow.id, sp);
      }
      if (isAdmin) {
        try { await setStreamMembers(savedRow.id, who); }
        catch (x) {
          const m = (x as { message?: string })?.message ?? String(x);
          throw new Error(`Account saved ✅, but "Who can see" could not be updated: ${m}`);
        }
      }
      onSaved(`${f.client.trim()}${f.account.trim() ? ` · ${f.account.trim()}` : ''}`);
    } catch (x) {
      const m = (x as { message?: string })?.message ?? '';
      if (m.includes('report_streams_uq')) {
        setErr(new Error(`"${f.client.trim()}${f.account.trim() ? ` · ${f.account.trim()}` : ''}" already exists. Close this and press Edit on that account's card, or give this one a different account name (e.g. "${f.account.trim() || 'Main'} 2").`));
      } else setErr(x);
    } finally { setBusy(false); }
  }

  const c = (k: Exclude<keyof ColumnMap, 'vendor_cols'>) => ({ value: cols[k] ?? '', onChange: (e: { target: { value: string } }) => setCols({ ...cols, [k]: e.target.value }) });
  const step = 'rounded-xl border border-line p-3 flex flex-col gap-3';
  const stepTitle = 'text-[13.5px] font-semibold text-navy';

  return (
    <Modal open title={client ? `Edit ${client.client_name}${client.sub_account ? ` · ${client.sub_account}` : ''}` : 'Add client sheet'} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <div className={step}>
          <div className={stepTitle}>1. Client</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Client" required missing={miss('client')}><Input value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })} placeholder="e.g. LehLah" disabled={!!client} /></Field>
            <Field label="Account" hint="Optional"><Input value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })} placeholder="e.g. Nykaa" disabled={!!client} /></Field>
          </div>
          {!isAf && <Field label="Client gives us (%)" required missing={miss('share')} hint="Our share of the commission in this sheet. Hypd = 70.">
            <Input type="number" min={1} max={100} step="0.01" value={f.share} onChange={(e) => setF({ ...f, share: e.target.value })} />
          </Field>}
          {!isAf && (
            <Field label="Portal helper (optional)" hint="Only for portals with a captcha (UpPromote, Tomhill…). Type the portal name from the helper's portals.json, e.g. uppromote. A “Fetch now” button then appears on the card.">
              <Input value={portal} onChange={(e) => setPortal(e.target.value)} placeholder="uppromote" />
            </Field>
          )}
          {!isAf && (
            <Field label="Commission = % of sales (only if the file has no commission)" hint="e.g. Hypd Storefront (UpPromote) shows commission ₹0: put Hypd's % here. Rows already loaded get fixed too.">
              <Input inputMode="decimal" value={salesPct} onChange={(e) => setSalesPctF(e.target.value)} placeholder="e.g. 10" />
            </Field>
          )}
        </div>

        <div className="flex gap-2">
          {(['sheet', 'email', 'upload', 'af'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setSource(k)}
              className={clsx('flex-1 rounded-lg border px-3 py-2 text-[13.5px] font-semibold', source === k ? 'border-accent bg-accent/10 text-accent' : 'border-line text-ink2')}>
              {k === 'sheet' ? 'Google Sheet' : k === 'email' ? 'Report by email' : k === 'upload' ? 'Upload file (WhatsApp Excel)' : 'AppsFlyer'}
            </button>
          ))}
        </div>

        {isAf && (
          <div className={step}>
            <div className={stepTitle}>2. AppsFlyer app</div>
            <Field label="App ID" required missing={miss('app')} hint="As in AppsFlyer, e.g. com.snapdeal.main (iOS apps start with id…)">
              <Input value={af.app} onChange={(e) => setAf({ ...af, app: e.target.value })} />
            </Field>
            <Field label="Report type" hint={af.type === 'aggregated' ? 'The summary report by date and media source (default). Use for installs too.'
              : af.type === 'raw' ? 'Raw data: every in-app event, counted per day and media source. Needs AppsFlyer raw data (Pull API) to be on.'
              : 'Protect360: events AppsFlyer blocked as fraud, counted per day and media source. Event names optional (empty = all).'}>
              <Select value={af.type} onChange={(e) => setAf({ ...af, type: e.target.value as 'aggregated' | 'raw' | 'p360' })}>
                <option value="aggregated">Aggregated report</option>
                <option value="raw">Raw report (in-app events)</option>
                <option value="p360">P360 in-app event report</option>
              </Select>
            </Field>
            <Field label={af.type === 'p360' ? 'Event name(s) (optional)' : 'Paid event(s)'} required={af.type !== 'p360'} missing={miss('events')} hint="Exact event name(s) from AppsFlyer, comma between. “Installs” for installs (aggregated only).">
              <Input value={af.events} onChange={(e) => setAf({ ...af, events: e.target.value })} placeholder="af_FTU" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Campaign name filter" hint="ALL, or campaign names with commas"><Input value={af.campaigns} onChange={(e) => setAf({ ...af, campaigns: e.target.value })} /></Field>
              <Field label="Count">
                <Select value={af.countBy} onChange={(e) => setAf({ ...af, countBy: e.target.value as 'event_counter' | 'unique_users' })}>
                  <option value="event_counter">Every event (event counter)</option>
                  <option value="unique_users">Unique users</option>
                </Select>
              </Field>
              <Field label="Commission per event (₹)" missing={miss('rate')} hint="Optional, only for our dashboard. Vendors never see it"><Input type="number" step="0.01" value={af.rate} onChange={(e) => setAf({ ...af, rate: e.target.value })} /></Field>
              <Field label="Billing per event (₹)" hint="Optional, shown as sales"><Input type="number" step="0.01" value={af.sales} onChange={(e) => setAf({ ...af, sales: e.target.value })} /></Field>
            </div>
            {af.type === 'aggregated' && <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" checked={af.reattr} onChange={(e) => setAf({ ...af, reattr: e.target.checked })} /> Also count retargeting</label>}
            <p className="text-[12px] text-muted">Vendors are added below the account, with their media sources (PIDs) as unique IDs. Vendors get this report by email only: no Google Sheet, no commission.</p>
          </div>
        )}

        {isUpload && (
          <div className={step}>
            <div className={stepTitle}>2. Upload file</div>
            <p className="-mt-2 text-[12.5px] text-ink2">For reports that come on WhatsApp (Fundsbaba Excel …) or from a portal helper. Save this, then press <b>Upload file</b> on the account’s card: pick the file, choose the tab (e.g. Marketing Leads), the columns and the filter (e.g. Source = PARIV) once. Next time it remembers them.</p>
          </div>
        )}
        {!isAf && !isUpload && <>
        {isMail ? (
        <div className={step}>
          <div className={stepTitle}>2. Report email</div>
          <p className="-mt-2 text-[12.5px] text-ink2">For portals with a login or captcha (Zoho, UpPromote…): set a <b>daily scheduled export</b> (or ask the client to email the daily file) as <b>CSV or Excel</b> to the Gmail that runs the script. The runner reads the newest matching email every day.</p>
          <Field label="Gmail search" required missing={miss('url')} missingText="Tell the runner which email to read" hint='Same as the Gmail search box, e.g. from:noreply@zohoanalytics.com subject:"CPS Affiliates"'>
            <Input value={mail.query} onChange={(e) => setMail({ ...mail, query: e.target.value })} placeholder='from:… subject:"…"' />
          </Field>
          <Field label="Excel tab (only for Excel files)" hint="e.g. Marketing Leads. Empty = the biggest tab.">
            <Input value={cols.sheet_name ?? ''} onChange={(e) => setCols({ ...cols, sheet_name: e.target.value })} placeholder="Marketing Leads" />
          </Field>
          <Field label="₹ per row / lead (only if the file has no commission column)" hint="e.g. Guvi pays a fixed amount per lead: put it here and leave Commission empty below.">
            <Input inputMode="decimal" value={mail.rate} onChange={(e) => setMail({ ...mail, rate: e.target.value })} placeholder="e.g. 500" />
          </Field>
        </div>
        ) : (
        <div className={step}>
          <div className={stepTitle}>2. Client sheet</div>
          <Field label="Sheet link" required missing={miss('url')} missingText="Paste a docs.google.com/spreadsheets link" hint="Use a copy if we only have view access. Share it with the Google account that runs the script.">
            <Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://docs.google.com/spreadsheets/d/…" />
          </Field>
          <div>
            <Label>Tabs (optional)</Label>
            <div className="flex flex-col gap-2">
              {tabs.map((t, i) => (
                <div key={i} className="flex gap-2">
                  <Input value={t} onChange={(e) => setTabs(tabs.map((x, k) => (k === i ? e.target.value : x)))} placeholder={i === 0 ? 'e.g. Nykaa Beauty' : 'e.g. Nykaa Fashion'} />
                  {tabs.length > 1 && <Button type="button" variant="ghost" className="!px-2.5" title="Remove this tab" onClick={() => setTabs(tabs.filter((_, k) => k !== i))}><Trash2 size={14} /></Button>}
                </div>
              ))}
            </div>
            <button type="button" className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-accent" onClick={() => setTabs([...tabs, ''])}><Plus size={14} /> Add another tab</button>
            <p className="mt-1 text-[12px] text-muted">The tab name at the bottom of the sheet, exactly as written. Add as many as you want; all are read together. Empty = the first tab.</p>
          </div>
        </div>
        )}

        <div className={step}>
          <div className={stepTitle}>3. Columns in {isMail ? 'the file' : 'that tab'}</div>
          <p className="-mt-2 text-[12.5px] text-ink2">Type the heading {isMail ? 'from the file’s header row' : <>from <b>row 1</b> of the tab</>}, exactly as written, or the column letter (G). Capitals don’t matter.</p>
          <div>
            <Label>Shortcut for a sheet we already know</Label>
            <Select defaultValue="" onChange={(e) => preset(e.target.value)}>
              <option value="">None, I’ll type the headings below</option>
              {Object.entries(SHEET_PRESETS).filter(([k]) => k !== 'custom').map(([k, p]) => <option key={k} value={k}>Fill for {p.label}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date column" required missing={miss('date')}><Input {...c('date')} /></Field>
            <Field label="Unique ID column" required missing={miss('identifier')} hint="Username / click ID / tracking ID"><Input {...c('identifier')} /></Field>
            <Field label="Commission column" required={isMail} missing={miss('commission')} missingText="Type the commission column, or ₹ per row above" hint={isMail ? undefined : 'Optional'}><Input {...c('commission')} /></Field>
            <Field label="Order value column" missing={miss('sales')} missingText="Needed for “Commission = % of sales”" hint="Optional. Needed if a vendor gets a % of the order value"><Input {...c('sales')} /></Field>
            <Field label="Orders column" hint="Optional. Empty = each row is 1 order"><Input {...c('orders')} /></Field>
          </div>
          <div>
            <div className="text-[12.5px] font-semibold text-ink2">Only some rows? (optional)</div>
            <div className="mt-1 grid grid-cols-2 gap-3">
              <Field label="Column" missing={miss('filter')} missingText="Fill both, or leave both empty"><Input {...c('filter_col')} /></Field>
              <Field label="Must equal" missing={miss('filter')} missingText="Fill both, or leave both empty"><Input {...c('filter_val')} /></Field>
            </div>
            <p className="mt-1 text-[12px] text-muted">For Hypd Meesho: column “tag” must equal “affiliate”. Leave both empty to take every row.</p>
          </div>
        </div>

        </>}

        <div className={step}>
          <div className={stepTitle}>{isAf || isUpload ? '3' : '4'}. When and who</div>
          <Field label="Run daily at (India time)" hint="Pick an hour after the client usually updates the sheet.">
            <Select value={runHour} onChange={(e) => setRunHour(Number(e.target.value))}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </Select>
          </Field>
          {isAdmin && (
            <div>
              <Label>Who can see and update this account</Label>
              <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-lg border border-line p-2">
                {people.length === 0 && <span className="text-[12.5px] text-muted">No team members yet.</span>}
                {people.map((p) => (
                  <label key={p.id} className={clsx('cursor-pointer rounded-lg border px-2.5 py-1 text-[13px]', who.includes(p.id) ? 'border-accent bg-accent/10 font-semibold text-accent' : 'border-line')}>
                    <input type="checkbox" className="sr-only" checked={who.includes(p.id)}
                      onChange={() => setWho(who.includes(p.id) ? who.filter((x) => x !== p.id) : [...who, p.id])} />
                    {p.display_name}
                  </label>
                ))}
              </div>
              <p className="mt-1 text-[12px] text-muted">Admins always see every account. Members see only the accounts ticked here.</p>
            </div>
          )}
        </div>

        {tried && missing > 0 && (
          <div className="rounded-lg border border-bad/30 bg-bad/5 px-3 py-2 text-[13px] font-medium text-bad">
            {missing} {missing === 1 ? 'box needs' : 'boxes need'} fixing (marked in red above). Nothing saved yet.
          </div>
        )}
        {err !== null && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function VendorModal({ client, vendor, mail, onClose, onSaved }: { client: SetupClient; vendor: SetupVendor | null; mail?: EmailSchedule; onClose: () => void; onSaved: (name: string) => void }) {
  const [f, setF] = useState({
    name: vendor?.partner_name ?? '', ids: (vendor?.identifiers ?? []).join(', '),
    pct: vendor?.pass_pct == null ? '' : String(Number(vendor.pass_pct)),
    url: vendor?.dest_sheet_url ?? '', tab: vendor?.dest_tab ?? 'Parivestra report',
    basis: vendor?.pct_basis ?? 'commission', campaigns: vendor?.campaigns ?? '', auto: vendor ? vendor.sheet_auto : true,
    to: mail?.active ? mail.recipients.join(', ') : '', hour: mail?.send_hour ?? Math.min(23, (client.run_hour ?? 9) + 1),
  });
  const isAf = !!client.af_app_id;
  const isUpload = isUp(client);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const share = Number(client.client_share_pct) || 100;
  const pct = f.pct === '' ? null : Number(f.pct);
  const ours = (100 * share) / 100;
  const theirs = pct == null ? null : Math.round(ours * pct) / 100;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const to = f.to.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    const badMail = to.find((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    if (badMail) { setErr(new Error(`"${badMail}" is not an email address.`)); return; }
    if (!isAf && f.basis === 'sales' && client.source_url && !client.column_map?.sales) { setErr(new Error('This client sheet has no Order value column yet. Add it first: close this, then Edit on the account.')); return; }
    const ids = f.ids.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
    if (!f.name.trim()) { setErr(new Error('Please fill the vendor name.')); return; }
    if (ids.length === 0) { setErr(new Error('Add at least one unique ID (username, click ID, tracking ID…).')); return; }
    if (pct != null && !(pct >= 0 && pct <= 100)) { setErr(new Error('Vendor % must be between 0 and 100.')); return; }
    if (f.url.trim() && !SHEET_URL.test(f.url.trim())) { setErr(new Error('Vendor sheet link must be a docs.google.com/spreadsheets link, or leave it empty.')); return; }
    setBusy(true);
    try {
      const row = { partner_name: f.name.trim(), identifiers: ids, pct_basis: f.basis, campaigns: isAf ? f.campaigns.trim() : '', sheet_auto: isUpload && f.auto, dest_sheet_url: isAf ? '' : f.url.trim(), dest_tab: f.tab.trim() || 'Parivestra report' };
      let id = vendor?.id ?? '';
      if (vendor) {
        await saveVendor(vendor.id, row);
        const old = vendor.pass_pct == null ? null : Number(vendor.pass_pct);
        if (old !== pct) await changeCommission(vendor.id, pct, 'Changed on Setup page');
      } else {
        const made = await saveVendor(null, { ...row, stream_id: client.id, pass_pct: pct });
        id = made[0]?.id ?? '';
      }
      if (id && (mail || to.length)) {
        await saveSchedule({
          destination_id: id, recipients: to, active: to.length > 0, send_hour: Number(f.hour),
          ...(mail ? {} : {
            sender_name: 'Parivestra delivery team', attach_csv: true, subject: isAf ? 'Parivestra <> {partner} | {client} AppsFlyer report | {period}' : EMAIL_TEMPLATES.delivery.subject,
            body: isAf || !(client.column_map?.sales) ? 'Hi,\n\nPlease find below the report for {client} {sub_account} for {period}.\n\nRegards,\nParivestra delivery team' : EMAIL_TEMPLATES.delivery.body,
          }),
        });
      }
      onSaved(f.name.trim());
    } catch (x) { setErr(x); } finally { setBusy(false); }
  }

  return (
    <Modal open title={`${vendor ? 'Edit vendor' : 'Add vendor'} · ${client.client_name}${client.sub_account ? ` · ${client.sub_account}` : ''}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div><Label>VENDOR NAME</Label><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Affalliances" disabled={!!vendor} /></div>
        <div>
          <Label>{client.af_app_id ? 'MEDIA SOURCES / PIDS (comma or new line)' : 'UNIQUE IDS (comma or new line)'}</Label>
          <textarea value={f.ids} onChange={(e) => setF({ ...f, ids: e.target.value })} rows={3}
            className="w-full rounded-lg border border-fieldline bg-surface px-3 py-2 font-mono text-[13px] outline-none focus:border-accent"
            placeholder="reet_home, ayush80, sayan07" />
          <p className="mt-1 text-[12px] text-muted">The username / click ID / tracking ID in the client sheet that belongs to this vendor. Capitals and spaces don’t matter.</p>
        </div>
        {isAf ? (
          <Field label="Campaign name filter" hint="Only these campaign names, comma between. Empty = all campaigns of this account.">
            <Input value={f.campaigns} onChange={(e) => setF({ ...f, campaigns: e.target.value })} placeholder="parivestra_gold" />
          </Field>
        ) : isUpload ? null : (
          <div>
            <Label>VENDOR GETS</Label>
            <div className="grid grid-cols-[110px_1fr] gap-2">
              <Input type="number" min={0} max={100} step="0.01" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} placeholder="50" />
              <Select value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value as 'commission' | 'sales' })}>
                <option value="commission">% of our commission</option>
                <option value="sales">% of the order value</option>
              </Select>
            </div>
            <p className="mt-1 text-[12.5px] text-ink2">
              {f.basis === 'sales'
                ? <>Example: ₹1,000 order{pct != null && <> → vendor gets <b>₹{(10 * pct).toFixed(2)}</b></>}. Applies to rows loaded from now on.</>
                : <>Example: ₹100 commission in the client sheet → we get ₹{ours.toFixed(0)} ({share}%)
                  {theirs != null && <> → vendor gets <b>₹{theirs.toFixed(2)}</b>, we keep ₹{(ours - theirs).toFixed(2)}</>}</>}
            </p>
          </div>
        )}
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <Field label={`Email the report to${isAf ? '' : ' (optional)'}`} hint="Comma between several. Goes every day with yesterday’s data."><Input value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} placeholder="ops@vendor.com" /></Field>
          <Field label="At"><Select value={f.hour} onChange={(e) => setF({ ...f, hour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</Select></Field>
        </div>
        {!isAf && <>
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <div><Label>VENDOR SHEET LINK (OPTIONAL)</Label><Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://docs.google.com/spreadsheets/d/…" /></div>
            <div className="w-40"><Label>TAB</Label><Input value={f.tab} onChange={(e) => setF({ ...f, tab: e.target.value })} /></div>
          </div>
          <p className="-mt-1 text-[12.5px] text-muted">{isUpload ? 'The runner writes the vendor’s rows into this tab after every upload, without prices.' : 'The runner writes the vendor’s rows into this tab every day, with the vendor’s own commission. Leave empty if the vendor only gets email.'}</p>
          {isUpload && !f.url.trim() && <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" checked={f.auto} onChange={(e) => setF({ ...f, auto: e.target.checked })} /> Create a Google Sheet for this vendor (ready in about 5 minutes)</label>}
        </>}
        {err !== null && <ErrorBox error={err} />}
        <div className="flex items-center justify-end gap-2">
          {vendor && (
            <button type="button" disabled={busy} className="mr-auto inline-flex items-center gap-1 text-[13px] font-semibold text-bad"
              onClick={async () => {
                if (!window.confirm(`Delete vendor "${vendor.partner_name}"? Its IDs and email schedule are removed. Past report rows stay. This cannot be undone.`)) return;
                setErr(null); setBusy(true);
                try { await deleteVendor(vendor.id); onSaved(`${vendor.partner_name} deleted`); } catch (x) { setErr(x); } finally { setBusy(false); }
              }}><Trash2 size={14} /> Delete vendor</button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={busy}>{busy ? 'Saving…' : 'Save vendor'}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** AppsFlyer "Run now": pick the dates, and email the vendors when the run is done. */
function DatesModal({ client, onClose, onRun }: { client: SetupClient; onClose: () => void; onRun: (d: { from: string; to: string; email: boolean }) => void }) {
  const day = (n: number) => new Date(Date.now() + 5.5 * 3600e3 - n * 86400e3).toISOString().slice(0, 10);
  const [from, setFrom] = useState(day(1));
  const [to, setTo] = useState(day(1));
  const [email, setEmail] = useState(false);
  const days = (Date.parse(to) - Date.parse(from)) / 86400e3;
  const bad = !from || !to ? 'Pick both dates.' : days < 0 ? 'The first date must be before the last.' : days > 30 ? 'At most 31 days at a time.' : to > day(0) ? 'The last date is in the future.' : '';
  return (
    <Modal open title={`Run · ${client.client_name}${client.sub_account ? ` · ${client.sub_account}` : ''}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {([['Yesterday', 1, 1], ['Today', 0, 0], ['Last 7 days', 7, 1], ['Last 30 days', 30, 1]] as const).map(([l, a, b]) => (
            <Button key={l} type="button" variant="ghost" className="!py-1.5 !text-[13px]" onClick={() => { setFrom(day(a)); setTo(day(b)); }}>{l}</Button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>FROM</Label><Input type="date" value={from} max={day(0)} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><Label>TO</Label><Input type="date" value={to} max={day(0)} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
        <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> Email the vendors this report when the run is done</label>
        {bad && <p className="text-[13px] font-medium text-bad">{bad}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={!!bad} onClick={() => onRun({ from, to, email })}><Play size={14} /> {email ? 'Run and email vendors' : 'Run'}</Button>
        </div>
      </div>
    </Modal>
  );
}

/** Instant "Send now": the runner's Apps Script Web app URL (Deploy → New deployment → Web app). */
function MailNowLink() {
  const [url, setUrl] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => { mailNowUrl().then((u) => { setUrl(u); setSaved(u); }).catch(setErr); }, []);
  return (
    <div className="mt-3 rounded-lg border border-line bg-canvas p-3">
      <div className="text-[12px] font-semibold text-muted">INSTANT “SEND NOW” · runner Web app URL</div>
      <p className="mt-1 text-[12.5px] text-ink2">In the runner: Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone) → copy the URL ending in /exec. Without it, “Send now” still goes within 5 minutes.</p>
      <div className="mt-2 flex gap-2">
        <input className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-[12.5px]" placeholder="https://script.google.com/macros/s/…/exec"
          value={url} onChange={(e) => setUrl(e.target.value)} />
        <Button className="!py-1.5" disabled={url.trim() === (saved ?? '')} onClick={async () => { setErr(null); try { await setMailNowUrl(url.trim()); setSaved(url.trim()); } catch (x) { setErr(x); } }}>Save</Button>
      </div>
      {saved && url.trim() === saved && <div className="mt-1 text-[12px] font-semibold text-ok">Saved: “Send now” emails go at once.</div>}
      {err !== null && <div className="mt-2"><ErrorBox error={err} /></div>}
    </div>
  );
}

/** Small card per account (Krishna sir, 16 Dec): how much comes to us and how much goes to vendors, this month. */
function MoneyStrip({ d, clientOnly }: { d?: DashClient; /** AppsFlyer: no vendor commission, so only what we earn */ clientOnly?: boolean }) {
  const cell = (label: string, v: number, tone = '') => (
    <div className="rounded-lg bg-soft px-3 py-1.5">
      <div className="text-[11px] font-medium text-muted">{label}</div>
      <div className={clsx('text-[15px] font-bold tabular-nums', tone)}>{inr(v)}</div>
    </div>
  );
  if (!d) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="text-[12px] font-semibold text-muted">This month:</span>
      {cell('From client', d.gross_month)}
      {!clientOnly && cell('To vendors', d.passed_month)}
      {!clientOnly && cell('We keep', d.ours_month, 'text-ok')}
      <span className="text-[12px] text-muted">{d.data_till ? `data till ${new Date(`${d.data_till}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : 'no data yet'}</span>
    </div>
  );
}

function KeyModal({ onClose }: { onClose: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Modal open title="Install the daily runner (once)" onClose={onClose}>
      <ol className="ml-4 list-decimal space-y-1.5 text-[13.5px] text-ink2">
        <li>On the company Google account that can open all client and vendor sheets, go to <b>script.google.com</b> → New project.</li>
        <li>Paste <span className="font-mono">integrations/apps-script/parivestra_runner.gs</span> from the repo.</li>
        <li>Project settings → Script properties: <span className="font-mono">SUPABASE_URL</span>, <span className="font-mono">SUPABASE_ANON</span>, <span className="font-mono">RUNNER_KEY</span> (below).</li>
        <li>Run <span className="font-mono">installDailyTrigger</span> once, then <span className="font-mono">runNow</span> to test.</li>
      </ol>
      {err !== null && <div className="mt-3"><ErrorBox error={err} /></div>}
      <div className="mt-4 rounded-lg border border-line bg-canvas p-3">
        <div className="text-[12px] font-semibold text-muted">RUNNER KEY · keep it inside the script only</div>
        {key ? <div className="mt-1 break-all font-mono text-[13px]">{key}</div>
          : <Button variant="ghost" className="mt-2 !py-1.5" onClick={async () => { try { setKey(await runnerKey()); } catch (x) { setErr(x); } }}>Show key</Button>}
      </div>
      <MailNowLink />
    </Modal>
  );
}
