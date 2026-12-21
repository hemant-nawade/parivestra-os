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
 *   3. Run installDailyTrigger once and allow access (Sheets + Gmail). It wakes up hourly: each account runs at
 *      its own run time from the Setup page, and due vendor emails go out (daily by default). "Send now" on the
 *      website is picked up within 5 minutes. Nothing else to run, ever. runNow tests every account right away.
 *
 * Vendor sheets: the runner owns one tab per vendor sheet (default "Parivestra report").
 * Each run rewrites the last DAYS_BACK days in that tab, so late corrections from the client flow through.
 * Big client sheets: only the needed dates are read (date column first, from the bottom), CHUNK rows at a time.
 * Dates go to the vendor sheet as text exactly as the client shows them, so time zones never shift a date.
 *
 * AppsFlyer accounts (Type 3, an app ID instead of a client sheet) work like the Business Snapshot script:
 * one aggregated "partners by date" report per app per day (plus one for retargeting if switched on),
 * count each vendor PID's paid events, × ₹ rate per event, and REPLACE those days in Parivestra OS
 * (AppsFlyer keeps correcting recent days). Script property needed: APPSFLYER_TOKEN.
 */

var DAYS_BACK = 2;        // how many past days to (re)send each run (Hypd adds ~2 lakh rows a day, keep this small)
var CHUNK = 20000;        // rows read per step, so big sheets never load at once
var MAX_MINUTES = 5;      // Apps Script stops at 6 min; we stop cleanly before that and show ❌ with the reason

// AppsFlyer (Type 3 accounts). The API token lives ONLY in Script properties as APPSFLYER_TOKEN.
// AppsFlyer bans IPs that send too many requests, so each app is called at most AF_MAX_CALLS_PER_DAY times a day.
var AF_URL = 'https://hq1.appsflyer.com/api/agg-data/export/app/';
var AF_RAW_URL = 'https://hq1.appsflyer.com/api/raw-data/export/app/';   // raw data reports (in-app events, Protect360)
var AF_MAX_CALLS_PER_DAY = 3;
var EMAIL_DAYS_BACK = 7;            // email reports: re-read the last 7 days each run (statuses can change)

function runNow() { runAll_({ all: true }); }   // every account now, whatever its run time

/**
 * TEST on old sheet copies: put the dates that exist in the copy, then Run.
 * Example: the Hypd copy has data till 08-12-2026 → TEST_FROM '2026-12-01', TEST_TO '2026-12-08'.
 */
var TEST_FROM = '2026-12-01';
var TEST_TO   = '2026-12-08';
function runTestDates() { runAll_({ from: TEST_FROM, to: TEST_TO }); }

/**
 * Wakes up every hour. Each account runs once a day at ITS OWN run time (set per account on the Setup page,
 * India time), because every client refreshes its sheet at a different hour.
 */
function installDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var f = t.getHandlerFunction();
    if (f === 'runAll_' || f === 'hourly_' || f === 'sendNowCheck_') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('hourly_').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('sendNowCheck_').timeBased().everyMinutes(5).create();
  Logger.log('Triggers installed: data + due emails every hour (each account at its own time), "Send now" emails every 5 minutes.');
}
function hourly_() { runAll_(); mailLocked_(false); }
function sendNowCheck_() { runRequested_(); mailLocked_(true); }
/** Sends every email that is due now (or only the "Send now" ones). Safe to run any time: nothing is sent twice. */
function sendEmailsNow() { sendMails_(false); }

// ---------------------------------------------------------------------------

