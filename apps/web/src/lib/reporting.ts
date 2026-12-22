import { supabase } from './supabase';

/** Sir's four pipeline types (11 Dec review). */
export const PIPELINE_TYPES: Record<number, { name: string; short: string; example: string }> = {
  1: { name: 'Sheet to sheet', short: 'Type 1', example: 'Client shares a Google Sheet; we split it to partner sheets (Hypd, LehLah)' },
  2: { name: 'CRM to sheet / MMP', short: 'Type 2', example: 'A brand or affiliate dashboard (CRM) we log in to (Hypd Storefront, Tomhill)' },
  3: { name: 'MMP to sheet / Email', short: 'Type 3', example: 'AppsFlyer or another MMP, report by sheet or email (Snapdeal, PhonePe, Jupiter)' },
  4: { name: 'Misc', short: 'Type 4', example: 'Anything else: messy files, one-off reports' },
};

export interface Stream {
  id: string;
  client_name: string;
  sub_account: string;
  pipeline_type: 1 | 2 | 3 | 4;
  source_label: string;
  source_url: string;
  how_it_runs: string;
  default_pass_pct: number | null;
  live: boolean;
  column_map: Partial<ColumnMap>;
  notes: string;
  updated_at: string;
}

export interface StreamKpi {
  stream_id: string;
  client_name: string;
  sub_account: string;
  pipeline_type: number;
  live: boolean;
  wrr: number; wrc: number; mrr: number; mrc: number; drr: number; drc: number;
  passed_mtd: number; orders_mtd: number; sales_mtd: number;
  last_data_date: string | null;
  last_run_at: string | null;
  open_issues: number;
  partners: number;
}

export interface Destination {
  id: string;
  stream_id: string;
  partner_name: string;
  identifiers: string[];
  pass_pct: number | null;
  destination_label: string;
  destination_url: string;
  active: boolean;
}

export interface PartnerMtd { destination_id: string; orders: number; sales: number; gross: number; passed: number; ours: number }
export interface Run {
  id: string; source: string; status: string; rows_in: number; rows_new: number; rows_duplicate: number;
  rows_unmapped: number; rows_bad: number; file_name: string; error: string; started_at: string;
}
export interface QcIssue { id: string; kind: string; identifier: string; detail: string; resolved: boolean; created_at: string; run_id: string | null }
export interface CommissionChange { id: string; destination_id: string; old_pass_pct: number | null; new_pass_pct: number | null; reason: string; changed_at: string; changed_by: string | null }

export interface ColumnMap { date: string; identifier: string; orders: string; sales: string; commission: string; filter_col?: string; filter_val?: string; /** Excel tab to read (uploads) */ sheet_name?: string; /** upload: extra columns the vendor sees in the email, joined with | */ vendor_cols?: string; /** the file's own columns in order, joined with | (used when vendor_cols = '*') */ file_header?: string }

const STREAM_COLS = 'id, client_name, sub_account, pipeline_type, source_label, source_url, how_it_runs, default_pass_pct, live, column_map, notes, updated_at';

const unwrap = <T,>({ data, error }: { data: T | null; error: unknown }) => {
  if (error) throw error;
  return data as T;
};

export const fetchKpis = async () =>
  unwrap(await supabase.from('v_report_stream_kpis').select('*').order('client_name')) as StreamKpi[];

export const fetchStream = async (id: string) =>
  unwrap(await supabase.from('report_streams').select(STREAM_COLS).eq('id', id).single()) as Stream;

export const fetchDestinations = async (streamId: string) =>
  unwrap(await supabase.from('report_destinations')
    .select('id, stream_id, partner_name, identifiers, pass_pct, destination_label, destination_url, active')
    .eq('stream_id', streamId).order('partner_name')) as Destination[];

export const fetchPartnerMtd = async (streamId: string) =>
  unwrap(await supabase.from('v_report_partner_mtd').select('destination_id, orders, sales, gross, passed, ours').eq('stream_id', streamId)) as PartnerMtd[];

