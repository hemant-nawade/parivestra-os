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
 * or a raw / Protect360 report. Kept: the campaign name filter and the vendors' PIDs. Vendors get it by EMAIL only
 * (no Google Sheet, no commission). Those days are REPLACED in Parivestra OS
 * (AppsFlyer keeps correcting recent days). Script property needed: APPSFLYER_TOKEN.
 */

var DAYS_BACK = 2;        // how many past days to (re)send each run (Hypd adds ~2 lakh rows a day, keep this small)
var CHUNK = 20000;        // rows read per step, so big sheets never load at once
var MAX_MINUTES = 5;      // Apps Script stops at 6 min; we stop cleanly before that and show ❌ with the reason

// AppsFlyer (Type 3 accounts). The API token lives ONLY in Script properties as APPSFLYER_TOKEN.
// Too many requests get blocked by AppsFlyer, so each app has a daily cap (AF_MAX_CALLS).
var AF_URL = 'https://hq1.appsflyer.com/api/agg-data/export/app/';
var AF_RAW_URL = 'https://hq1.appsflyer.com/api/raw-data/export/app/';   // raw data reports (in-app events, Protect360)
// AppsFlyer's own daily quota per app is 24 (aggregated) and 12 (raw in-app events). We stop a little before it.
var AF_MAX_CALLS = { aggregated: 20, raw: 10 };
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

    if (c.af) return;                                  // AppsFlyer: vendors get the report by email only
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

/**
 * AppsFlyer account: pulls one report and keeps only our vendors' PIDs + the campaign names. Report type (Setup page):
 *   aggregated = "partners by date" (counts per day; one more call for retargeting if switched on)
 *   raw        = in-app events, one line per event · p360 = Protect360 blocked in-app events
 * Commission is optional: if ₹ per event is set it fills the dashboard; vendors never see it.
 */
