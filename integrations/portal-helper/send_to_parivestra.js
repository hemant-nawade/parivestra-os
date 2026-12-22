// Sends an exported CSV to Parivestra OS (Reporting → report_ingest).
// Used by helper.js after each export, or on its own to resend a file:
//   node send_to_parivestra.js uppromote 2026-12-16
// Keys come only from .env: SUPABASE_URL, SUPABASE_ANON, PARIVESTRA_STREAM_ID, PARIVESTRA_KEY
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const BATCH = 2000;
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// CSV text → array of rows (handles quotes, commas and new lines inside quotes)
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const pad = (n) => String(n).padStart(2, '0');

// "Dec 16, 2026 6:40 PM", "20 hours ago Dec 16, 2026", "2026-12-16", "16/12/2026" → "2026-12-16"
function toIsoDate(v) {
  const s = String(v || '').replace(/\s+/g, ' ').trim();
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  // month name may be glued to other text, e.g. "20 hours agoDec 17, 2026 6:40 PM"
  m = s.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? ?(\d{1,2}),? (\d{4})/i);
  if (m) return `${m[3]}-${pad(MONTHS[m[1].toLowerCase()])}-${pad(m[2])}`;
  m = s.match(/(\d{1,2}) ?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*,? (\d{4})/i);
  if (m) return `${m[3]}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(m[1])}`;
  m = s.match(/\b(\d{1,2}) ([A-Za-z]{3})[a-z]*,? (\d{4})/);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(m[1])}`;
  m = s.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;          // dd/mm/yyyy (India)
  return null;
}

// "₹1,234.50" → "1234.50"
const money = (v) => String(v || '').replace(/[^0-9.\-]/g, '') || '0';

function findCol(header, names) {
  const h = header.map((x) => String(x).replace(/\s+/g, ' ').trim().toLowerCase());
  for (const n of names || []) { const i = h.indexOf(String(n).toLowerCase()); if (i >= 0) return i; }
  return -1;
}

/** CSV file → rows for report_ingest, using portals.json "ingest" settings. */
function buildRows(csvText, ing, fallbackDate) {
  const all = parseCsv(csvText);
  if (all.length < 2) return { rows: [], header: all[0] || [], skipped: 0 };
  const header = all[0];
  const C = ing.columns || {};
  const ix = {
    date: findCol(header, C.date), sales: findCol(header, C.sales), commission: findCol(header, C.commission),
    order: findCol(header, C.order), identifier: findCol(header, C.identifier),
  };
  const missing = ['date', 'sales', 'commission'].filter((k) => ix[k] < 0);
  if (!ing.identifier && ix.identifier < 0) missing.push('identifier');
  if (missing.length) {
    throw new Error(`CSV columns not found for: ${missing.join(', ')}. CSV header is: ${header.join(' | ')}. ` +
                    'Fix "ingest.columns" in portals.json.');
  }
  const rows = []; let skipped = 0;
  for (const r of all.slice(1)) {
    // The export is already filtered to one day, so a cell like "20 hours ago" gets that day.
    const date = toIsoDate(r[ix.date]) || fallbackDate || null;
    if (!date) { skipped++; continue; }
    // the file's own columns go along, so vendors can get the report as it was downloaded
    const own = {};
    header.forEach((h, i) => { if (h.trim()) own[h.trim()] = String(r[i] ?? '').replace(/^\s*\d+ \w+ ago\s*/i, '').trim(); });
    const row = {
      ...own,
      date,
      identifier: ing.identifier || String(r[ix.identifier] || '').trim(),
      orders: '1',
      sales: money(r[ix.sales]),
      commission: money(r[ix.commission]),
    };
    // The order number keeps two different orders with the same amount from looking like duplicates.
    if (ix.order >= 0) row.order_id = String(r[ix.order] || '').trim();
    rows.push(row);
  }
  const sample = all[1] && ix.date >= 0 ? all[1][ix.date] : '';
  return { rows, header, skipped, sample };
}

// Account id / key names in .env: PARIVESTRA_STREAM_ID + PARIVESTRA_KEY, or per portal ("streamEnv"/"keyEnv" in portals.json)
function creds(ing) {
  const env = process.env, idK = (ing && ing.streamEnv) || 'PARIVESTRA_STREAM_ID', keyK = (ing && ing.keyEnv) || 'PARIVESTRA_KEY';
  const need = ['SUPABASE_URL', 'SUPABASE_ANON', idK, keyK].filter((k) => !env[k]);
  if (need.length) throw new Error('Add to .env: ' + need.join(', '));
  return { url: env.SUPABASE_URL.replace(/\/$/, ''), anon: env.SUPABASE_ANON, stream: env[idK], key: env[keyK] };
}

async function ingest(rows, fileName, ing) {
  const env = process.env;
  const c = creds(ing);
  const total = { rows_in: 0, rows_new: 0, rows_duplicate: 0, rows_unmapped: 0, rows_bad: 0, rows_remapped: 0 };
  const unmappedIds = new Set();
  for (let i = 0; i < rows.length; i += BATCH) {
    const res = await fetch(c.url + '/rest/v1/rpc/report_ingest', {
      method: 'POST',
      headers: { apikey: c.anon, Authorization: 'Bearer ' + c.anon, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_stream: c.stream, p_rows: rows.slice(i, i + BATCH), p_source: 'api',
                             p_token: c.key, p_file: fileName }),
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = text; try { msg = JSON.parse(text).message || text; } catch {}
      throw new Error(`Parivestra OS said (HTTP ${res.status}): ${msg}` +
                      (i ? ` — rows before ${i + 1} were already sent; sending again is safe (duplicates are skipped).` : ''));
    }
    const r = JSON.parse(text);
    Object.keys(total).forEach((k) => { total[k] += Number(r[k]) || 0; });
    (Array.isArray(r.unmapped_ids) ? r.unmapped_ids : []).forEach((id) => unmappedIds.add(String(id)));
  }
  total.unmapped_ids = [...unmappedIds];
  return total;
}

/** Reads the CSV, sends it, prints the result. Throws with a clear message; the CSV always stays on disk. */
async function sendFile(filePath, ing, log = console.log) {
  const fileName = path.basename(filePath);
  const fileDate = (fileName.match(/(\d{4}-\d{2}-\d{2})/) || [])[1];   // uppromote_2026-12-17.csv → 2026-12-17
  const { rows, skipped, header, sample } = buildRows(fs.readFileSync(filePath, 'utf8'), ing, fileDate);
  if (!rows.length) {
    if (skipped) {
      throw new Error(`Could not read the date in any of ${skipped} row(s). Date cell looks like: ${JSON.stringify(sample)}. ` +
                      `CSV header: ${header.join(' | ')}`);
    }
    log(`Parivestra OS: nothing to send from ${fileName} (file has no rows).`);
    return null;
  }
  log(`Parivestra OS: sending ${rows.length} row(s)${skipped ? ` (${skipped} skipped: no date)` : ''}…`);
  const days = rows.map((x) => x.date).sort();
  await rpc(ing, 'report_helper_replace', { p_from: days[0], p_to: days[days.length - 1], p_header: header.map((h) => h.trim()).filter((h) => h && !h.includes('|')).join('|') });
  const t = await ingest(rows, fileName, ing);
  log(`Parivestra OS: new ${t.rows_new} · duplicate ${t.rows_duplicate} · remapped ${t.rows_remapped} · ` +
      `unmapped ${t.rows_unmapped} · bad ${t.rows_bad}`);
  log(`Parivestra OS: unmapped_ids = ${t.unmapped_ids.length ? t.unmapped_ids.join(', ') : '(none)'}`);
  if (t.rows_unmapped > 0) {
    const ids = t.unmapped_ids.length ? t.unmapped_ids
      : [...new Set(rows.map((r) => r.identifier.replace(/\s+/g, '').toLowerCase()))];
    log('Unmapped rows: these IDs are in this file — add the missing ones to the right vendor on the website ' +
        '(Reporting → Setup), then "Re-check unknown IDs": ' + ids.join(', '));
  }
  return t;
}

/** Tell the website what the helper is doing (Fetch now button on Setup). Never throws: the website is optional. */
async function rpc(ing, fn, args) {
  const c = creds(ing);
  const res = await fetch(`${c.url}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: c.anon, Authorization: 'Bearer ' + c.anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_stream: c.stream, p_token: c.key, ...args }),
  });
  const text = await res.text();
  if (!res.ok) { let m = text; try { m = JSON.parse(text).message || text; } catch {} throw new Error(`${fn}: ${m}`); }
  return text ? JSON.parse(text) : null;
}
const pollRequest = (ing) => rpc(ing, 'report_helper_poll', {});
const reportStatus = (ing, status, msg) => rpc(ing, 'report_helper_status', { p_status: status, p_msg: msg || '' }).catch(() => {});

module.exports = { sendFile, buildRows, toIsoDate, pollRequest, reportStatus, creds };

// Resend a file by hand: node send_to_parivestra.js uppromote 2026-12-16
if (require.main === module) {
  const [key, date] = process.argv.slice(2);
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'portals.json'), 'utf8'))[key];
  if (!cfg || !cfg.ingest || !date) {
    console.error('Usage: node send_to_parivestra.js <portal> <YYYY-MM-DD>   (portal needs an "ingest" block)');
    process.exit(1);
  }
  const file = path.join(__dirname, 'exports', `${key}_${date}.csv`);
  sendFile(file, cfg.ingest).catch((e) => {
    console.error('NOT SENT — ' + e.message + `\nThe CSV is still at ${file}. Fix the problem and run this command again.`);
    process.exitCode = 1;
  });
}