export const fetchRuns = async (streamId: string) =>
  unwrap(await supabase.from('report_runs').select('*').eq('stream_id', streamId).order('started_at', { ascending: false }).limit(20)) as Run[];

export const fetchIssues = async (streamId: string) =>
  unwrap(await supabase.from('report_qc_issues').select('id, kind, identifier, detail, resolved, created_at, run_id')
    .eq('stream_id', streamId).eq('resolved', false).order('created_at', { ascending: false }).limit(200)) as QcIssue[];

export async function fetchChanges(destIds: string[]) {
  if (destIds.length === 0) return [] as CommissionChange[];
  return unwrap(await supabase.from('report_commission_changes').select('*').in('destination_id', destIds)
    .order('changed_at', { ascending: false }).limit(50)) as CommissionChange[];
}

export const createStream = async (row: Partial<Stream>) =>
  unwrap(await supabase.from('report_streams').insert(row).select('id').single()) as { id: string };

export const updateStream = async (id: string, patch: Partial<Pick<Stream, 'live' | 'column_map' | 'pipeline_type' | 'source_label' | 'source_url' | 'how_it_runs' | 'notes' | 'default_pass_pct'>>) =>
  unwrap(await supabase.from('report_streams').update(patch).eq('id', id).select('id'));

export const addDestination = async (row: Partial<Destination>) =>
  unwrap(await supabase.from('report_destinations').insert(row).select('id'));

export const updateDestination = async (id: string, patch: Partial<Pick<Destination, 'identifiers' | 'active' | 'destination_label' | 'destination_url'>>) =>
  unwrap(await supabase.from('report_destinations').update(patch).eq('id', id).select('id'));

export const changeCommission = async (destination: string, pct: number | null, reason: string) =>
  unwrap(await supabase.rpc('report_change_commission', { p_destination: destination, p_new_pct: pct, p_reason: reason }));

export const remap = async (streamId: string) =>
  unwrap(await supabase.rpc('report_remap', { p_stream: streamId })) as number;

export const pushToBrain = async (streamId: string) =>
  unwrap(await supabase.rpc('report_push_to_brain', { p_stream: streamId })) as number;

export const streamToken = async (streamId: string) =>
  unwrap(await supabase.rpc('report_stream_token', { p_stream: streamId })) as string;

export const resolveIssue = async (id: string) =>
  unwrap(await supabase.from('report_qc_issues').update({ resolved: true }).eq('id', id).select('id'));

export interface IngestResult { run_id: string; rows_in: number; rows_new: number; rows_duplicate: number; rows_unmapped: number; rows_bad: number }

/** Sends rows in batches of 2,000 (the database accepts up to 5,000 per call). */
export async function ingest(streamId: string, rows: Record<string, unknown>[], fileName: string): Promise<IngestResult> {
  const total: IngestResult = { run_id: '', rows_in: 0, rows_new: 0, rows_duplicate: 0, rows_unmapped: 0, rows_bad: 0 };
  for (let i = 0; i < rows.length; i += 2000) {
    const r = unwrap(await supabase.rpc('report_ingest', {
      p_stream: streamId, p_rows: rows.slice(i, i + 2000), p_source: 'upload', p_token: null, p_file: fileName,
    })) as IngestResult;
    total.run_id = r.run_id;
    total.rows_in += r.rows_in; total.rows_new += r.rows_new; total.rows_duplicate += r.rows_duplicate;
    total.rows_unmapped += r.rows_unmapped; total.rows_bad += r.rows_bad;
  }
  return total;
}

// ── Upload: CSV or Excel ─────────────────────────────────────────────────────────────────────

export interface FileSheet { name: string; rows: string[][] }

const cellText = (v: unknown): string => {
  if (v == null) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
  return String(v).trim();
};