function runAll_(forceWindow) {
  var p = PropertiesService.getScriptProperties();
  var cfg = { url: p.getProperty('SUPABASE_URL'), anon: p.getProperty('SUPABASE_ANON'), key: p.getProperty('RUNNER_KEY') };
  if (!cfg.url || !cfg.anon || !cfg.key) throw new Error('Set SUPABASE_URL, SUPABASE_ANON and RUNNER_KEY in Script properties.');

  var clients = rpc_(cfg, 'report_runner_config', { p_key: cfg.key });
  var todayKey = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  p.getKeys().forEach(function (k) { if (k.indexOf('AFCALLS|') === 0 && k.slice(-10) !== todayKey) p.deleteProperty(k); });
  var window = (forceWindow && forceWindow.from) ? forceWindow : lastDays_(DAYS_BACK);
  if (forceWindow && forceWindow.ids) clients = clients.filter(function (c) { return forceWindow.ids.indexOf(c.id) >= 0; });
  var runEverything = !!(forceWindow && (forceWindow.all || forceWindow.from));
  var hourNow = Number(Utilities.formatDate(new Date(), 'Asia/Kolkata', 'H'));
  if (!runEverything) {
    clients = clients.filter(function (c) { return Number(c.run_hour == null ? 9 : c.run_hour) === hourNow; });
  }
  Logger.log(clients.length + ' client sheet(s) to run' + (runEverything ? '.' : ' at ' + hourNow + ':00 IST.'));

  clients.forEach(function (c) {
    var label = c.client + (c.account ? ' · ' + c.account : '');
    var src;
    try {
      if (c.af) {
        src = readAppsFlyer_(c, window);
        rpc_(cfg, 'report_replace_window', { p_key: cfg.key, p_stream: c.id, p_from: window.from, p_to: window.to });
      } else if (c.email_query) {
        var ew = (forceWindow && forceWindow.from) ? window : lastDays_(EMAIL_DAYS_BACK);
        src = readEmail_(c, ew);
        rpc_(cfg, 'report_replace_window', { p_key: cfg.key, p_stream: c.id, p_from: ew.from, p_to: ew.to });
        src.window = ew;
      } else {
        src = readClient_(c, window);
      }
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
        var n = writeVendor_(c, v, src, src.window || window);
        done_(cfg, null, v.id, 'ok', n, '');
        Logger.log('  → ' + v.name + ': ' + n + ' row(s) written.');
      } catch (e) {
        done_(cfg, null, v.id, 'error', null, String(e.message || e));
        Logger.log('  → ' + v.name + ' FAILED: ' + e);
      }
    });
  });
}

/** AppsFlyer: one aggregated report per app (and one more for retargeting), only our vendors' PIDs kept. */
function readAppsFlyer_(c, window) {
  var token = PropertiesService.getScriptProperties().getProperty('APPSFLYER_TOKEN');
  if (!token) throw new Error('Add APPSFLYER_TOKEN in Script properties (the key from the Business Snapshot script).');
  var af = c.af;
  var kind = af.report_type || 'aggregated';                    // aggregated | raw | p360
  if (kind !== 'p360' && (!af.events || !af.events.length)) throw new Error('No paid event set for this app on the Setup page.');
  if (kind !== 'p360' && (af.rate === null || af.rate === undefined)) throw new Error('Commission per event (₹) is not set on the Setup page.');

  var ours = {};
  (c.vendors || []).forEach(function (v) { (v.ids || []).forEach(function (x) { ours[cleanId_(x)] = true; }); });
  if (!Object.keys(ours).length) throw new Error('No vendor PIDs on this app yet. Add vendors with their media sources.');
  var camps = String(af.campaigns || '').trim();
  var campOk = {};
  var allCamps = !camps || camps.toUpperCase() === 'ALL';
  if (!allCamps) camps.split(',').forEach(function (x) { campOk[x.trim().toLowerCase()] = true; });
  if (kind !== 'aggregated') return readAfRaw_(af, kind, token, window, ours, allCamps, campOk);

  var totals = {};   // date|pid -> events
  [false].concat(af.reattr ? [true] : []).forEach(function (reattr) {
    var csv = afFetch_(af.app_id, token, window, reattr);
    if (!csv.length) return;
    var head = csv[0].map(function (h) { return String(h).replace(/^\uFEFF/, '').trim().toLowerCase(); });
    var iDate = head.indexOf('date');
    var iPid = findIdx_(head, ['media source (pid)', 'media source', 'media_source', 'pid']);
    var iCamp = findIdx_(head, ['campaign (c)', 'campaign', 'campaign name']);
    if (iDate < 0 || iPid < 0) throw new Error('AppsFlyer report has no Date / Media Source column');
    var iEvents = af.events.map(function (e) {
      var name = String(e).trim().toLowerCase();
      if (name === 'installs' || name === 'install') return head.indexOf('installs');
      var want = name + ' (' + (af.count_by === 'unique_users' ? 'unique users' : 'event counter') + ')';
      return head.indexOf(want);
    });
    var missing = af.events.filter(function (e, k) { return iEvents[k] < 0; });
    if (missing.length === af.events.length) {
      throw new Error('None of the paid events are in the AppsFlyer report: ' + af.events.join(', '));
    }
    for (var r = 1; r < csv.length; r++) {
      var row = csv[r];
      var pid = cleanId_(row[iPid]);
      if (!ours[pid]) continue;                                  // organic, client's own ads, other agencies
      if (!allCamps && iCamp >= 0 && !campOk[String(row[iCamp]).trim().toLowerCase()]) continue;
      var d = isoDate_(String(row[iDate]).slice(0, 10));
      if (!d || d < window.from || d > window.to) continue;
      var n = 0;
      iEvents.forEach(function (i) { if (i >= 0) n += num_(row[i]); });
      if (!n) continue;
      totals[d + '|' + pid] = (totals[d + '|' + pid] || 0) + n;
    }
  });

  var header = ['Date', 'Media Source (PID)', 'Paid events', 'Billing (Rs)', 'Commission (Rs)'];
  var rows = [], ingest = [];
  Object.keys(totals).sort().forEach(function (k) {
    var parts = k.split('|'), n = Math.round(totals[k] * 100) / 100;
    var comm = Math.round(n * Number(af.rate) * 100) / 100;
    var sales = Math.round(n * Number(af.sales_rate || 0) * 100) / 100;
    rows.push({ raw: [parts[0], parts[1], n, sales, comm], date: parts[0], id: parts[1] });
    ingest.push({ date: parts[0], identifier: parts[1], orders: String(n), sales: String(sales), commission: String(comm) });
  });
  return { header: header, rows: rows, ingest: ingest, idx: { date: 0, comm: 4 }, dupes: 0 };
}