function readAppsFlyer_(c, window) {
  var token = PropertiesService.getScriptProperties().getProperty('APPSFLYER_TOKEN');
  if (!token) throw new Error('Add APPSFLYER_TOKEN in Script properties (the key from the Business Snapshot script).');
  var af = c.af, kind = af.report_type || 'aggregated';
  var names = (af.events || []).map(function (e) { return String(e).trim(); }).filter(Boolean);
  if (kind !== 'p360' && !names.length) throw new Error('No event set for this app on the Setup page.');

  var accCamps = campSet_(af.campaigns), ours = {};               // PID -> that vendor's own campaign filter
  (c.vendors || []).forEach(function (v) {
    var set = campSet_(v.campaigns);
    (v.ids || []).forEach(function (x) { ours[cleanId_(x)] = { camps: set }; });
  });
  if (!Object.keys(ours).length) throw new Error('No vendor PIDs on this app yet. Add vendors with their media sources.');
  function keep(pid, camp) {
    var o = ours[pid], k = String(camp).trim().toLowerCase();
    return !!o && (!accCamps || !!accCamps[k]) && (!o.camps || !!o.camps[k]);
  }

  var totals = {}, order = [];                                    // one line per day/time + PID + campaign + event
  function add(d, time, pid, camp, ev, n) {
    var key = [d, time, pid, camp, ev].join('\u0001');
    if (!totals[key]) { totals[key] = { d: d, time: time, pid: pid, camp: camp, ev: ev, n: 0 }; order.push(key); }
    totals[key].n += n;
  }
  if (kind === 'aggregated') {
    [false].concat(af.reattr ? [true] : []).forEach(function (reattr) {
      var csv = afFetch_(af.app_id, token, window, reattr);
      if (!csv.length) return;
      var head = afHead_(csv);
      var iDate = head.indexOf('date');
      var iPid = findIdx_(head, ['media source (pid)', 'media source', 'media_source', 'pid']);
      var iCamp = findIdx_(head, ['campaign (c)', 'campaign', 'campaign name']);
      if (iDate < 0 || iPid < 0) throw new Error('AppsFlyer report has no Date / Media Source column');
      if (iCamp < 0 && (accCamps || (c.vendors || []).some(function (v) { return campSet_(v.campaigns); }))) throw new Error('AppsFlyer report has no Campaign column, so the campaign name filter cannot work.');
      var iEvents = names.map(function (e) {
        var name = e.toLowerCase();
        if (name === 'installs' || name === 'install') return head.indexOf('installs');
        return head.indexOf(name + ' (' + (af.count_by === 'unique_users' ? 'unique users' : 'event counter') + ')');
      });
      if (iEvents.every(function (i) { return i < 0; })) throw new Error('None of the events are in the AppsFlyer report: ' + names.join(', '));
      for (var r = 1; r < csv.length; r++) {
        var row = csv[r], pid = cleanId_(row[iPid]), camp = iCamp >= 0 ? String(row[iCamp]).trim() : '';
        if (!keep(pid, camp)) continue;                           // organic, client's own ads, other agencies
        var d = isoDate_(String(row[iDate]).slice(0, 10));
        if (!d || d < window.from || d > window.to) continue;
        iEvents.forEach(function (i, k) { var n = i >= 0 ? num_(row[i]) : 0; if (n) add(d, '', pid, camp, names[k], n); });
      }
    });
  } else {
    if (names.some(function (e) { return /^installs?$/i.test(e); })) throw new Error('Installs are not in the raw in-app events report. Use "Aggregated" for installs.');
    var wantEv = {};
    names.forEach(function (e) { wantEv[e.toLowerCase()] = true; });
    var raw = afFetch_(af.app_id, token, window, false, kind === 'p360' ? 'blocked_in_app_events_report' : 'in_app_events_report', names);
    if (raw.length) {
      var h = afHead_(raw);
      var iTime = findIdx_(h, ['event time', 'event_time']), iName = findIdx_(h, ['event name', 'event_name']);
      var jPid = findIdx_(h, ['media source', 'media source (pid)', 'media_source', 'pid']);
      var jCamp = findIdx_(h, ['campaign', 'campaign (c)', 'campaign name']);
      if (iTime < 0 || jPid < 0 || iName < 0 || jCamp < 0) throw new Error('AppsFlyer raw report has no Event Time / Event Name / Media Source / Campaign column. Columns: ' + h.slice(0, 12).join(' | '));
      for (var q = 1; q < raw.length; q++) {
        var x = raw[q];
        if (x.length < h.length / 2) continue;                    // blank last line
        var p2 = cleanId_(x[jPid]), c2 = String(x[jCamp]).trim(), e2 = String(x[iName]).trim();
        if (!keep(p2, c2) || (names.length && !wantEv[e2.toLowerCase()])) continue;
        var d2 = isoDate_(String(x[iTime]).slice(0, 10));
        if (!d2 || d2 < window.from || d2 > window.to) continue;
        add(d2, String(x[iTime]).trim(), p2, c2, e2, 1);
      }
    }
  }

  var ingest = order.sort().map(function (k) {
    var t = totals[k], n = Math.round(t.n * 100) / 100;
    return { date: t.d, time: t.time, identifier: t.pid, campaign: t.camp, event: t.ev, orders: String(n),
             sales: String(Math.round(n * Number(af.sales_rate || 0) * 100) / 100),
             commission: String(Math.round(n * Number(af.rate || 0) * 100) / 100) };
  });
  return { header: [], rows: [], ingest: ingest, idx: {}, dupes: 0 };
}

/** "a, b" → {a: true, b: true}; empty or ALL → null (no filter). */
function campSet_(text) {
  var t = String(text || '').trim();
  if (!t || t.toUpperCase() === 'ALL') return null;
  var set = {};
  t.split(',').forEach(function (x) { if (x.trim()) set[x.trim().toLowerCase()] = true; });
  return set;
}
function afHead_(csv) { return csv[0].map(function (h) { return String(h).replace(/^\uFEFF/, '').trim().toLowerCase(); }); }

