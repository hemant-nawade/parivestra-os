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

export interface ColumnMap { date: string; identifier: string; orders: string; sales: string; commission: string }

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
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** Guess which column is which from header words. */
export function guessColumns(header: string[]): ColumnMap {
  const find = (...words: string[]) => header.find((h) => words.some((w) => h.toLowerCase().includes(w))) ?? '';
  return {
    date: find('date', 'day'),
    identifier: find('tracking', 'sub id', 'subid', 'influencer', 'username', 'pid', 'media source', 'affiliate', 'click id', 'account'),
    orders: find('order count', 'orders', 'order', 'installs', 'conversions'),
    sales: find('gmv', 'order value', 'sales', 'revenue'),
    commission: find('gross commission', 'commission', 'payout'),
  };
}

/** Turns CSV rows into the shape the database expects; keeps every original column under its own name. */
export function toIngestRows(header: string[], rows: string[][], map: ColumnMap) {
  const idx = (col: string) => header.indexOf(col);
  return rows.map((r) => {
    const raw: Record<string, string> = {};
    header.forEach((h, i) => { raw[h || `col${i + 1}`] = r[i] ?? ''; });
    const get = (col: string) => (idx(col) >= 0 ? r[idx(col)] ?? '' : '');
    return {
      ...raw,
      date: toIsoDate(get(map.date)) ?? get(map.date),
      identifier: get(map.identifier),
      orders: get(map.orders),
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