/**
 * AppsFlyer RAW data (Krishna sir, 21 Dec): one row per event.
 *   raw  = in-app events report; p360 = Protect360 blocked in-app events (fraud).
 * Kept: our vendors' PIDs (Media Source) + the campaign filter + the paid events; counted per day and PID.
 */
function readAfRaw_(af, kind, token, window, ours, allCamps, campOk) {
  var names = (af.events || []).map(function (e) { return String(e).trim(); }).filter(Boolean);
  if (names.some(function (e) { return /^installs?$/i.test(e); })) throw new Error('Installs are not in the raw in-app events report. Use "Aggregated" for installs.');
  var wantEv = {};
  names.forEach(function (e) { wantEv[e.toLowerCase()] = true; });
  var csv = afFetch_(af.app_id, token, window, false, kind === 'p360' ? 'blocked_in_app_events_report' : 'in_app_events_report', names);
  var totals = {};
  if (csv.length) {
    var head = csv[0].map(function (h) { return String(h).replace(/^\uFEFF/, '').trim().toLowerCase(); });
    var iTime = findIdx_(head, ['event time', 'event_time']);
    var iName = findIdx_(head, ['event name', 'event_name']);
    var iPid = findIdx_(head, ['media source', 'media source (pid)', 'media_source', 'pid']);
    var iCamp = findIdx_(head, ['campaign', 'campaign (c)', 'campaign name']);
    if (iTime < 0 || iPid < 0) throw new Error('AppsFlyer raw report has no Event Time / Media Source column. Columns: ' + head.slice(0, 12).join(' | '));
    for (var r = 1; r < csv.length; r++) {
      var row = csv[r];
      var pid = cleanId_(row[iPid]);
      if (!ours[pid]) continue;
      if (names.length && iName >= 0 && !wantEv[String(row[iName]).trim().toLowerCase()]) continue;
      if (!allCamps && iCamp >= 0 && !campOk[String(row[iCamp]).trim().toLowerCase()]) continue;
      var d = isoDate_(String(row[iTime]).slice(0, 10));
      if (!d || d < window.from || d > window.to) continue;
      totals[d + '|' + pid] = (totals[d + '|' + pid] || 0) + 1;
    }
  }
  var rate = af.rate == null ? 0 : Number(af.rate);
  var header = ['Date', 'Media Source (PID)', kind === 'p360' ? 'Blocked events (Protect360)' : 'Paid events', 'Billing (Rs)', 'Commission (Rs)'];
  var rows = [], ingest = [];
  Object.keys(totals).sort().forEach(function (k) {
    var parts = k.split('|'), n = totals[k];
    var comm = Math.round(n * rate * 100) / 100;
    var sales = Math.round(n * Number(af.sales_rate || 0) * 100) / 100;
    rows.push({ raw: [parts[0], parts[1], n, sales, comm], date: parts[0], id: parts[1] });
    ingest.push({ date: parts[0], identifier: parts[1], orders: String(n), sales: String(sales), commission: String(comm) });
  });
  return { header: header, rows: rows, ingest: ingest, idx: { date: 0, comm: 4 }, dupes: 0 };
}

