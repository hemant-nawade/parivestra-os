/**
 * Parivestra OS · send partner reports by email (Reports → Email automation).
 *
 * One copy per demand account (pipeline), in any Apps Script project on the company Google account.
 * Every hour it asks Parivestra OS which partner reports are due (daily / weekly / monthly, at the
 * hour set in the OS), builds the CSV, sends it with MailApp, and tells the OS it was sent.
 * A report is never sent twice for the same period.
 *
 * Setup:
 *   1. script.google.com → New project → paste this file.
 *   2. Fill the PARIVESTRA block: same values as "Connect Apps Script" on the account page
 *      (Supabase URL, anon key, pipeline id, key).
 *   3. Run sendDueReports once (allow Gmail access). Then run installHourlyTrigger.
 *   4. testSendNow sends every active report for this account right away (to check the template).
 *
 * MailApp limit: about 100 recipients a day on a normal Gmail account, 1,500 on Google Workspace.
 */

const PARIVESTRA = {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  anonKey: 'YOUR_SUPABASE_ANON_KEY',
  streamId: 'PIPELINE_ID_FROM_PARIVESTRA_OS',
  ingestToken: 'KEY_FROM_CONNECT_APPS_SCRIPT',
  senderName: 'Parivestra delivery team',   // used only if the OS sends none
};

function sendDueReports() { return run_(false); }
function testSendNow() { return run_(true); }

function run_(force) {
  const jobs = rpc_('report_mail_jobs', { p_stream: PARIVESTRA.streamId, p_token: PARIVESTRA.ingestToken, p_force: force });
  jobs.forEach(function (j) {
    try {
      const opts = { name: j.sender_name || PARIVESTRA.senderName };
      if (j.cc && j.cc.length) opts.cc = j.cc.join(',');
      if (j.attach_csv) opts.attachments = [Utilities.newBlob('﻿' + toCsv_(j.rows), 'text/csv', j.file_name)];
      MailApp.sendEmail(j.to.join(','), j.subject, j.body, opts);
      rpc_('report_mail_done', { p_stream: PARIVESTRA.streamId, p_token: PARIVESTRA.ingestToken, p_schedule: j.schedule_id,
                                 p_period: j.period, p_ok: true, p_rows: j.rows.length, p_error: '' });
    } catch (e) {
      rpc_('report_mail_done', { p_stream: PARIVESTRA.streamId, p_token: PARIVESTRA.ingestToken, p_schedule: j.schedule_id,
                                 p_period: j.period, p_ok: false, p_rows: 0, p_error: String(e) });
    }
  });
  Logger.log(jobs.length + ' report(s) processed');
  return jobs.length;
}

function installHourlyTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'sendDueReports'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sendDueReports').timeBased().everyHours(1).create();
}

function toCsv_(rows) {
  const head = ['Date', 'Tracking ID / PID', 'Orders', 'Order value', 'Partner commission', 'Partner %'];
  const esc = function (v) { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [head.join(',')];
  rows.forEach(function (r) {
    lines.push([r.row_date, r.identifier, r.orders, r.sales, r.partner_commission, r.pass_pct].map(esc).join(','));
  });
  return lines.join('\n');
}

function rpc_(fn, body) {
  const res = UrlFetchApp.fetch(PARIVESTRA.supabaseUrl + '/rest/v1/rpc/' + fn, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: PARIVESTRA.anonKey, Authorization: 'Bearer ' + PARIVESTRA.anonKey },
    payload: JSON.stringify(body),
  });
  if (res.getResponseCode() >= 300) throw new Error('Parivestra OS said: ' + res.getContentText());
  const t = res.getContentText();
  return t ? JSON.parse(t) : null;
}
