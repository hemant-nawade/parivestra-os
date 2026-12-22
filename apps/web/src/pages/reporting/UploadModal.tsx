import { useState, type ChangeEvent } from 'react';
import { ErrorBox } from '@/components/ui';
import { Button, Input, Label, Modal, Select } from '@/components/form';
import { inr } from '@/lib/format';
import {
  cleanId, findHeaderRow, guessColumns, ingest, pingRunner, readTableFile, replaceDates, saveClient, saveVendor, toIngestRows, toIsoDate, updateStream,
  type ColumnMap, type FileSheet, type IngestResult, type SetupVendor,
} from '@/lib/reporting';

/**
 * Upload a client report (CSV or Excel) into an account: loan clients' daily Excel from WhatsApp
 * (Fundsbaba "Marketing Leads", Source = PARIV), portal exports (UpPromote / Tomhill helper) …
 * Column choice, Excel tab, filter and ₹ per row are saved, so tomorrow it is: pick file → Load.
 */
const FIELDS: ['date' | 'identifier' | 'commission' | 'orders' | 'sales', string, boolean][] = [
  ['date', 'Date (empty = one date for all rows)', false], ['identifier', 'Vendor column (e.g. UTM Campaign)', true],
  ['commission', 'Commission ₹ (optional)', false], ['orders', 'Orders / leads (empty = 1 per row)', false], ['sales', 'Order value / loan amount (optional)', false],
];