/** One AppsFlyer call, with a hard daily cap per app so we never look like a bot. */
function afFetch_(appId, token, window, reattr, rawKind, eventNames) {
  var props = PropertiesService.getScriptProperties();
  var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  var capKey = 'AFCALLS|' + appId + '|' + today;
  var used = Number(props.getProperty(capKey) || 0);
  if (used >= AF_MAX_CALLS_PER_DAY) {
    throw new Error('Safety stop: ' + appId + ' already called ' + used + ' times today. Try again tomorrow.');
  }
  props.setProperty(capKey, String(used + 1));
  var url = rawKind
    ? AF_RAW_URL + encodeURIComponent(appId) + '/' + rawKind + '/v5?from=' + window.from + '&to=' + window.to + '&timezone=Asia%2FKolkata' +
      (eventNames && eventNames.length ? '&event_name=' + encodeURIComponent(eventNames.join(',')) : '')
    : AF_URL + encodeURIComponent(appId) + '/partners_by_date_report/v5' +
      '?from=' + window.from + '&to=' + window.to + '&timezone=Asia%2FKolkata' + (reattr ? '&reattr=true' : '');
  var res = UrlFetchApp.fetch(url, { method: 'get', headers: { Authorization: 'Bearer ' + token, accept: 'text/csv' }, muteHttpExceptions: true });
  var code = res.getResponseCode();
  if (code === 401 || code === 403) throw new Error('AppsFlyer refused the token for ' + appId + ' (' + code + ').');
  if (code === 404) throw new Error('AppsFlyer app ' + appId + ' not found (404).');
  if (code === 429) throw new Error('AppsFlyer says too many requests (429). Stopped; do not run again today.');
  if (code === 400 && rawKind) throw new Error('AppsFlyer refused the raw report for ' + appId + ' (400). Check the app time zone is India, and that raw data (Pull API) is on for this app. ' + res.getContentText().slice(0, 120));
  if (code >= 300) throw new Error('AppsFlyer said ' + code + ': ' + res.getContentText().slice(0, 200));
  var text = res.getContentText();
  return text ? Utilities.parseCsv(text) : [];
}

function findIdx_(head, names) {
  for (var i = 0; i < names.length; i++) { var k = head.indexOf(names[i]); if (k >= 0) return k; }
  return -1;
}

