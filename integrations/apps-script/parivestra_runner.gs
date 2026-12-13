/**
 * Parivestra — ONE runner for every client → vendor report.
 *
 * Replaces the many separate scripts. Nobody edits this code to add a client or vendor:
 * add them on the website (Reporting → Setup) and this script picks them up on its next run.
 *
 * Every day, for each live client sheet saved on the website:
 *   1. read the last few days of rows from the client sheet tab
 *   2. send them to Parivestra OS (dashboard, master view, CSV, emails)
 *   3. for each vendor: keep only rows with that vendor's unique IDs,
 *      put the vendor's commission in the commission column
 *      (client commission × our share % × vendor %), and write them into the vendor's sheet
 *   4. tell the website "done" or the error, so the Setup page shows ✅ / ❌
 *
 * Install once (on the company Google account that can open all client + vendor sheets):
 *   1. script.google.com → New project → paste this file
 *   2. Project settings → Script properties:
 *        SUPABASE_URL   = https://<project>.supabase.co
 *        SUPABASE_ANON  = the anon / publishable key (same one the website uses)
 *        RUNNER_KEY     = from the website: Reporting → Setup → "Runner key" (admin only)
 *   3. Run installDailyTrigger once and allow access. Run runNow to test.
 *
 * Vendor sheets: the runner owns one tab per vendor sheet (default "Parivestra report").
 * Each run rewrites the last DAYS_BACK days in that tab, so late corrections from the client flow through.
 */

var DAYS_BACK = 3;        // how many past days to (re)send each run
var TAIL_ROWS = 30000;    // only read the last N rows of big client sheets
var RUN_HOUR = 9;         // daily, around 9am (script time zone)

function runNow() { runAll_(); }

/**
 * TEST on old sheet copies: put the dates that exist in the copy, then Run.
 * Example: the Hypd copy has data till 08-12-2026 → TEST_FROM '2026-12-01', TEST_TO '2026-12-08'.
 */
var TEST_FROM = '2026-12-01';
var TEST_TO   = '2026-12-08';
function runTestDates() { runAll_({ from: TEST_FROM, to: TEST_TO }); }

function installDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runAll_') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('runAll_').timeBased().everyDays(1).atHour(RUN_HOUR).create();
  Logger.log('Daily trigger installed (around ' + RUN_HOUR + ':00).');
}

// ---------------------------------------------------------------------------

function runAll_(forceWindow) {
  var p = PropertiesService.getScriptProperties();
  var cfg = { url: p.getProperty('SUPABASE_URL'), anon: p.getProperty('SUPABASE_ANON'), key: p.getProperty('RUNNER_KEY') };
  if (!cfg.url || !cfg.anon || !cfg.key) throw new Error('Set SUPABASE_URL, SUPABASE_ANON and RUNNER_KEY in Script properties.');

  var clients = rpc_(cfg, 'report_runner_config', { p_key: cfg.key });
  var window = (forceWindow && forceWindow.from) ? forceWindow : lastDays_(DAYS_BACK);
  Logger.log(clients.length + ' client sheet(s) to run.');

  clients.forEach(function (c) {
    var label = c.client + (c.account ? ' · ' + c.account : '');
    var src;
    try {
      src = readClient_(c, window);
      // to Parivestra OS (dashboard etc.) in batches
      for (var i = 0; i < src.ingest.length; i += 2000) {
        rpc_(cfg, 'report_ingest', {
          p_stream: c.id, p_rows: src.ingest.slice(i, i + 2000), p_source: 'apps_script',
          p_token: c.token, p_file: 'runner ' + window.from + '→' + window.to
        });
      }
      done_(cfg, c.id, null, 'ok', src.ingest.length, '');
      Logger.log(label + ': ' + src.ingest.length + ' row(s) read, ' + src.dupes + ' duplicate row(s) skipped.');
    } catch (e) {
      done_(cfg, c.id, null, 'error', null, String(e.message || e));
      Logger.log(label + ' FAILED: ' + e);
      return;
    }

    (c.vendors || []).forEach(function (v) {
      if (!v.sheet_url) return;                        // vendor without a sheet: email / CSV only
      try {
        if (v.pct === null || v.pct === undefined) throw new Error('Vendor % is not set');
        var n = writeVendor_(c, v, src, window);
        done_(cfg, null, v.id, 'ok', n, '');
        Logger.log('  → ' + v.name + ': ' + n + ' row(s) written.');
      } catch (e) {
        done_(cfg, null, v.id, 'error', null, String(e.message || e));
        Logger.log('  → ' + v.name + ' FAILED: ' + e);
      }
    });
  });
}

