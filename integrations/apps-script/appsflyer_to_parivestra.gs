/**
 * Parivestra OS · pull one app's daily AppsFlyer numbers into a Reporting pipeline.
 *
 * For Type 3 (MMP) clients: Snapdeal, Jar, PhonePe, Paytm Gold SIP, EaseMyTrip, Google.
 * One copy of this script per app / pipeline.
 *
 * What it does every day:
 *   AppsFlyer "Partners by date" report (last N days, by date + media source)
 *   → count installs or one in-app event per media source (PID, e.g. vfine_int)
 *   → commission = count × ₹ rate
 *   → report_ingest in Parivestra OS, which maps the PID to the partner and splits the commission by %.
 *
 * ─── Setup (once per app) ─────────────────────────────────────────────────────────────
 *   1. AppsFlyer token (needs an AppsFlyer admin):
 *        AppsFlyer → profile menu (top right) → Security center → AppsFlyer API tokens
 *        → copy the API V2 token.
 *      In this Apps Script project: Project Settings (gear icon) → Script Properties
 *        → Add property: APPSFLYER_TOKEN = <the token>.
 *      Never paste the token into this file, a sheet or a chat.
 *   2. Parivestra OS → Reporting → open the account (e.g. "Snapdeal") → "Connect Apps Script".
 *      Copy supabaseUrl, anonKey, streamId and ingestToken into the PARIVESTRA block below.
 *      The pipeline's partners must have their AppsFlyer PIDs as tracking IDs, and the
 *      pipeline must be switched ON.
 *   3. Fill appId, event, countBy and the rate (see the TODO list below).
 *   4. Run pullAppsFlyerToParivestra once and allow access. Check the log.
 *   5. Run installDailyTrigger.
 *
 * ─── Why it sends "changes" and not full numbers ─────────────────────────────────────
 *   AppsFlyer keeps updating recent days (late installs, fraud rejections). Parivestra skips
 *   only rows that are exactly the same, so re-sending a day with a new count would add it a
 *   second time. This script remembers what it already sent per date + PID (Script Properties)
 *   and sends only the difference. The totals in Parivestra stay equal to AppsFlyer's latest
 *   numbers. A drop (e.g. fraud removed) arrives as a negative row and shows up in
 *   "Problems to check" as a possible reversal — that is expected.
 *
 * ─── TODO · confirm with Krishna sir before going live ───────────────────────────────
 *   Which event is paid, and ₹ per event, for each client:
 *     Client           appId                       paid event (TODO)       ₹ rate (TODO)
 *     Snapdeal         com.snapdeal.main           install?                ?
 *     Jar              TODO                        install / event?        ?   (also used for fraud-rate checks)
 *     PhonePe          com.phonepe.app             install / event?        ?
 *     Paytm Gold SIP   TODO                        SIP event name?         ?
 *     EaseMyTrip       TODO                        install / booking?      ?
 *     Google           TODO                        ?                       ?
 *   Also confirm: is the rate the GROSS commission we earn (Parivestra then splits by the
 *   partner's %), and is it charged per event or per unique user?
 */

const PARIVESTRA = {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  anonKey: 'YOUR_SUPABASE_ANON_KEY',
  streamId: 'PIPELINE_ID_FROM_PARIVESTRA_OS',
  ingestToken: 'KEY_FROM_CONNECT_APPS_SCRIPT',
};

const APPSFLYER = {
  appId: 'com.snapdeal.main',     // Android package name, or iOS id starting with "id"
  event: 'install',               // TODO: 'install', or the exact in-app event name, e.g. 'af_purchase'
  countBy: 'event_counter',       // for in-app events: 'event_counter' (every event) or 'unique_users'
  daysBack: 3,                    // pull yesterday and the 2 days before it
  timezone: 'Asia/Kolkata',       // must match the app's timezone in AppsFlyer app settings
  // AppsFlyer Pull API (aggregate, token V2). Change only if AppsFlyer moves the endpoint.
  baseUrl: 'https://hq1.appsflyer.com/api/agg-data/export/app/',
};

const RATE = {
  perEvent: null,                 // TODO: ₹ gross commission per install / event, e.g. 12
  perPid: {                       // optional: a different ₹ rate for some PIDs (overrides perEvent)
    // 'vfine_int': 15,
  },
};

const BATCH = 2000;
const ORGANIC = /^(organic|none|restricted)$/i;