/** Reads the client tab; returns header, matching raw rows (+ their ISO date and clean ID), and rows to ingest. */
function readClient_(c, window) {
  var cols = c.columns || {};
  if (!cols.date || !cols.identifier || !cols.commission) {
    throw new Error('Columns not set (date, unique ID, commission). Fill them on the Setup page.');
  }
  var t0 = Date.now();
  var ss = SpreadsheetApp.openByUrl(c.source_url);
  var tz = ss.getSpreadsheetTimeZone();            // dates are read in the client sheet's own time zone
  // Several tabs: type them with a comma on the Setup page (e.g. "Nykaa Beauty, Nykaa Fashion"); each is read, then joined.
  var tabs = String(c.source_tab || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  if (tabs.length <= 1) return readTab_(c, window, ss, tz, tabs[0] || '', t0);
  var all = null;
  tabs.forEach(function (name) {
    var one = readTab_(c, window, ss, tz, name, t0);
    if (!one.header.length) return;
    if (!all) { all = one; return; }
    // same columns as the first tab, matched by heading name (tabs may order columns differently)
    var map = all.header.map(function (h) { return col_(one.header, h); });
    one.rows.forEach(function (x) {
      all.rows.push({ raw: map.map(function (k) { return k < 0 ? '' : x.raw[k]; }), date: x.date, id: x.id });
    });
    one.ingest.forEach(function (x) { all.ingest.push(x); });
    all.dupes += one.dupes;
  });
  return all || { header: [], rows: [], ingest: [], idx: {}, dupes: 0 };
}

function readTab_(c, window, ss, tz, tabName, t0) {
  var cols = c.columns || {};
  var sh = tabName ? ss.getSheetByName(tabName) : ss.getSheets()[0];
  if (!sh) throw new Error('Tab "' + tabName + '" not found in the client sheet');

  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (lastRow < 2) return { header: [], rows: [], ingest: [], idx: {}, dupes: 0 };
  var header = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  var idx = {
    date: col_(header, cols.date), id: col_(header, cols.identifier), comm: col_(header, cols.commission),
    sales: cols.sales ? col_(header, cols.sales) : -1, orders: cols.orders ? col_(header, cols.orders) : -1,
    filter: cols.filter_col ? col_(header, cols.filter_col) : -1
  };
  ['date', 'id', 'comm'].forEach(function (k) {
    if (idx[k] < 0) throw new Error('Column "' + ({ date: cols.date, id: cols.identifier, comm: cols.commission })[k] + '" not found in tab "' + sh.getName() + '". Use the heading from row 1 or the column letter.');
  });
  var want = String(cols.filter_val || '').trim().toLowerCase();

  // 1. Find where the needed dates start: read ONLY the date column, from the bottom up, until a whole
  //    block is older than the window. New rows are added at the bottom, so this is a short walk.
  var start = 2, bottom = lastRow;
  while (bottom >= 2) {
    var top = Math.max(2, bottom - CHUNK + 1);
    var dates = sh.getRange(top, idx.date + 1, bottom - top + 1, 1).getValues();
    var anyInWindow = false;
    for (var i = 0; i < dates.length; i++) {
      var d0 = isoDate_(dates[i][0], tz);
      if (d0 && d0 >= window.from) { anyInWindow = true; break; }
    }
    if (!anyInWindow) { start = bottom + 1; break; }
    bottom = top - 1;
  }
  if (start > lastRow) return { header: header, rows: [], ingest: [], idx: idx, dupes: 0 };

  // 2. Read just those rows, CHUNK at a time. Keep only rows in the window (and the filter), drop the rest at once.
  var rows = [], ingest = [], seen = {}, dupes = 0;
  for (var r0 = start; r0 <= lastRow; r0 += CHUNK) {
    if ((Date.now() - t0) / 60000 > MAX_MINUTES) {
      throw new Error('Client sheet too big to finish in time (stopped at row ' + r0 + ' of ' + lastRow + '). Lower DAYS_BACK in the script.');
    }
    var n = Math.min(CHUNK, lastRow - r0 + 1);
    var block = sh.getRange(r0, 1, n, lastCol);
    var values = block.getValues();
    var shown = sh.getRange(r0, idx.date + 1, n, 1).getDisplayValues();   // the date exactly as the client sees it
    for (var j = 0; j < values.length; j++) {
      var r = values[j];
      if (idx.filter >= 0 && want && String(r[idx.filter]).trim().toLowerCase() !== want) continue;
      var d = isoDate_(r[idx.date], tz);
      if (!d || d < window.from || d > window.to) continue;
      // Logic sheet step 6: a duplicate is the WHOLE row repeated, not one cell
      var key = r.join('\u0001');
      if (seen[key]) { dupes++; continue; }
      seen[key] = true;
      var id = cleanId_(r[idx.id]);
      var raw = r.slice();
      raw[idx.date] = shown[j][0];                   // keep the date as text, so no time zone can shift it
      rows.push({ raw: raw, date: d, id: id });
      ingest.push({
        date: d, identifier: id,
        orders: idx.orders >= 0 ? String(r[idx.orders]) : '1',
        sales: idx.sales >= 0 ? String(r[idx.sales]) : '0',
        commission: String(r[idx.comm])
      });
    }
  }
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

  // keep rows outside this window, replace rows inside it (dates read as text, exactly as written)
  var keep = [];
  if (sh.getLastRow() > 1) {
    var n = sh.getLastRow() - 1, w = Math.max(width, sh.getLastColumn());
    var vals = sh.getRange(2, 1, n, w).getValues();
    var shownDates = sh.getRange(2, src.idx.date + 1, n, 1).getDisplayValues();
    vals.forEach(function (r, i) {
      var d = isoDate_(shownDates[i][0]);
      if (!d || d < window.from || d > window.to) { var k = r.slice(0, width); k[src.idx.date] = shownDates[i][0]; keep.push(k); }
    });
  }
  var all = keep.concat(out);
  all.sort(function (a, b) { return String(isoDate_(a[src.idx.date])).localeCompare(String(isoDate_(b[src.idx.date]))); });

  sh.clearContents();
  sh.getRange(1, 1, 1, width).setValues([src.header]).setFontWeight('bold');
  // date column is plain text: the vendor sheet's time zone can never move a date by a day
  sh.getRange(1, src.idx.date + 1, Math.max(all.length + 1, 2), 1).setNumberFormat('@');
  if (all.length) sh.getRange(2, 1, all.length, width).setValues(all);
  sh.setFrozenRows(1);
  return out.length;
}

// --- client report that arrives by email (Zoho / UpPromote scheduled export) ---

/**
 * Finds the newest email in this account's Gmail that matches the account's "Gmail search"
 * (set on the website), reads its CSV attachment and returns rows like a client sheet.
 * If the file has no commission column, ₹ per row (Setup) × orders is used.
 */
function readEmail_(c, window) {
  var cols = c.columns || {};
  if (!cols.date || !cols.identifier) throw new Error('Columns not set (date, unique ID). Fill them on the Setup page.');
  var rate = Number(c.rate || 0);
  if (!cols.commission && !(rate > 0)) throw new Error('Set the commission column, or ₹ per row, on the Setup page.');

  var threads = GmailApp.search(c.email_query + ' has:attachment newer_than:10d', 0, 20);
  var best = null;
  threads.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      m.getAttachments().forEach(function (a) {
        var name = a.getName() || '';
        if (!/\.(csv|xlsx)$/i.test(name) && a.getContentType() !== 'text/csv') return;
        if (!best || m.getDate() > best.when) best = { when: m.getDate(), att: a, name: name, subject: m.getSubject() };
      });
    });
  });
  if (!best) throw new Error('No email with a CSV file in the last 10 days for: ' + c.email_query + '. Check the scheduled export, or the Gmail search on Setup.');

  var table = /\.xlsx$/i.test(best.name) ? xlsxTable_(best.att, cols.sheet_name)
    : Utilities.parseCsv(best.att.getDataAsString().replace(/^\uFEFF/, ''));
  var want = String(cols.date).trim().toLowerCase(), hr = -1;
  for (var i = 0; i < Math.min(15, table.length); i++) {
    if (table[i].some(function (h) { return String(h).trim().toLowerCase() === want; })) { hr = i; break; }
  }
  if (hr < 0) throw new Error('Column "' + cols.date + '" not found in ' + best.name + ' (from "' + best.subject + '")');
  var header = table[hr].map(function (h) { return String(h).trim(); });
  var idx = {
    date: col_(header, cols.date), id: col_(header, cols.identifier),
    comm: cols.commission ? col_(header, cols.commission) : -1,
    sales: cols.sales ? col_(header, cols.sales) : -1, orders: cols.orders ? col_(header, cols.orders) : -1,
    filter: cols.filter_col ? col_(header, cols.filter_col) : -1
  };
  if (idx.id < 0) throw new Error('Column "' + cols.identifier + '" not found in ' + best.name);
  if (cols.commission && idx.comm < 0) throw new Error('Column "' + cols.commission + '" not found in ' + best.name);
  var addComm = idx.comm < 0;
  if (addComm) { header.push('Commission (Rs)'); idx.comm = header.length - 1; }
  var fv = String(cols.filter_val || '').trim().toLowerCase();

  var rows = [], ingest = [], seen = {}, dupes = 0;
  for (var r = hr + 1; r < table.length; r++) {
    var row = table[r].slice(0, header.length - (addComm ? 1 : 0));
    if (idx.filter >= 0 && fv && String(row[idx.filter]).trim().toLowerCase() !== fv) continue;
    var d = anyDate_(row[idx.date]);
    if (!d || d < window.from || d > window.to) continue;
    var key = row.join('\u0001');
    if (seen[key]) { dupes++; continue; }
    seen[key] = true;
    var orders = idx.orders >= 0 ? num_(row[idx.orders]) : 1;
    var comm = addComm ? Math.round(orders * rate * 100) / 100 : num_(row[idx.comm]);
    if (addComm) row.push(comm);
    row[idx.date] = d;                                  // vendor sheet gets a clean date (yyyy-mm-dd)
    var id = cleanId_(row[idx.id]);
    rows.push({ raw: row, date: d, id: id });
    ingest.push({ date: d, identifier: id, orders: String(orders),
      sales: idx.sales >= 0 ? String(row[idx.sales]) : '0', commission: String(comm) });
  }
  Logger.log('  file: ' + best.name + ' (' + Utilities.formatDate(best.when, 'Asia/Kolkata', 'd MMM, h:mm a') + ')');
  return { header: header, rows: rows, ingest: ingest, idx: idx, dupes: dupes };
}