/** One AppsFlyer call, with a hard daily cap per app so we never look like a bot. */
function afFetch_(appId, token, window, reattr, rawKind, eventNames) {
  var props = PropertiesService.getScriptProperties();
  var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  var cap = rawKind ? AF_MAX_CALLS.raw : AF_MAX_CALLS.aggregated;
  var capKey = 'AFCALLS|' + appId + '|' + (rawKind || 'aggregated') + '|' + today;
  var used = Number(props.getProperty(capKey) || 0);
  if (used >= cap) {
    throw new Error('Safety stop: ' + appId + ' already called ' + used + ' times today (AppsFlyer allows ' + (rawKind ? 12 : 24) + ' a day). Try again tomorrow.');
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
  if (code === 429) throw new Error('AppsFlyer says too many requests (429). Wait a few minutes; if it comes again, try tomorrow.');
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
  if (!cols.date || !cols.identifier) {
    throw new Error('Columns not set (date, unique ID). Fill them on the Setup page.');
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
    date: col_(header, cols.date), id: col_(header, cols.identifier), comm: cols.commission ? col_(header, cols.commission) : -1,
    sales: cols.sales ? col_(header, cols.sales) : -1, orders: cols.orders ? col_(header, cols.orders) : -1,
    filter: cols.filter_col ? col_(header, cols.filter_col) : -1
  };
  ['date', 'id', 'comm', 'sales'].forEach(function (k) {
    if (idx[k] < 0 && ({ comm: cols.commission, sales: cols.sales, date: 1, id: 1 })[k]) throw new Error('Column "' + ({ date: cols.date, id: cols.identifier, comm: cols.commission, sales: cols.sales })[k] + '" not found in tab "' + sh.getName() + '". Use the heading from row 1 or the column letter.');
  });
  // no commission column in the sheet: add one, = the account's % of the order value (Setup), else 0
  var addComm = idx.comm < 0;
  if (addComm) { idx.comm = header.length; header = header.concat(['Commission']); }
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
      if (addComm) raw[idx.comm] = idx.sales >= 0 && c.sales_pct != null ? Math.round(num_(r[idx.sales]) * Number(c.sales_pct)) / 100 : 0;
      raw[idx.date] = shown[j][0];                   // keep the date as text, so no time zone can shift it
      rows.push({ raw: raw, date: d, id: id });
      ingest.push({
        date: d, identifier: id,
        orders: idx.orders >= 0 ? String(r[idx.orders]) : '1',
        sales: idx.sales >= 0 ? String(r[idx.sales]) : '0',
        commission: String(raw[idx.comm])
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

  if (v.basis === 'sales' && !(src.idx.sales >= 0)) throw new Error('This vendor gets a % of the order value: set the Sales / order value column on the Setup page.');
  var out = src.rows.filter(function (x) { return ids[x.id]; }).map(function (x) {
    var r = x.raw.slice();
    r[src.idx.comm] = Math.round((v.basis === 'sales' ? num_(r[src.idx.sales]) * pct : num_(r[src.idx.comm]) * share * pct) * 100) / 100;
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
    var jobs = rpc_(cfg, 'report_take_run_jobs', { p_key: cfg.key }) || [], plain = [];
    jobs.forEach(function (j) { if (!j.from) plain.push(j.id); });
    if (plain.length) { Logger.log('Run now: ' + plain.length + ' account(s).'); runAll_({ all: true, ids: plain }); }
    jobs.forEach(function (j) {                       // "Run for dates": each account with its own dates
      if (j.from) { Logger.log('Run for dates: ' + j.from + ' → ' + j.to); runAll_({ from: j.from, to: j.to, ids: [j.id] }); }
    });
    vendorSheets_(cfg, jobs.map(function (j) { return j.id; }));
  } finally { lock.releaseLock(); }
}

/**
 * Upload / portal-helper accounts: each vendor's own Google Sheet, refreshed after every new file.
 * No sheet yet → it is created here (owner = this Google account; share it with the vendor yourself).
 * The tab (default "Parivestra report") is rewritten each time with this month + last month.
 */
function vendorSheets_(cfg, ids) {
  (rpc_(cfg, 'report_sheet_jobs', { p_key: cfg.key, p_streams: ids || [] }) || []).forEach(function (j) {
    var label = j.client + (j.account ? ' · ' + j.account : '') + ' → ' + j.vendor;
    try {
      var ss, tab = j.tab || 'Parivestra report';
      if (j.sheet_url) ss = SpreadsheetApp.openByUrl(j.sheet_url);
      else {
        ss = SpreadsheetApp.create('Parivestra <> ' + j.vendor + ' | ' + j.client + (j.account ? ' ' + j.account : ''));
        ss.getSheets()[0].setName(tab);
        rpc_(cfg, 'report_sheet_created', { p_key: cfg.key, p_dest: j.id, p_url: ss.getUrl() });
      }
      var data = rpc_(cfg, 'report_sheet_rows', { p_key: cfg.key, p_dest: j.id });
      var width = data.columns.length;
      var out = [data.columns].concat(data.table).map(function (l) {
        return l.map(function (v) { var t = v == null ? '' : String(v); return /^[=+]/.test(t) ? ' ' + t : t; });   // never a formula
      });
      var sh = ss.getSheetByName(tab) || ss.insertSheet(tab);
      sh.clearContents();
      if (sh.getMaxRows() < out.length) sh.insertRowsAfter(sh.getMaxRows(), out.length - sh.getMaxRows());
      if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
      sh.getRange(1, 1, out.length, width).setNumberFormat('@').setValues(out);   // plain text: IDs and dates stay as in the file
      sh.getRange(1, 1, 1, width).setFontWeight('bold');
      sh.setFrozenRows(1);
      done_(cfg, null, j.id, 'ok', out.length - 1, '');
      Logger.log('Sheet: ' + label + ': ' + (out.length - 1) + ' row(s).');
    } catch (e) {
      done_(cfg, null, j.id, 'error', null, String(e.message || e));
      Logger.log('Sheet FAILED: ' + label + ': ' + e);
    }
  });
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
      if (j.attach_csv) opts.attachments = [Utilities.newBlob('\uFEFF' + mailCsv_(j), 'text/csv', j.file_name)];
      opts.htmlBody = mailHtml_(j);                       // the report is in the email itself (no sheet needed)
      MailApp.sendEmail(j.to.join(','), j.subject, j.body, opts);
      rpc_(cfg, 'report_mail_done_runner', { p_key: cfg.key, p_schedule: j.schedule_id, p_period: j.period, p_ok: true, p_rows: mailTable_(j).lines.length, p_error: '' });
      Logger.log('Email sent: ' + j.subject + ' → ' + j.to.join(', ') + (j.manual ? ' (Send now)' : ''));
    } catch (e) {
      try { rpc_(cfg, 'report_mail_done_runner', { p_key: cfg.key, p_schedule: j.schedule_id, p_period: j.period, p_ok: false, p_rows: 0, p_error: String(e.message || e) }); } catch (x) {}
      Logger.log('Email FAILED: ' + j.subject + ': ' + e);
    }
  });
  if (jobs.length || !onlyRequested) Logger.log(jobs.length + ' email(s) processed.');
}

/** What the vendor gets: the server's own columns (AppsFlyer report, uploads), else date / ID / orders / value / commission. */
function mailTable_(j) {
  if (j.columns && j.table) return { head: j.columns, lines: j.table };
  var rows = j.rows || [];
  var all = [['Date', 'row_date'], ['Tracking ID / PID', 'identifier'], ['Orders', 'orders'], ['Order value', 'sales'], ['Commission', 'partner_commission']];
  // a column with only zeros (no order value / no commission in this report) is left out
  var use = all.filter(function (c, i) { return i < 3 || rows.some(function (r) { return num_(r[c[1]]) !== 0; }); });
  return { head: use.map(function (c) { return c[0]; }), lines: rows.map(function (r) { return use.map(function (c) { return r[c[1]]; }); }) };
}

/** The email body plus the report as a table, so the vendor reads it without opening anything. */
function mailHtml_(j) {
  var esc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var t = mailTable_(j), MAX = 300, css = 'style="border:1px solid #ddd;padding:4px 8px;text-align:left"';
  var html = '<div style="font-family:Arial,sans-serif;font-size:14px">' + esc(j.body).replace(/\n/g, '<br>') + '<br><br>';
  if (!t.lines.length) return html + '<p>No data for this period.</p></div>';
  html += '<table style="border-collapse:collapse;font-size:13px"><tr style="background:#f3f3f3">' +
    t.head.map(function (h) { return '<th ' + css + '>' + esc(h) + '</th>'; }).join('') + '</tr>' +
    t.lines.slice(0, MAX).map(function (l) { return '<tr>' + l.map(function (v) { return '<td ' + css + '>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  if (t.lines.length > MAX) html += '<p>Showing the first ' + MAX + ' of ' + t.lines.length + ' rows' + (j.attach_csv ? '. The full report is attached as CSV.' : '.') + '</p>';
  return html + '</div>';
}

function mailCsv_(j) {
  var t = mailTable_(j);
  var esc = function (v) { var s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [t.head].concat(t.lines).map(function (l) { return l.map(esc).join(','); }).join('\n');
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