/** Main job: pull from AppsFlyer, send the changes to Parivestra OS. */
function pullAppsFlyerToParivestra() {
  checkConfig_();
  const token = PropertiesService.getScriptProperties().getProperty('APPSFLYER_TOKEN');
  if (!token) throw new Error('Add the AppsFlyer token in Project Settings → Script Properties as APPSFLYER_TOKEN.');

  const to = daysAgo_(1);
  const from = daysAgo_(APPSFLYER.daysBack);
  const totals = fetchTotals_(token, from, to);          // { '2026-12-10': { vfine_int: {orders, sales, commission} } }
  Object.keys(totals).forEach(function (date) { if (date < from || date > to) delete totals[date]; });

  const sent = loadSent_();                               // what was already sent, same shape
  const pulledAt = new Date().toISOString();
  const rows = [];
  Object.keys(totals).sort().forEach(function (date) {
    Object.keys(totals[date]).sort().forEach(function (pid) {
      const now = totals[date][pid];
      const before = (sent[date] && sent[date][pid]) || { orders: 0, sales: 0, commission: 0 };
      const d = {
        orders: round2_(now.orders - before.orders),
        sales: round2_(now.sales - before.sales),
        commission: round2_(now.commission - before.commission),
      };
      if (!d.orders && !d.sales && !d.commission) return;  // nothing changed for this date + PID
      rows.push({
        date: date, identifier: pid, orders: d.orders, sales: d.sales, commission: d.commission,
        // extra fields are kept with the row in Parivestra for audit, and make each change unique
        app_id: APPSFLYER.appId, event: APPSFLYER.event, pulled_at: pulledAt,
        af_total_orders: now.orders, af_total_commission: now.commission,
      });
    });
  });

  const total = { rows_new: 0, rows_duplicate: 0, rows_unmapped: 0, rows_bad: 0 };
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    const r = sendToParivestra_(batch);
    Object.keys(total).forEach(function (k) { total[k] += r[k] || 0; });
    // remember a change only after Parivestra has accepted it
    batch.forEach(function (row) {
      sent[row.date] = sent[row.date] || {};
      sent[row.date][row.identifier] = totals[row.date][row.identifier];
    });
    saveSent_(sent);
  }

  Logger.log('AppsFlyer ' + APPSFLYER.appId + ' ' + from + '…' + to + ' · ' + APPSFLYER.event +
             ' → sent ' + rows.length + ' changed rows → ' + JSON.stringify(total));
  if (total.rows_unmapped) {
    Logger.log('Some PIDs have no partner in Parivestra. Open the pipeline → Problems to check, add the PID to the right partner, then "Re-check unknown IDs".');
  }
  return total;
}


/** Runs pullAppsFlyerToParivestra every day at about 9 am IST. */
function installDailyTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'pullAppsFlyerToParivestra'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('pullAppsFlyerToParivestra')
    .timeBased().everyDays(1).atHour(9).inTimezone('Asia/Kolkata').create();
}


/** Start again from zero: the next run re-sends the full numbers. Use only after clearing the pipeline's rows. */
function resetSentMemory() {
  PropertiesService.getScriptProperties().deleteProperty(sentKey_());
  Logger.log('Memory cleared for pipeline ' + PARIVESTRA.streamId);
}


// ─── AppsFlyer ──────────────────────────────────────────────────────────────────────