/**
 * Excel attachment → rows. Needs the Drive service: Apps Script left menu → Services (+) → Drive API → Add.
 * The file is turned into a temporary Google Sheet, read (the saved tab, else the biggest), then deleted.
 */
function xlsxTable_(blob, sheetName) {
  if (typeof Drive === 'undefined') throw new Error('Excel in email: turn on the Drive service once (Apps Script → Services + → Drive API → Add).');
  var f = Drive.Files.create({ name: 'parivestra-tmp-' + Date.now(), mimeType: MimeType.GOOGLE_SHEETS }, blob.copyBlob());
  try {
    var ss = SpreadsheetApp.openById(f.id), tz = ss.getSpreadsheetTimeZone();
    var sheets = ss.getSheets(), sh = null;
    if (sheetName) sh = ss.getSheetByName(sheetName);
    if (!sh) sh = sheets.sort(function (a, b) { return b.getLastRow() - a.getLastRow(); })[0];
    return sh.getDataRange().getValues().map(function (r) {
      return r.map(function (v) { return v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v == null ? '' : v).trim(); });
    });
  } finally {
    try { DriveApp.getFileById(f.id).setTrashed(true); } catch (e) {}
  }
}

/** Dates as exports write them: 2026-12-10, 10/12/2026, 10-Dec-2026, Dec 10, 2026. */
function anyDate_(v) {
  var d = isoDate_(v);
  if (d) return d;
  var s = String(v || '').trim(), m;
  var mon = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  if ((m = s.match(/^(\d{1,2})[\s\-\/]([A-Za-z]{3})[A-Za-z]*[\s\-\/,]+(\d{4})/)) && mon[m[2].toLowerCase()]) return m[3] + '-' + pad_(mon[m[2].toLowerCase()]) + '-' + pad_(m[1]);
  if ((m = s.match(/^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/)) && mon[m[1].toLowerCase()]) return m[3] + '-' + pad_(mon[m[1].toLowerCase()]) + '-' + pad_(m[2]);
  return null;
}