/** Reads a .csv or .xlsx file into sheets of text rows (dates as yyyy-mm-dd). */
export async function readTableFile(file: File): Promise<FileSheet[]> {
  if (/\.xlsx$/i.test(file.name)) {
    const { default: readXlsx } = await import('read-excel-file/browser');
    const sheets = (await readXlsx(file)) as unknown as { sheet: string; data: unknown[][] }[];
    return sheets.map((x) => ({ name: x.sheet, rows: x.data.map((r) => r.map(cellText)) }));
  }
  if (/\.xls$/i.test(file.name)) throw new Error('Old .xls file: open it and "Save as" .xlsx or .csv, then upload.');
  const p = parseCsv(await file.text());
  return [{ name: file.name, rows: [p.header, ...p.rows] }];
}

/** Header row: the first of the top 20 rows that has the wanted heading, else the fullest of them. */
export function findHeaderRow(rows: string[][], want?: string): number {
  const w = (want ?? '').trim().toLowerCase();
  const top = rows.slice(0, 20);
  if (w) { const i = top.findIndex((r) => r.some((c) => c.trim().toLowerCase() === w)); if (i >= 0) return i; }
  let best = 0, n = -1;
  top.forEach((r, i) => { const k = r.filter((c) => c !== '').length; if (k > n) { n = k; best = i; } });
  return best;
}

// ── CSV ─────────────────────────────────────────────────────────────────────────────────────

/** Small CSV reader (quotes, commas and new lines inside quotes). Returns header + rows. */
export function parseCsv(text: string): { header: string[]; rows: string[][] } {
  const out: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) out.push(row);
  const [header = [], ...rows] = out;
  return { header: header.map((h) => h.trim()), rows };
}