/** Reads the client tab; returns header, matching raw rows (+ their ISO date and clean ID), and rows to ingest. */
function readClient_(c, window) {
  var cols = c.columns || {};
  if (!cols.date || !cols.identifier || !cols.commission) {
    throw new Error('Columns not set (date, unique ID, commission). Fill them on the Setup page.');
  }
  var ss = SpreadsheetApp.openByUrl(c.source_url);
  var sh = c.source_tab ? ss.getSheetByName(c.source_tab) : ss.getSheets()[0];
  if (!sh) throw new Error('Tab "' + c.source_tab + '" not found in the client sheet');

  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (lastRow < 2) return { header: [], rows: [], ingest: [], idx: {} };
  var header = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  var start = Math.max(2, lastRow - TAIL_ROWS + 1);
  var values = sh.getRange(start, 1, lastRow - start + 1, lastCol).getValues();

  var idx = {
    date: col_(header, cols.date), id: col_(header, cols.identifier), comm: col_(header, cols.commission),
    sales: cols.sales ? col_(header, cols.sales) : -1, orders: cols.orders ? col_(header, cols.orders) : -1,
    filter: cols.filter_col ? col_(header, cols.filter_col) : -1
  };
  ['date', 'id', 'comm'].forEach(function (k) {
    if (idx[k] < 0) throw new Error('Column "' + ({ date: cols.date, id: cols.identifier, comm: cols.commission })[k] + '" not found in the client sheet');
  });
  var want = String(cols.filter_val || '').trim().toLowerCase();

  var rows = [], ingest = [], seen = {}, dupes = 0;
  values.forEach(function (r) {
    if (idx.filter >= 0 && want && String(r[idx.filter]).trim().toLowerCase() !== want) return;
    // Logic sheet step 6: a duplicate is the WHOLE row repeated, not one cell
    var key = JSON.stringify(r);
    if (seen[key]) { dupes++; return; }
    seen[key] = true;
    var d = isoDate_(r[idx.date]);
    if (!d || d < window.from || d > window.to) return;
    var id = cleanId_(r[idx.id]);
    rows.push({ raw: r, date: d, id: id });
    ingest.push({
      date: d, identifier: id,
      orders: idx.orders >= 0 ? String(r[idx.orders]) : '1',
      sales: idx.sales >= 0 ? String(r[idx.sales]) : '0',
      commission: String(r[idx.comm])
    });
  });
  return { header: header, rows: rows, ingest: ingest, idx: idx, dupes: dupes };
}

/** Writes one vendor's rows into its tab: same columns as the client sheet, commission replaced by the vendor's. */
function writeVendor_(c, v, src, window) {
  var ids = {};
  (v.ids || []).forEach(function (x) { ids[cleanId_(x)] = true; });
  var share = Number(c.client_share_pct || 100) / 100, pct = Number(v.pct) / 100;

  var out = src.rows.filter(function (x) { return ids[x.id]; }).map(function (x) {
    var r = x.raw.slice();
    r[src.idx.comm] = Math.round(num_(r[src.idx.comm]) * share * pct * 100) / 100;
    return r;
  });

  var ss = SpreadsheetApp.openByUrl(v.sheet_url);
  var tabName = v.tab || 'Parivestra report';
  var sh = ss.getSheetByName(tabName) || ss.insertSheet(tabName);
  var width = src.header.length;

  // keep rows outside this window, replace rows inside it
  var keep = [];
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(width, sh.getLastColumn())).getValues().forEach(function (r) {
      var d = isoDate_(r[src.idx.date]);
      if (!d || d < window.from || d > window.to) keep.push(r.slice(0, width));
    });
  }
  var all = keep.concat(out);
  all.sort(function (a, b) { return String(isoDate_(a[src.idx.date])).localeCompare(String(isoDate_(b[src.idx.date]))); });

  sh.clearContents();
  sh.getRange(1, 1, 1, width).setValues([src.header]).setFontWeight('bold');
  if (all.length) sh.getRange(2, 1, all.length, width).setValues(all);
  sh.setFrozenRows(1);
  return out.length;
}

// --- helpers ---------------------------------------------------------------

function rpc_(cfg, fn, body) {
  var res = UrlFetchApp.fetch(cfg.url.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: cfg.anon, Authorization: 'Bearer ' + cfg.anon },
    payload: JSON.stringify(body)
  });
  var code = res.getResponseCode(), text = res.getContentText();
  if (code >= 300) {
    var msg = text;
    try { msg = JSON.parse(text).message || text; } catch (e) {}
    throw new Error(fn + ': ' + msg);
  }
  return text ? JSON.parse(text) : null;
}

function done_(cfg, stream, dest, status, rows, detail) {
  try {
    rpc_(cfg, 'report_runner_done', { p_key: cfg.key, p_stream: stream, p_dest: dest, p_status: status, p_rows: rows, p_detail: detail });
  } catch (e) { Logger.log('could not report status: ' + e); }
}

function col_(header, name) {
  var n = String(name).trim().toLowerCase();
  for (var i = 0; i < header.length; i++) if (String(header[i]).trim().toLowerCase() === n) return i;
  return -1;
}

function cleanId_(v) { return String(v === null || v === undefined ? '' : v).replace(/\s+/g, '').toLowerCase(); }

function num_(v) {
  if (typeof v === 'number') return v;
  var n = parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? 0 : n;
}

/** Date cell → 'yyyy-mm-dd'. Accepts real dates, dd-mm-yyyy, dd/mm/yyyy and yyyy-mm-dd. */
function isoDate_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = String(v || '').trim(), m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + pad_(m[2]) + '-' + pad_(m[3]);
  if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/))) return m[3] + '-' + pad_(m[2]) + '-' + pad_(m[1]);
  return null;
}
function pad_(x) { return ('0' + x).slice(-2); }

function lastDays_(n) {
  var tz = Session.getScriptTimeZone(), today = new Date();
  var from = new Date(today.getTime() - n * 86400000);
  return { from: Utilities.formatDate(from, tz, 'yyyy-MM-dd'), to: Utilities.formatDate(today, tz, 'yyyy-MM-dd') };
}