// --- emails (Reports → Email on the website) ---------------------------------

/**
 * Instant "Send now": deploy this project as a Web app (Deploy → New deployment → Web app,
 * Execute as: Me, Who has access: Anyone) and paste the /exec link on the website (Setup → Runner key).
 * The link only sends emails already queued with "Send now" on the website; it holds no key.
 */
function doPost(e) { runRequested_(); mailLocked_(true); return ContentService.createTextOutput('ok'); }
function doGet(e) { return ContentService.createTextOutput('Parivestra runner is live.'); }

/** "Run now" pressed on the website (Setup): run just those accounts, now. */
function runRequested_() {
  var lock = LockService.getUserLock();             // separate from the mail lock, so emails never wait for a run
  if (!lock.tryLock(30000)) return;                 // another "Run now" is busy; the 5-minute check picks it up
  try {
    var p = PropertiesService.getScriptProperties();
    var cfg = { url: p.getProperty('SUPABASE_URL'), anon: p.getProperty('SUPABASE_ANON'), key: p.getProperty('RUNNER_KEY') };
    var ids = rpc_(cfg, 'report_take_run_requests', { p_key: cfg.key }) || [];
    if (ids.length) { Logger.log('Run now: ' + ids.length + ' account(s).'); runAll_({ all: true, ids: ids }); }
  } finally { lock.releaseLock(); }
}

/** One mail run at a time, so the instant link and the 5-minute check never send the same email twice. */
function mailLocked_(onlyRequested) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try { sendMails_(onlyRequested); } finally { lock.releaseLock(); }
}

function sendMails_(onlyRequested) {
  var p = PropertiesService.getScriptProperties();
  var cfg = { url: p.getProperty('SUPABASE_URL'), anon: p.getProperty('SUPABASE_ANON'), key: p.getProperty('RUNNER_KEY') };
  if (!cfg.url || !cfg.anon || !cfg.key) throw new Error('Set SUPABASE_URL, SUPABASE_ANON and RUNNER_KEY in Script properties.');
  var jobs = rpc_(cfg, 'report_mail_jobs_all', { p_key: cfg.key, p_only_requested: !!onlyRequested }) || [];
  jobs.forEach(function (j) {
    try {
      var opts = { name: j.sender_name || 'Parivestra delivery team' };
      if (j.cc && j.cc.length) opts.cc = j.cc.join(',');
      if (j.attach_csv) opts.attachments = [Utilities.newBlob('\uFEFF' + mailCsv_(j.rows), 'text/csv', j.file_name)];
      opts.htmlBody = mailHtml_(j);                       // the report is in the email itself (no sheet needed)
      MailApp.sendEmail(j.to.join(','), j.subject, j.body, opts);
      rpc_(cfg, 'report_mail_done_runner', { p_key: cfg.key, p_schedule: j.schedule_id, p_period: j.period, p_ok: true, p_rows: (j.rows || []).length, p_error: '' });
      Logger.log('Email sent: ' + j.subject + ' → ' + j.to.join(', ') + (j.manual ? ' (Send now)' : ''));
    } catch (e) {
      try { rpc_(cfg, 'report_mail_done_runner', { p_key: cfg.key, p_schedule: j.schedule_id, p_period: j.period, p_ok: false, p_rows: 0, p_error: String(e.message || e) }); } catch (x) {}
      Logger.log('Email FAILED: ' + j.subject + ': ' + e);
    }
  });
  if (jobs.length || !onlyRequested) Logger.log(jobs.length + ' email(s) processed.');
}