/** Pulls the Partners by date report and adds it up per date + media source. */
function fetchTotals_(token, from, to) {
  const url = APPSFLYER.baseUrl + encodeURIComponent(APPSFLYER.appId) + '/partners_by_date_report/v5' +
    '?from=' + from + '&to=' + to + '&timezone=' + encodeURIComponent(APPSFLYER.timezone);

  const res = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: { Authorization: 'Bearer ' + token, accept: 'text/csv' },
    muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  if (code === 401) throw new Error('AppsFlyer: token rejected (401). Check APPSFLYER_TOKEN and that it can see ' + APPSFLYER.appId);
  if (code === 404) throw new Error('AppsFlyer: app ' + APPSFLYER.appId + ' not found (404). iOS ids start with "id".');
  if (code >= 300) throw new Error('AppsFlyer said ' + code + ': ' + res.getContentText().slice(0, 300));

  const csv = Utilities.parseCsv(res.getContentText().replace(/^﻿/, ''));
  if (csv.length < 1) return {};
  const head = csv[0].map(function (h) { return String(h).trim(); });

  const iDate = findCol_(head, [/^date$/i]);
  const iPid = findCol_(head, [/^media source \(pid\)$/i, /^media source$/i, /^media_source$/i, /^pid$/i]);
  const iCount = countColumn_(head);
  const iSales = salesColumn_(head);
  if (iDate < 0 || iPid < 0) throw new Error('AppsFlyer report has no Date / Media Source column. Columns: ' + head.join(' | '));
  if (iCount < 0) {
    throw new Error('No column for "' + APPSFLYER.event + '" (' + APPSFLYER.countBy + '). ' +
                    'Check the event name in AppsFlyer. Columns: ' + head.join(' | '));
  }

  const totals = {};
  for (let r = 1; r < csv.length; r++) {
    const row = csv[r];
    if (!row || row.join('').trim() === '') continue;
    const pid = String(row[iPid] || '').trim();
    if (!pid || ORGANIC.test(pid)) continue;                 // skip organic
    const date = String(row[iDate] || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const count = num_(row[iCount]);
    const sales = iSales >= 0 ? num_(row[iSales]) : 0;

    // the report is split by campaign too, so add the campaign rows together
    totals[date] = totals[date] || {};
    const t = totals[date][pid] = totals[date][pid] || { orders: 0, sales: 0, commission: 0 };
    t.orders += count;
    t.sales += sales;
  }

  const noRate = {};
  Object.keys(totals).forEach(function (date) {
    Object.keys(totals[date]).forEach(function (pid) {
      const rate = rateFor_(pid);
      if (isNaN(rate)) { noRate[pid] = true; delete totals[date][pid]; return; }   // never send ₹0 by mistake
      const t = totals[date][pid];
      t.orders = round2_(t.orders);
      t.sales = round2_(t.sales);
      t.commission = round2_(t.orders * rate);
    });
  });
  if (Object.keys(noRate).length) {
    Logger.log('Not sent — no ₹ rate for: ' + Object.keys(noRate).join(', ') + '. Add them to RATE.perPid or set RATE.perEvent.');
  }
  return totals;
}

/** "Installs", or "<event> (Event counter)" / "<event> (Unique users)". */
function countColumn_(head) {
  if (APPSFLYER.event === 'install') return findCol_(head, [/^installs$/i]);
  const kind = APPSFLYER.countBy === 'unique_users' ? 'unique users' : 'event counter';
  const want = (APPSFLYER.event + ' (' + kind + ')').toLowerCase();
  return head.findIndex(function (h) { return h.toLowerCase() === want; });
}

/** "<event> (Sales in INR)" for an in-app event, "Total Revenue" for installs. Missing → sales 0. */
function salesColumn_(head) {
  if (APPSFLYER.event !== 'install') {
    const prefix = (APPSFLYER.event + ' (sales in').toLowerCase();
    const i = head.findIndex(function (h) { return h.toLowerCase().indexOf(prefix) === 0; });
    if (i >= 0) return i;
  }
  return findCol_(head, [/^total revenue$/i, /^revenue$/i]);
}

function rateFor_(pid) {
  const own = RATE.perPid[pid] !== undefined ? RATE.perPid[pid] : RATE.perPid[pid.toLowerCase()];
  if (own !== undefined && own !== null) return Number(own);
  return RATE.perEvent === null || RATE.perEvent === undefined ? NaN : Number(RATE.perEvent);
}


// ─── Parivestra OS ──────────────────────────────────────────────────────────────────

function sendToParivestra_(rows) {
  const cfg = PARIVESTRA;
  const res = UrlFetchApp.fetch(cfg.supabaseUrl + '/rest/v1/rpc/report_ingest', {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey },
    payload: JSON.stringify({
      p_stream: cfg.streamId, p_rows: rows, p_source: 'api', p_token: cfg.ingestToken,
      p_file: 'AppsFlyer ' + APPSFLYER.appId + ' / ' + APPSFLYER.event,
    }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) throw new Error('Parivestra OS said: ' + res.getContentText());
  return JSON.parse(res.getContentText());
}


// ─── Memory of what was sent (Script Properties) ────────────────────────────────────

function sentKey_() { return 'AF_SENT_' + PARIVESTRA.streamId + '_' + APPSFLYER.appId + '_' + APPSFLYER.event; }

function loadSent_() {
  const raw = PropertiesService.getScriptProperties().getProperty(sentKey_());
  return raw ? JSON.parse(raw) : {};
}

/** Keeps only dates still inside the pull window (plus a week), so the property stays small. */
function saveSent_(sent) {
  const oldest = daysAgo_(APPSFLYER.daysBack + 7);
  Object.keys(sent).forEach(function (date) { if (date < oldest) delete sent[date]; });
  PropertiesService.getScriptProperties().setProperty(sentKey_(), JSON.stringify(sent));
}


// ─── Small helpers ──────────────────────────────────────────────────────────────────

function checkConfig_() {
  const p = PARIVESTRA;
  if (/YOUR|FROM_PARIVESTRA|FROM_CONNECT/.test(p.supabaseUrl + p.anonKey + p.streamId + p.ingestToken)) {
    throw new Error('Fill the PARIVESTRA block from Parivestra OS → Reporting → account → Connect Apps Script.');
  }
  if (!APPSFLYER.appId || /TODO/.test(APPSFLYER.appId)) throw new Error('Set APPSFLYER.appId.');
  const hasPidRate = Object.keys(RATE.perPid).some(function (k) { return RATE.perPid[k] !== null; });
  if ((RATE.perEvent === null || RATE.perEvent === undefined || isNaN(Number(RATE.perEvent))) && !hasPidRate) {
    throw new Error('Set RATE.perEvent (₹ per ' + APPSFLYER.event + ') — confirm with Krishna sir. Not sending ₹0 commissions.');
  }
  if (!(APPSFLYER.daysBack >= 1 && APPSFLYER.daysBack <= 30)) throw new Error('daysBack must be between 1 and 30.');
}

function findCol_(head, patterns) {
  for (let p = 0; p < patterns.length; p++) {
    const i = head.findIndex(function (h) { return patterns[p].test(h); });
    if (i >= 0) return i;
  }
  return -1;
}

function daysAgo_(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return Utilities.formatDate(d, APPSFLYER.timezone, 'yyyy-MM-dd');
}

function num_(v) {
  const n = Number(String(v === null || v === undefined ? '' : v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? 0 : n;
}

function round2_(n) { return Math.round(n * 100) / 100; }
