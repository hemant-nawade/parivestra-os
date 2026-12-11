/**
 * Parivestra OS · push a client's source sheet into a Reporting pipeline.
 *
 * Works for any Type 1 (sheet to sheet) client: Hypd, LehLah, Amazon MX Player…
 * The OS then splits rows by tracking ID to each partner, removes duplicates,
 * applies each partner's commission %, and shows it on the Business Snapshot.
 *
 * Setup (once per source sheet):
 *   1. Open the source sheet → Extensions → Apps Script → paste this file.
 *   2. In Parivestra OS → Business snapshot → the client → "Connect Apps Script":
 *      copy the PARIVESTRA block and paste it over the one below. Fill sourceSheetId and sourceTab.
 *   3. Run pushToParivestra once (allow access). Then run installDailyTrigger.
 *
 * Safe to run again and again: rows already sent are skipped by the OS (whole-row duplicate check).
 * The ingest key lives only in this script. Never put it in a sheet or a chat.
 */

const PARIVESTRA = {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  anonKey: 'YOUR_SUPABASE_ANON_KEY',
  streamId: 'PIPELINE_ID_FROM_PARIVESTRA_OS',
  ingestToken: 'KEY_FROM_CONNECT_APPS_SCRIPT',
  sourceSheetId: 'SOURCE_SHEET_ID',          // the long id in the sheet's link
  sourceTab: 'Sales',                         // the tab that holds the rows
  headerRow: 1,                               // row number of the column names
  daysBack: 7,                                // only send rows from the last N days
  tailRows: 30000,                            // read only the last N rows (big sheets add new rows at the bottom)
  // Hypd Meesho ("Sales" tab). orders: '' = each row is one order.
  columns: { date: 'order_date', identifier: 'influencer_username', orders: '', sales: 'order_value', commission: 'commission_value' },
  // keep only rows where these columns have these values; {} = all rows
  only: { tag: 'affiliate', brand_name: 'Meesho' },
  // Hypd Amazon ("Amazon Earning" tab) instead:
  //   sourceTab: 'Amazon Earning', only: {},
  //   columns: { date: 'Date shipped', identifier: 'Hypd_Username', orders: 'Quantity', sales: 'Revenue', commission: 'Earnings' },
};

function pushToParivestra() {
  const cfg = PARIVESTRA;
  const sheet = SpreadsheetApp.openById(cfg.sourceSheetId).getSheetByName(cfg.sourceTab);
  if (!sheet) throw new Error('Tab not found: ' + cfg.sourceTab);

  const lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
  const header = sheet.getRange(cfg.headerRow, 1, 1, lastCol).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
  const firstData = Math.max(cfg.headerRow + 1, lastRow - (cfg.tailRows || 30000) + 1);
  const values = lastRow >= firstData ? sheet.getRange(firstData, 1, lastRow - firstData + 1, lastCol).getDisplayValues() : [];
  const col = function (name) { return name ? header.indexOf(name) : -1; };
  ['date', 'identifier', 'commission'].forEach(function (k) {
    if (col(cfg.columns[k]) < 0) throw new Error('Column not found for ' + k + ': "' + cfg.columns[k] + '"');
  });
  const only = Object.keys(cfg.only || {}).map(function (k) {
    if (col(k) < 0) throw new Error('Filter column not found: "' + k + '"');
    return { i: col(k), v: String(cfg.only[k]).trim().toLowerCase() };
  });

  const since = new Date();
  since.setDate(since.getDate() - cfg.daysBack);

  const rows = [];
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    if (r.join('').trim() === '') continue;
    if (only.some(function (f) { return String(r[f.i]).trim().toLowerCase() !== f.v; })) continue;
    const iso = toIsoDate_(r[col(cfg.columns.date)]);
    if (!iso || new Date(iso) < since) continue;
    const raw = {};
    header.forEach(function (h, j) { raw[h || ('col' + (j + 1))] = r[j]; });
    raw.date = iso;
    raw.identifier = r[col(cfg.columns.identifier)];
    raw.orders = col(cfg.columns.orders) >= 0 ? r[col(cfg.columns.orders)] : 1;   // no orders column → 1 per row
    raw.sales = col(cfg.columns.sales) >= 0 ? r[col(cfg.columns.sales)] : '';
    raw.commission = r[col(cfg.columns.commission)];
    rows.push(raw);
  }

  let total = { rows_new: 0, rows_duplicate: 0, rows_unmapped: 0, rows_bad: 0 };
  for (let i = 0; i < rows.length; i += 2000) {
    const res = UrlFetchApp.fetch(cfg.supabaseUrl + '/rest/v1/rpc/report_ingest', {
      method: 'post',
      contentType: 'application/json',
      headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey },
      payload: JSON.stringify({
        p_stream: cfg.streamId, p_rows: rows.slice(i, i + 2000), p_source: 'apps_script',
        p_token: cfg.ingestToken, p_file: SpreadsheetApp.openById(cfg.sourceSheetId).getName() + ' / ' + cfg.sourceTab,
      }),
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() >= 300) throw new Error('Parivestra OS said: ' + res.getContentText());
    const r = JSON.parse(res.getContentText());
    Object.keys(total).forEach(function (k) { total[k] += r[k] || 0; });
  }
  Logger.log('Sent ' + rows.length + ' rows → ' + JSON.stringify(total));
  return total;
}

/** Runs pushToParivestra every day at about 9 am. */
function installDailyTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'pushToParivestra'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('pushToParivestra').timeBased().everyDays(1).atHour(9).create();
}

/** 25-09-2026, 25/09/2026, 2026-09-25 → 2026-09-25 (day first, as in India). */
function toIsoDate_(v) {
  const s = String(v || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + pad_(m[2]) + '-' + pad_(m[3]);
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
  if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad_(m[2]) + '-' + pad_(m[1]);
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : Utilities.formatDate(d, 'Asia/Kolkata', 'yyyy-MM-dd');
}
function pad_(x) { return ('0' + x).slice(-2); }