/** The email body plus the report as a table, so the vendor reads it without opening anything. */
function mailHtml_(j) {
  var esc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var rows = j.rows || [], MAX = 300;
  var td = 'style="border:1px solid #ddd;padding:4px 8px;text-align:';
  var html = '<div style="font-family:Arial,sans-serif;font-size:14px">' + esc(j.body).replace(/\n/g, '<br>') + '<br><br>';
  if (rows.length) {
    html += '<table style="border-collapse:collapse;font-size:13px"><tr style="background:#f3f3f3">' +
      ['Date', 'Tracking ID / PID', 'Orders', 'Order value', 'Commission'].map(function (h, i) { return '<th ' + td + (i < 2 ? 'left' : 'right') + '">' + h + '</th>'; }).join('') + '</tr>';
    rows.slice(0, MAX).forEach(function (r) {
      html += '<tr><td ' + td + 'left">' + esc(r.row_date) + '</td><td ' + td + 'left">' + esc(r.identifier) + '</td><td ' + td + 'right">' + esc(r.orders) +
        '</td><td ' + td + 'right">' + esc(r.sales) + '</td><td ' + td + 'right">' + esc(r.partner_commission) + '</td></tr>';
    });
    html += '</table>';
    if (rows.length > MAX) html += '<p>Showing the first ' + MAX + ' of ' + rows.length + ' rows' + (j.attach_csv ? ' — the full report is attached as CSV.' : '.') + '</p>';
  }
  return html + '</div>';
}

function mailCsv_(rows) {
  var head = ['Date', 'Tracking ID / PID', 'Orders', 'Order value', 'Partner commission', 'Partner %'];
  var esc = function (v) { var s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  var lines = [head.join(',')];
  (rows || []).forEach(function (r) {
    lines.push([r.row_date, r.identifier, r.orders, r.sales, r.partner_commission, r.pass_pct].map(esc).join(','));
  });
  return lines.join('\n');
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

/** Column by heading (any capitals), or by letter ("G", "AB") when no heading has that name. */
function col_(header, name) {
  var n = String(name).trim().toLowerCase();
  for (var i = 0; i < header.length; i++) if (String(header[i]).trim().toLowerCase() === n) return i;
  if (/^[a-z]{1,2}$/.test(n)) {
    var k = 0;
    for (var j = 0; j < n.length; j++) k = k * 26 + (n.charCodeAt(j) - 96);
    if (k - 1 < header.length) return k - 1;
  }
  return -1;
}

function cleanId_(v) { return String(v === null || v === undefined ? '' : v).replace(/\s+/g, '').toLowerCase(); }

function num_(v) {
  if (typeof v === 'number') return v;
  var n = parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? 0 : n;
}

/** Date cell → 'yyyy-mm-dd'. Accepts real dates, dd-mm-yyyy, dd/mm/yyyy and yyyy-mm-dd. */
function isoDate_(v, tz) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, tz || 'Asia/Kolkata', 'yyyy-MM-dd');
  var s = String(v || '').trim(), m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + pad_(m[2]) + '-' + pad_(m[3]);
  if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/))) return m[3] + '-' + pad_(m[2]) + '-' + pad_(m[1]);
  return null;
}
function pad_(x) { return ('0' + x).slice(-2); }

function lastDays_(n) {
  var tz = 'Asia/Kolkata', today = new Date();
  var from = new Date(today.getTime() - n * 86400000);
  return { from: Utilities.formatDate(from, tz, 'yyyy-MM-dd'), to: Utilities.formatDate(today, tz, 'yyyy-MM-dd') };
}