export default function UploadModal({ open, streamId, title, savedMap, savedRate, vendors, onClose, onDone }: {
  open: boolean; streamId: string; title: string; savedMap: Partial<ColumnMap>; savedRate: number | null; vendors: SetupVendor[];
  onClose: () => void; onDone: (r: IngestResult) => void;
}) {
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<FileSheet[]>([]);
  const [sheet, setSheet] = useState('');
  const [map, setMap] = useState<ColumnMap>({ date: '', identifier: '', orders: '', sales: '', commission: '' });
  const [rate, setRate] = useState(savedRate == null ? '' : String(Number(savedRate)));
  // File without a date column (e.g. a daily WhatsApp Excel): every row gets this date
  const yesterday = (() => { const d = new Date(Date.now() + 5.5 * 3600e3 - 86400e3); return d.toISOString().slice(0, 10); })();
  const [oneDate, setOneDate] = useState(yesterday);
  const [replace, setReplace] = useState(true);
  // which value of the vendor column belongs to which vendor: value → vendor id, 'new', or '' (only what was changed here)
  const [pickFor, setPickFor] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  const cur = sheets.find((x) => x.name === sheet) ?? sheets[0];
  const hr = cur ? findHeaderRow(cur.rows, map.date || savedMap.date) : 0;
  const header = cur ? cur.rows[hr] ?? [] : [];
  const body = cur ? cur.rows.slice(hr + 1).filter((r) => r.some((c) => c !== '')) : [];

  function applyGuess(s: FileSheet) {
    const h = s.rows[findHeaderRow(s.rows, savedMap.date)] ?? [];
    const has = (c?: string) => !!c && h.some((x) => x.trim().toLowerCase() === c.trim().toLowerCase());
    const exact = (c?: string) => h.find((x) => x.trim().toLowerCase() === (c ?? '').trim().toLowerCase()) ?? '';
    const g = guessColumns(h);
    // Only trust a guess if the column's values look right (a "Source" column is not a date or an amount)
    const hi = findHeaderRow(s.rows, savedMap.date), sample = s.rows.slice(hi + 1, hi + 30);
    const col = (name: string) => sample.map((r) => r[h.indexOf(name)] ?? '').filter((v) => v !== '');
    const looks = (k: string, name: string) => {
      if (!name) return false;
      const v = col(name);
      if (!v.length) return false;
      if (k === 'date') return v.every((x) => /^(20\d\d)-\d{2}-\d{2}$/.test(toIsoDate(x) ?? ''));
      if (k === 'identifier') return true;
      return v.every((x) => /^[₹\s]*-?[\d,]+(\.\d+)?\s*$/.test(x));
    };
    const keep = (k: 'date' | 'identifier' | 'orders' | 'sales' | 'commission') =>
      has(savedMap[k]) ? exact(savedMap[k]) : (looks(k, g[k] ?? '') ? g[k] ?? '' : '');
    setMap({
      date: keep('date'), identifier: keep('identifier'), orders: keep('orders'), sales: keep('sales'), commission: keep('commission'),
      filter_col: has(savedMap.filter_col) ? exact(savedMap.filter_col) : '', filter_val: savedMap.filter_val ?? '',
      vendor_cols: savedMap.vendor_cols === '*' ? '*' : (savedMap.vendor_cols ?? '').split('|').filter((x) => x && h.includes(x)).join('|'),
    });
    setPickFor({}); setNewName({});
  }

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setErr(null);
    try {
      const all = (await readTableFile(f)).filter((x) => x.rows.length > 1);
      if (!all.length) throw new Error('This file has no rows.');
      const want = (savedMap.sheet_name ?? '').toLowerCase();
      const first = all.find((x) => x.name.toLowerCase() === want) ?? [...all].sort((a, b) => b.rows.length - a.rows.length)[0];   // saved tab, else the biggest
      setFileName(f.name); setSheets(all); setSheet(first.name); applyGuess(first);
    } catch (x) { setErr(x); }
  }

  const r = Number(rate);
  const okDate = (d: unknown) => /^(20\d\d)-\d{2}-\d{2}$/.test(String(d));   // real dates only (not amounts)
  const rows = cur ? toIngestRows(header, body, map, { col: map.filter_col ?? '', value: map.filter_val ?? '' })
    .map((x) => (map.date ? x : { ...x, date: oneDate }))
    .filter((x) => okDate(x.date))
    .map((x) => (map.commission ? x : { ...x, commission: String(Math.round((Number(x.orders) || 1) * (r || 0) * 100) / 100) })) : [];
  const total = rows.reduce((a, x) => a + (Number(String(x.commission).replace(/[^0-9.-]/g, '')) || 0), 0);
  const dates = rows.map((x) => String(x.date)).sort();

  // every value in the vendor column, biggest first
  const counts = new Map<string, { label: string; n: number }>();
  if (map.identifier) for (const x of rows) {
    const k = cleanId(String(x.identifier));
    const old = counts.get(k);
    if (old) old.n++; else counts.set(k, { label: String(x.identifier).trim(), n: 1 });
  }
  const values = [...counts].filter(([k]) => k).sort((a, b) => b[1].n - a[1].n);
  const blank = counts.get('')?.n ?? 0;
  const ownerOf = (k: string) => vendors.find((v) => v.identifiers.includes(k))?.id ?? '';
  const chosen = (k: string) => pickFor[k] ?? ownerOf(k);
  const allCols = header.filter((h) => h && !h.includes('|'));
  const asFile = map.vendor_cols === '*';
  const vendorCols = asFile ? [] : (map.vendor_cols ?? '').split('|').filter(Boolean);
  const toggleCol = (h: string) => setMap({ ...map, vendor_cols: allCols.filter((x) => (x === h ? !vendorCols.includes(h) : vendorCols.includes(x))).join('|') });

  /** Saves the vendor picks: the value moves into that vendor's unique IDs (and out of the old vendor's). */
  async function saveVendorPicks() {
    const ids = new Map(vendors.map((v) => [v.id, [...v.identifiers]]));
    const fresh = new Map<string, { name: string; ids: string[] }>();
    const changed = new Set<string>();
    for (const [k, to] of Object.entries(pickFor)) {
      const from = ownerOf(k);
      if (to === from) continue;
      if (from) { ids.set(from, ids.get(from)!.filter((x) => x !== k)); changed.add(from); }
      if (to === 'new') {
        const name = (newName[k] ?? '').trim();
        if (!name) throw new Error(`Type the new vendor's name for "${counts.get(k)?.label ?? k}".`);
        const same = vendors.find((v) => v.partner_name.toLowerCase() === name.toLowerCase());
        if (same) { ids.get(same.id)!.push(k); changed.add(same.id); }
        else { const f = fresh.get(name.toLowerCase()) ?? { name, ids: [] }; f.ids.push(k); fresh.set(name.toLowerCase(), f); }
      } else if (to) { ids.get(to)!.push(k); changed.add(to); }
    }
    for (const id of changed) await saveVendor(id, { identifiers: ids.get(id)! });
    for (const f of fresh.values()) await saveVendor(null, { stream_id: streamId, partner_name: f.name, identifiers: f.ids, pass_pct: null, sheet_auto: true });
  }

  async function load() {
    if (!cur) return;
    if (!map.identifier) { setErr(new Error('Pick the vendor column (e.g. UTM Campaign).')); return; }
    if (!map.date && !okDate(oneDate)) { setErr(new Error('Pick the Date column, or the date for all rows.')); return; }
    if (rate.trim() && !(r >= 0)) { setErr(new Error('₹ per row / lead must be a plain number like 500, or empty.')); return; }
    if (!rows.length) { setErr(new Error('No rows left. Check the filter (e.g. Source = PARIV) and the Date column.')); return; }
    setBusy(true); setErr(null);
    try {
      await updateStream(streamId, { column_map: { ...map, file_header: allCols.join('|'), sheet_name: sheets.length > 1 ? cur.name : '' } });
      if (!map.commission) await saveClient(streamId, { af_rate: r > 0 ? r : null });
      await saveVendorPicks();
      if (replace) await replaceDates(streamId, dates[0], dates[dates.length - 1]);
      const res = await ingest(streamId, rows, fileName);
      void pingRunner();                          // vendor sheets are refreshed right away
      setSheets([]); setFileName('');
      onDone(res);
    } catch (x) { setErr(x); } finally { setBusy(false); }
  }

  const close = () => { setSheets([]); setFileName(''); setErr(null); onClose(); };
  return (
    <Modal open={open} title={`Upload file · ${title}`} onClose={close}>
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-ink2">Excel (.xlsx) or CSV: the client’s daily report (e.g. from WhatsApp), or a portal export. Your choices are saved, so next time it is: pick file → Load.</p>
        <input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={pick}
          className="text-[14px] file:mr-3 file:rounded-lg file:border-0 file:bg-accent file:px-3 file:py-2 file:font-semibold file:text-white" />
        {cur && (
          <>
            {sheets.length > 1 && (
              <div>
                <Label>EXCEL TAB</Label>
                <Select value={cur.name} onChange={(e) => { const s = sheets.find((x) => x.name === e.target.value)!; setSheet(s.name); applyGuess(s); }}>
                  {sheets.map((x) => <option key={x.name} value={x.name}>{x.name} ({x.rows.length - 1} rows)</option>)}
                </Select>
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {FIELDS.map(([key, label, req]) => (
                <div key={key}>
                  <Label>{label.toUpperCase()}{req ? ' *' : ''}</Label>
                  <Select value={map[key] ?? ''} onChange={(e) => setMap({ ...map, [key]: e.target.value })}>
                    <option value="">— not in this file —</option>
                    {header.filter(Boolean).map((h) => <option key={h} value={h}>{h}</option>)}
                  </Select>
                </div>
              ))}
              {!map.date && (
                <div><Label>DATE FOR ALL ROWS *</Label><Input type="date" value={oneDate} onChange={(e) => setOneDate(e.target.value)} /></div>
              )}
              {!map.commission && (
                <div><Label>₹ PER ROW / LEAD (OPTIONAL)</Label><Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Empty = no commission" /></div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>ONLY ROWS WHERE (E.G. SOURCE)</Label>
                <Select value={map.filter_col ?? ''} onChange={(e) => setMap({ ...map, filter_col: e.target.value })}>
                  <option value="">— all rows —</option>
                  {header.filter(Boolean).map((h) => <option key={h} value={h}>{h}</option>)}
                </Select>
              </div>
              <div><Label>EQUALS</Label><Input value={map.filter_val ?? ''} onChange={(e) => setMap({ ...map, filter_val: e.target.value })} placeholder="PARIV" disabled={!map.filter_col} /></div>
            </div>
            <div className="rounded-xl bg-soft px-3 py-2 text-[13px]">
              <b>{rows.length}</b> of {body.length} rows will load
              {dates.length > 0 && <> · {dates[0]} → {dates[dates.length - 1]}</>}
              {total > 0 && <>{' · '}commission <b>{inr(total)}</b></>}
            </div>
            {map.identifier && (
              <div className="rounded-xl border border-line p-3">
                <div className="text-[13.5px] font-semibold text-navy">Which vendor is which?</div>
                <p className="text-[12.5px] text-ink2">Every value found in “{map.identifier}”. Pick its vendor once; it is remembered for the next file.</p>
                <div className="mt-2 flex max-h-64 flex-col gap-2 overflow-y-auto">
                  {values.slice(0, 50).map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[1fr_220px]">
                      <div className="min-w-0"><div className="truncate font-mono text-[12.5px]" title={v.label}>{v.label}</div><div className="text-[11.5px] text-muted">{v.n} rows</div></div>
                      <div className="flex flex-col gap-1">
                        <Select value={chosen(k)} onChange={(e) => setPickFor({ ...pickFor, [k]: e.target.value })}>
                          <option value="">— no vendor —</option>
                          {vendors.map((x) => <option key={x.id} value={x.id}>{x.partner_name}</option>)}
                          <option value="new">+ New vendor…</option>
                        </Select>
                        {chosen(k) === 'new' && <Input value={newName[k] ?? ''} onChange={(e) => setNewName({ ...newName, [k]: e.target.value })} placeholder="Vendor name" />}
                      </div>
                    </div>
                  ))}
                </div>
                {values.length > 50 && <p className="mt-2 text-[12px] text-muted">Showing the 50 biggest of {values.length} values.</p>}
                {blank > 0 && <p className="mt-2 text-[12px] text-warn">{blank} rows have this column empty, so no vendor gets them.</p>}
              </div>
            )}
            <div className="rounded-xl border border-line p-3">
              <div className="text-[13.5px] font-semibold text-navy">Columns the vendor sees (sheet and email)</div>
              <p className="text-[12.5px] text-ink2">Date and vendor ID are always there. Tick the others, e.g. Lead No, Lead Stage. Leave out customer names, phone numbers and salary.</p>
              <label className="mt-2 flex items-center gap-2 text-[13px]"><input type="checkbox" checked={asFile} onChange={(e) => setMap({ ...map, vendor_cols: e.target.checked ? '*' : '' })} /> Whole file, every column as downloaded</label>
              {!asFile && <div className="mt-2 flex flex-wrap gap-1.5">
                {allCols.filter((h) => h !== map.date && h !== map.identifier).map((h) => (
                  <button key={h} type="button" onClick={() => toggleCol(h)}
                    className={vendorCols.includes(h) ? 'rounded-lg border border-accent bg-accent/10 px-2 py-1 text-[12.5px] font-semibold text-accent' : 'rounded-lg border border-line px-2 py-1 text-[12.5px]'}>{h}</button>
                ))}
              </div>}
            </div>
            <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" className="mt-1" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
              <span><b>Replace these dates</b>: this file has the latest status, so the rows already loaded for {dates.length > 0 ? `${dates[0]} → ${dates[dates.length - 1]}` : 'these dates'} are removed first. Untick when a second file of the same days must be added.</span></label>
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead><tr className="bg-soft text-muted"><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">Vendor ID</th><th className="px-2 py-1.5">Orders</th><th className="px-2 py-1.5">Value</th><th className="px-2 py-1.5">Commission</th></tr></thead>
                <tbody>
                  {rows.slice(0, 5).map((x, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="px-2 py-1">{String(x.date)}</td><td className="px-2 py-1">{String(x.identifier)}</td>
                      <td className="px-2 py-1">{String(x.orders)}</td><td className="px-2 py-1">{String(x.sales)}</td><td className="px-2 py-1">{String(x.commission)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[12px] text-muted">Vendor sheets refresh in about a minute after Load. Vendors with an email also get the daily email.</p>
          </>
        )}
        {err !== null && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
          <Button onClick={load} disabled={!cur || busy}>{busy ? 'Loading…' : `Load ${rows.length} rows`}</Button>
        </div>
      </div>
    </Modal>
  );
}