/** Dates like 25-09-2026, 25/09/2026, 2026-09-25, 25 Sep 2026 → 2026-09-25. Day comes first (India). */
export function toIsoDate(v: string): string | null {
  const s = (v || '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  const d = new Date(s);   // 10-Dec-2026, Dec 10, 2026 … parsed as local time, so read local parts (not UTC)
  return Number.isNaN(d.getTime()) ? null
    : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Guess which column is which from header words (words are tried in order of preference). */
export function guessColumns(header: string[]): ColumnMap {
  const norm = (h: string) => h.toLowerCase().replace(/[_-]+/g, ' ');
  const find = (...words: string[]) => {
    for (const w of words) { const h = header.find((x) => norm(x).includes(w)); if (h) return h; }
    return '';
  };
  return {
    date: find('order date', 'date shipped', 'date', 'day'),
    identifier: find('influencer', 'username', 'sub id', 'subid', 'media source', 'pid', 'click id', 'affiliate id', 'tracking', 'account'),
    orders: find('order count', 'orders', 'quantity', 'installs', 'conversions'),
    sales: find('gmv', 'order value', 'revenue', 'sales'),
    commission: find('gross commission', 'commission', 'earnings', 'payout'),
  };
}

/**
 * Turns CSV rows into the shape the database expects; keeps every original column under its own name.
 * No orders column → each row counts as one order (line-item reports like Hypd Meesho).
 * filter → keep only rows where that column equals that value (e.g. tag = affiliate).
 */
export function toIngestRows(header: string[], rows: string[][], map: ColumnMap, filter?: { col: string; value: string }) {
  const idx = (col: string) => header.indexOf(col);
  const fi = filter?.col ? idx(filter.col) : -1;
  const want = (filter?.value ?? '').trim().toLowerCase();
  return rows
    .filter((r) => fi < 0 || !want || (r[fi] ?? '').trim().toLowerCase() === want)
    .map((r) => {
      const raw: Record<string, string> = {};
      header.forEach((h, i) => { raw[h || `col${i + 1}`] = r[i] ?? ''; });
      const get = (col: string) => (idx(col) >= 0 ? r[idx(col)] ?? '' : '');
      return {
        ...raw,
        date: toIsoDate(get(map.date)) ?? get(map.date),
        identifier: get(map.identifier),
        orders: map.orders ? get(map.orders) : '1',
        sales: get(map.sales),
        commission: get(map.commission),
      };
    });
}

/** IDs that sit under more than one active partner on the same stream. */
export function overlappingIds(dests: Destination[]): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  for (const d of dests.filter((x) => x.active)) {
    for (const id of d.identifiers) seen.set(id, [...(seen.get(id) ?? []), d.partner_name]);
  }
  return new Map([...seen].filter(([, v]) => v.length > 1));
}

// ── Master view + Reports (0011) ─────────────────────────────────────────────────────────────

export type Period = 'today' | 'week' | 'month';
export const PERIOD_LABEL: Record<Period, string> = { today: 'Today', week: 'Last 7 days', month: 'This month' };

export interface MatrixCell {
  stream_id: string; destination_id: string; partner_name: string; pass_pct: number | null; active: boolean;
  gross_today: number; passed_today: number; ours_today: number; orders_today: number;
  gross_week: number; passed_week: number; ours_week: number; orders_week: number;
  gross_month: number; passed_month: number; ours_month: number; orders_month: number;
  last_data_date: string | null;
}
export interface PidRow {
  stream_id: string; destination_id: string | null; identifier: string;
  gross_today: number; passed_today: number; orders_today: number;
  gross_week: number; passed_week: number; orders_week: number;
  gross_month: number; passed_month: number; orders_month: number;
  last_data_date: string | null;
}
export interface StreamLite { id: string; client_name: string; sub_account: string; pipeline_type: number; live: boolean; default_pass_pct: number | null }

export const fetchStreamsLite = async () =>
  unwrap(await supabase.from('report_streams').select('id, client_name, sub_account, pipeline_type, live, default_pass_pct').order('client_name')) as StreamLite[];

export const fetchMatrix = async () => unwrap(await supabase.from('v_report_matrix').select('*')) as MatrixCell[];

export const fetchPids = async (streamId: string) =>
  unwrap(await supabase.from('v_report_pid').select('*').eq('stream_id', streamId)) as PidRow[];

export const fetchAllDestinations = async () =>
  unwrap(await supabase.from('report_destinations')
    .select('id, stream_id, partner_name, identifiers, pass_pct, destination_label, destination_url, active').order('partner_name')) as Destination[];

export interface EmailSchedule {
  id: string; destination_id: string; recipients: string[]; cc: string[];
  frequency: 'daily' | 'weekly' | 'monthly'; send_hour: number; weekday: number; month_day: number;
  subject: string; body: string; attach_csv: boolean; active: boolean; sender_name: string;
  last_sent_at: string | null; last_period: string; last_error: string; send_now_at?: string | null;
}
/** The two mails vendors get today (shared by Krishna sir, 11 Dec 2026). */
export const EMAIL_TEMPLATES = {
  delivery: {
    label: 'Delivery team (sheet reports, like Hypd SF)',
    sender: 'Parivestra delivery team',
    subject: 'Parivestra <> {partner} | {client} {sub_account}',
    body: 'Hi,\n\nPlease find attached the report for {client} {sub_account} for {period}.\n\nWe recorded total sales of INR {sales} across {orders} orders.\n\nRegards,\nParivestra delivery team',
  },
  appsflyer: {
    label: 'AppsFlyer Stats (Type 3)',
    sender: 'Parivestra AppsFlyer Stats',
    subject: 'Parivestra <> {partner} | AppsFlyer Stats',
    body: 'Hi,\n\nPlease find the AppsFlyer reports up to {period}.\n\nDashboard: {client}\nP360: {client}\n\nRegards',
  },
} as const;

export const fetchSchedules = async () =>
  unwrap(await supabase.from('report_email_schedules').select('*')) as EmailSchedule[];

/** 'Send now': the runner picks it up within ~5 minutes and emails this report for its latest period. */
export const requestSend = async (scheduleId: string) => {
  unwrap(await supabase.rpc('report_request_send', { p_schedule: scheduleId }));
  // Instant: ping the runner's web-app link, which sends every queued "Send now" email right away.
  // If the link is not set or fails, the runner's 5-minute check still sends it.
  try {
    const url = unwrap(await supabase.rpc('report_mail_now_url')) as string;
    if (url) { await fetch(url, { method: 'POST', mode: 'no-cors', body: 'send-now' }); return 'instant' as const; }
  } catch { /* backup check will send it */ }
  return 'queued' as const;
};
/** "Run now" on Setup: mark the account, then wake the runner through its web-app link (5-minute check is the backup). */
export const requestRun = async (streamId: string, dates?: { from: string; to: string; email: boolean }) => {
  unwrap(await supabase.rpc('report_request_run', dates ? { p_stream: streamId, p_from: dates.from, p_to: dates.to } : { p_stream: streamId }));
  // chosen dates + email: the vendors' emails wait in the queue until this run is finished
  if (dates?.email) unwrap(await supabase.rpc('report_request_send_dates', { p_stream: streamId, p_from: dates.from, p_to: dates.to }));
  try {
    const url = unwrap(await supabase.rpc('report_mail_now_url')) as string;
    if (url) { await fetch(url, { method: 'POST', mode: 'no-cors', body: 'run-now' }); return 'instant' as const; }
  } catch { /* the 5-minute check runs it */ }
  return 'queued' as const;
};
/** "Fetch now" on Setup (portal accounts): the helper PC opens the portal, you solve the captcha there if asked. */
export const requestFetch = async (streamId: string) => { unwrap(await supabase.rpc('report_request_fetch', { p_stream: streamId })); };
/** "Commission = % of sales" for files without commission; also fixes rows already loaded. Returns rows fixed. */
export const setSalesPct = async (streamId: string, pct: number | null) =>
  unwrap(await supabase.rpc('report_set_sales_pct', { p_stream: streamId, p_pct: pct })) as number;
export const mailNowUrl = async () => (unwrap(await supabase.rpc('report_mail_now_url')) as string) ?? '';
export const setMailNowUrl = async (url: string) => { unwrap(await supabase.rpc('report_set_mail_now_url', { p_url: url })); };

export const saveSchedule = async (row: Partial<EmailSchedule> & { destination_id: string }) =>
  unwrap(await supabase.from('report_email_schedules').upsert(row, { onConflict: 'destination_id' }).select('id'));

export interface ExportRow { row_date: string; identifier: string; orders: number; sales: number; partner_commission: number; pass_pct: number | null }
export const exportRows = async (destination: string, from: string, to: string) =>
  unwrap(await supabase.rpc('report_export', { p_destination: destination, p_from: from, p_to: to, p_token: null })) as ExportRow[];

export function rowsToCsv(rows: ExportRow[]): string {
  const head = ['Date', 'Tracking ID / PID', 'Orders', 'Order value', 'Partner commission', 'Partner %'];
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [head, ...rows.map((r) => [r.row_date, r.identifier, r.orders, r.sales, r.partner_commission, r.pass_pct ?? ''])]
    .map((r) => r.map(esc).join(',')).join('\n');
}

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const pick = (c: MatrixCell | PidRow, p: Period, f: 'gross' | 'passed' | 'orders') =>
  Number((c as unknown as Record<string, number>)[`${f}_${p}`] ?? 0);

// ---------------------------------------------------------------------------
// Setup: one place to link a client sheet to vendors (runs by itself daily)
// ---------------------------------------------------------------------------
export interface SetupClient {
  id: string; client_name: string; sub_account: string; source_url: string; source_tab: string;
  client_share_pct: number; live: boolean; run_hour: number; pipeline_type: number;
  af_app_id: string; af_events: string[]; af_campaigns: string; af_reattr: boolean;
  af_count_by: 'event_counter' | 'unique_users'; af_rate: number | null; af_sales_rate: number | null; column_map: Partial<ColumnMap>;
  last_run_at: string | null; last_run_status: string; last_run_error: string;
  /** Gmail search for 'Email attachment' accounts (0025); missing before that migration */
  email_query?: string;
  /** 'upload' = data comes only by Upload file (WhatsApp Excel, portal helper) */
  source_label?: string;
  /** commission = this % of sales when a row has none (0027) */
  sales_commission_pct?: number | null;
  /** portal helper (0028): name in the helper's portals.json, e.g. 'uppromote'; '' = none */
  portal_key?: string;
  /** AppsFlyer report type (0029): aggregated | raw (in-app events) | p360 (Protect360 blocked events) */
  af_report_type?: 'aggregated' | 'raw' | 'p360';
  fetch_status?: '' | 'requested' | 'running' | 'need_login' | 'ok' | 'error';
  fetch_msg?: string; fetch_at?: string | null; helper_seen_at?: string | null;
}
export interface SetupVendor {
  id: string; stream_id: string; partner_name: string; identifiers: string[]; pass_pct: number | null;
  dest_sheet_url: string; dest_tab: string; active: boolean;
  /** vendor's % is of our commission, or of the order value (0030) */
  pct_basis: 'commission' | 'sales';
  /** AppsFlyer: only these campaign names; '' = all (0030) */
  campaigns: string;
  /** no sheet link yet: the runner creates one (0031) */
  sheet_auto: boolean;
  last_delivered_at: string | null; last_status: string; last_rows: number | null; last_error: string;
}

export const fetchSetupClients = async () =>
  unwrap(await supabase.from('report_streams')
    // never '*': the ingest token column is secret and not readable by users
    .select('id, client_name, sub_account, source_url, source_tab, client_share_pct, live, run_hour, pipeline_type, af_app_id, af_events, af_campaigns, af_reattr, af_count_by, af_rate, af_sales_rate, column_map, last_run_at, last_run_status, last_run_error, email_query, source_label, sales_commission_pct, af_report_type, portal_key, fetch_status, fetch_msg, fetch_at, helper_seen_at')
    .order('client_name').order('sub_account')) as SetupClient[];

export const fetchSetupVendors = async () =>
  unwrap(await supabase.from('report_destinations')
    .select('id, stream_id, partner_name, identifiers, pass_pct, pct_basis, campaigns, sheet_auto, dest_sheet_url, dest_tab, active, last_delivered_at, last_status, last_rows, last_error')
    .order('partner_name')) as SetupVendor[];

export const saveClient = async (id: string | null, row: Partial<SetupClient> & { pipeline_type?: number }) =>
  id
    ? unwrap(await supabase.from('report_streams').update(row).eq('id', id).select('id').single()) as { id: string }
    : unwrap(await supabase.from('report_streams').insert({ pipeline_type: 1, ...row }).select('id').single()) as { id: string };

/** Remove a vendor (its report rows stay; only the vendor, its ID list and its email schedule go). */
export const deleteVendor = async (id: string) => {
  const gone = unwrap(await supabase.from('report_destinations').delete().eq('id', id).select('id')) as { id: string }[];
  if (!gone.length) throw new Error('Could not delete this vendor (no access).');
};

/** Wakes the runner now (vendor sheets after an upload). If the link is not set, its 5-minute check does it. */
export const pingRunner = async () => {
  try {
    const url = unwrap(await supabase.rpc('report_mail_now_url')) as string;
    if (url) await fetch(url, { method: 'POST', mode: 'no-cors', body: 'run-now' });
  } catch { /* the 5-minute check does it */ }
};

/** Uploads: remove this account's rows of these dates, so the new file replaces them. */
export const replaceDates = async (streamId: string, from: string, to: string) =>
  unwrap(await supabase.rpc('report_replace_dates', { p_stream: streamId, p_from: from, p_to: to })) as number;

/** Same cleaning as the database: capitals and spaces don't matter in a vendor ID. */
export const cleanId = (v: string) => v.replace(/\s+/g, '').toLowerCase();

export const saveVendor = async (id: string | null, row: Partial<SetupVendor>): Promise<{ id: string }[]> =>
  id
    ? unwrap(await supabase.from('report_destinations').update(row).eq('id', id).select('id'))
    : unwrap(await supabase.from('report_destinations').insert(row).select('id'));

export const runnerKey = async () => unwrap(await supabase.rpc('report_runner_key')) as string;

/** Ready-made column names for client sheets we already know. */
export const SHEET_PRESETS: Record<string, { label: string; tab: string; share: number; cols: ColumnMap }> = {
  hypd_meesho: { label: 'Hypd · Meesho (Sales tab)', tab: 'Sales', share: 70,
    cols: { date: 'order_date', identifier: 'influencer_username', orders: '', sales: 'order_value', commission: 'commission_value', filter_col: 'tag', filter_val: 'affiliate' } },
  hypd_amazon: { label: 'Hypd · Amazon (Amazon Earning tab)', tab: 'Amazon Earning', share: 70,
    cols: { date: 'Date shipped', identifier: 'Hypd_Username', orders: 'Quantity', sales: 'Revenue', commission: 'Earnings', filter_col: '', filter_val: '' } },
  custom: { label: 'Other sheet (type column names)', tab: '', share: 100,
    cols: { date: '', identifier: '', orders: '', sales: '', commission: '', filter_col: '', filter_val: '' } },
};

// ---------------------------------------------------------------------------
// Who can see which account (admin decides)
// ---------------------------------------------------------------------------
export interface StreamMember { stream_id: string; actor_id: string; display_name: string }
export const fetchStreamMembers = async () =>
  unwrap(await supabase.from('v_report_stream_members').select('stream_id, actor_id, display_name')) as StreamMember[];
export async function setStreamMembers(streamId: string, actorIds: string[]) {
  const del = await supabase.from('report_stream_members').delete().eq('stream_id', streamId);
  if (del.error) throw del.error;
  if (actorIds.length) {
    const ins = await supabase.from('report_stream_members').insert(actorIds.map((a) => ({ stream_id: streamId, actor_id: a })));
    if (ins.error) throw ins.error;
  }
}
export const hourLabel = (h: number) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'am' : 'pm'}`;

// ---------------------------------------------------------------------------
// Dashboard (like the Business Snapshot / Executive Insights sheet)
// ---------------------------------------------------------------------------
export interface DashClient {
  stream_id: string; client_name: string; sub_account: string; pipeline_type: number; live: boolean; is_appsflyer: boolean;
  gross_yesterday: number; ours_yesterday: number; orders_yesterday: number;
  gross_week: number; ours_week: number; orders_week: number; gross_last_week: number;
  gross_month: number; ours_month: number; passed_month: number; orders_month: number; sales_month: number;
  gross_same_days_last_month: number; gross_per_day: number; ours_per_day: number;
  data_till: string | null; last_run_at: string | null; last_run_status: string; vendors: number;
}
export interface DashVendor {
  vendor_key: string; vendor: string; accounts: number; account_names: string;
  passed_yesterday: number; passed_week: number; passed_month: number; gross_month: number;
  orders_month: number; orders_week: number; pct_missing: boolean;
}
const numify = <T extends object>(rows: T[]) =>
  rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && !k.endsWith('_name') && k !== 'vendor' ? Number(v) : v])) as T);
export const fetchDashClients = async () =>
  numify(unwrap(await supabase.from('v_report_dash_clients').select('*').order('client_name').order('sub_account')) as DashClient[]);
export interface DashDay { stream_id: string; row_date: string; gross: number; passed: number; ours: number; orders: number; sales: number }
/** One row per account per day (this month + last month), same rows as the Reports CSV. */
export const fetchDashDaily = async () =>
  numify(unwrap(await supabase.from('v_report_dash_daily').select('*').order('row_date')) as DashDay[]);
export const fetchDashVendors = async () =>
  numify(unwrap(await supabase.from('v_report_dash_vendors').select('*').order('passed_month', { ascending: false })) as DashVendor[]);
