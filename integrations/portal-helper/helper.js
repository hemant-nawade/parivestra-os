// Portal helper: logs in (you solve any captcha yourself), exports yesterday's report, sends it to Parivestra OS.
//
//   node helper.js uppromote     → fetch once, now
//   node helper.js listen        → stay open; the website's "Fetch now" button (Reporting → Setup) starts a fetch
//
// Captcha is never bypassed: a person solves it in the browser window, only when the saved login has expired.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');
const { sendFile, pollRequest, reportStatus } = require('./send_to_parivestra');

const mode = process.argv[2];
// portals.json = your real settings (not in git). portals.example.json = the template that is in git.
const portalsFile = ['portals.json', 'portals.example.json'].map((f) => path.join(__dirname, f)).find((f) => fs.existsSync(f));
const portals = JSON.parse(fs.readFileSync(portalsFile, 'utf8'));
if (!mode || (mode !== 'listen' && !portals[mode])) {
  console.error('Use:  node helper.js <portal>   or   node helper.js listen\nPortals: ' + Object.keys(portals).join(', '));
  process.exit(1);
}

const LOGIN_WAIT_MS = Number(process.env.LOGIN_WAIT_MIN || 3) * 60 * 1000;
const POLL_MS = Number(process.env.POLL_SEC || 20) * 1000;

function yesterday() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const p = (n) => String(n).padStart(2, '0');
  return { iso: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
           dmy: `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`,
           mdy: `${p(d.getMonth() + 1)}/${p(d.getDate())}/${d.getFullYear()}` };
}

const logFor = (portalKey) => (msg) => {
  const line = `[${new Date().toLocaleString('en-IN')}] ${portalKey}: ${msg}`;
  console.log(line);
  fs.mkdirSync(path.join(__dirname, 'logs'), { recursive: true });
  fs.appendFileSync(path.join(__dirname, 'logs', `${portalKey}.log`), line + '\n');
};

// Windows pop-up (works on Home and Pro). Does not block the script.
function popup(log, text) {
  log('NOTIFY: ' + text);
  if (process.platform !== 'win32') return;
  const safe = text.replace(/'/g, "''");
  spawn('powershell', ['-NoProfile', '-Command',
    `Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('${safe}','Portal helper')`],
    { detached: true, stdio: 'ignore' }).unref();
}

// Only elements you can see (pages often keep hidden copies of menus and buttons).
const vis = (page, selector) => page.locator(`${selector} >> visible=true`).first();

async function isVisible(page, selector, timeout) {
  try { await page.locator(selector).first().waitFor({ state: 'visible', timeout }); return true; }
  catch { return false; }
}

// Steps from portals.json: {"click": sel} | {"fill": sel, "value": "{YESTERDAY_ISO}"} | {"press": "Enter"} | {"wait": ms}
async function runSteps(page, steps, y, log) {
  for (const s of steps || []) {
    const v = (s.value || '').replace('{YESTERDAY_ISO}', y.iso).replace('{YESTERDAY_DMY}', y.dmy).replace('{YESTERDAY_MDY}', y.mdy);
    log('  step: ' + JSON.stringify(s));
    if (s.click) await vis(page, s.click).click();
    else if (s.fill) await vis(page, s.fill).fill(v);
    else if (s.select) await page.locator(s.select).first().selectOption(s.value);
    else if (s.press) await page.keyboard.press(s.press);
    else if (s.wait) await page.waitForTimeout(s.wait);
    await page.waitForTimeout(s.after || 700);
  }
}

/**
 * One fetch for one portal. Never exits the process.
 * opts.report = true → tell the website (Fetch now status). opts.keepOpenOnTimeout = leave the browser open if login timed out (manual runs).
 */
async function fetchPortal(portalKey, opts = {}) {
  const cfg = portals[portalKey];
  const S = cfg.selectors;
  const log = logFor(portalKey);
  const say = (status, msg) => { log(`[${status}] ${msg}`); return opts.report && cfg.ingest ? reportStatus(cfg.ingest, status, msg) : null; };
  const y = yesterday();
  let context, keepOpen = false, ok = false;

  async function login(page) {
    log('Not logged in. Opening login page…');
    await page.goto(cfg.loginUrl, { waitUntil: 'domcontentloaded' });
    const email = process.env[cfg.emailEnv];
    const password = process.env[cfg.passwordEnv];
    if (!email || !password) throw new Error(`Put ${cfg.emailEnv} and ${cfg.passwordEnv} in .env`);

    if (await isVisible(page, S.email, 15000)) {
      await page.locator(S.email).first().fill(email);
      await page.locator(S.password).first().fill(password);
      if (S.submit) await page.locator(S.submit).first().click();   // empty "submit" = you click Login after the captcha
    }
    if (await isVisible(page, S.loggedInCheck, 10000)) { log('Logged in.'); return; }
    // Captcha / human check: you solve it in the open browser. The script only waits.
    const mins = LOGIN_WAIT_MS / 60000;
    await say('need_login', `Captcha / login needed: go to the helper PC, solve the captcha and click Login (waiting ${mins} min).`);
    popup(log, `${cfg.name}: please solve the captcha and click Login in the browser (waiting ${mins} min).`);
    await page.locator(S.loggedInCheck).first().waitFor({ state: 'visible', timeout: LOGIN_WAIT_MS })
      .catch(() => { throw new Error('LOGIN_TIMEOUT'); });
    log('Logged in.');
    await say('running', 'Logged in. Fetching the report…');
  }

  try {
    try {
      context = await chromium.launchPersistentContext(path.join(__dirname, `profile-${portalKey}`), {
        headless: false, acceptDownloads: true, viewport: null, args: ['--start-maximized'],
        // Real Google Chrome: hCaptcha does not load in the bundled test browser. Set BROWSER_CHANNEL=chromium to switch back.
        channel: process.env.BROWSER_CHANNEL || 'chrome',
      });
    } catch (e) {
      log(e.message.split('\n')[0]);
      popup(log, `${cfg.name}: browser did not start. Close other helper windows, or run: npx playwright install chromium`);
      await say('error', 'Browser did not start on the helper PC. Close other helper windows and press Fetch now again.');
      return false;
    }
    const page = context.pages()[0] || await context.newPage();

    log('Opening report page…');
    await page.goto(cfg.reportUrl, { waitUntil: 'domcontentloaded' });
    if (!(await isVisible(page, S.loggedInCheck, 15000))) {
      await login(page);
      await page.goto(cfg.reportUrl, { waitUntil: 'domcontentloaded' });
      await page.locator(S.loggedInCheck).first().waitFor({ state: 'visible', timeout: 30000 });
    } else {
      log('Already logged in.');
    }

    await say('running', `Setting date = yesterday (${y.iso}) and exporting…`);
    await runSteps(page, cfg.dateSteps, y, log);

    const outDir = path.join(__dirname, 'exports');
    fs.mkdirSync(outDir, { recursive: true });
    const P = cfg.paginate;              // optional: { "next": sel, "info": sel, "maxPages": 300 }
    const parts = [];
    let ext = '.csv';
    for (let n = 1; ; n++) {
      log(`Exporting${P ? ' page ' + n : ''}…`);
      const download = page.waitForEvent('download', { timeout: 120000 });
      download.catch(() => {});                          // avoid a crash message if a click fails first
      log('  step: export button');
      await vis(page, S.exportButton).click();
      await runSteps(page, cfg.afterExportSteps, y, log);     // e.g. the "CSV" option in the menu
      const file = await download;
      ext = path.extname(file.suggestedFilename() || '') || '.csv';
      parts.push(fs.readFileSync(await file.path(), 'utf8'));
      if (!P) break;

      const next = page.locator(`${P.next} >> visible=true`).first();
      const exists = await next.count().catch(() => 0);
      // last page: no Next, or Next (or its parent <li>) is disabled
      const last = !exists || await next.evaluate((el) =>
        !!el.closest('.disabled, [aria-disabled="true"], [disabled]')).catch(() => true);
      if (last || n >= (P.maxPages || 300)) break;
      const info = P.info ? page.locator(P.info).first() : null;
      const before = info ? await info.innerText().catch(() => '') : '';
      await page.keyboard.press('Escape').catch(() => {});   // close the export menu
      await next.click();
      if (info) {                                            // wait until "Showing 101 to 200 …" changes
        const t0 = Date.now();
        while (Date.now() - t0 < 60000) {
          await page.waitForTimeout(500);
          if ((await info.innerText().catch(() => before)) !== before) break;
        }
      }
      await page.waitForTimeout(P.after || 1500);
    }

    // join pages: keep the header once, drop exact duplicate lines
    const lines = [], seen = new Set();
    parts.forEach((txt, i) => {
      txt.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line, j) => {
        if (!line.trim()) return;
        if (j === 0 && i > 0) return;
        if (j > 0 && seen.has(line)) return;
        seen.add(line); lines.push(line);
      });
    });
    let rel = `exports/${portalKey}_${y.iso}${ext}`;
    const body = '\uFEFF' + lines.join('\r\n') + '\r\n';
    try { fs.writeFileSync(path.join(__dirname, rel), body); }
    catch (e) {                                       // file is open in Excel: save next to it
      if (e.code !== 'EBUSY' && e.code !== 'EPERM') throw e;
      rel = `exports/${portalKey}_${y.iso}_${Date.now() % 100000}${ext}`;
      fs.writeFileSync(path.join(__dirname, rel), body);
      log('The old file is open (Excel?), so saved under a new name.');
    }
    const rowCount = lines.length - 1;
    log(`${parts.length} page(s), ${rowCount} row(s)`);
    log('Saved: ' + rel);

    // Send to Parivestra OS. If this fails, the CSV stays in exports/ and can be resent later.
    if (cfg.ingest) {
      try {
        const t = await sendFile(path.join(__dirname, rel), cfg.ingest, log);
        ok = true;
        const msg = t
          ? `${y.iso}: ${rowCount} row(s) · new ${t.rows_new} · duplicate ${t.rows_duplicate} · unmapped ${t.rows_unmapped}`
            + (t.rows_unmapped > 0 ? ` (IDs: ${t.unmapped_ids.slice(0, 5).join(', ')})` : '')
          : `${y.iso}: the portal had no rows for yesterday.`;
        await say('ok', msg);
      } catch (e) {
        popup(log, `${cfg.name}: CSV saved but NOT sent to Parivestra OS — ${e.message.split('\n')[0]}`);
        log(`Resend later with: node send_to_parivestra.js ${portalKey} ${y.iso}`);
        await say('error', `CSV saved on the helper PC but not sent: ${e.message.split('\n')[0]}`);
      }
    } else { ok = true; }
  } catch (e) {
    if (String(e.message).includes('LOGIN_TIMEOUT')) {
      keepOpen = !!opts.keepOpenOnTimeout;
      popup(log, `${cfg.name}: login not finished in time.`);
      await say('error', 'Login was not finished in time. Press Fetch now again and solve the captcha on the helper PC.');
    } else {
      log('FAILED: ' + e.message.split('\n')[0]);
      popup(log, `${cfg.name}: failed — ${e.message.split('\n')[0]}`);
      await say('error', e.message.split('\n')[0]);
      if (context) {
        const pg = context.pages()[0];
        if (pg) await pg.screenshot({ path: path.join(__dirname, 'logs', `${portalKey}_error_${y.iso}.png`) }).catch(() => {});
      }
    }
  } finally {
    if (context && !keepOpen) await context.close().catch(() => {});
  }
  return ok;
}

// Stay open and wait for the website's "Fetch now" button (checks every POLL_SEC seconds).
async function listen() {
  const keys = Object.keys(portals).filter((k) => portals[k].ingest && portals[k].loginUrl && !/TODO|</.test(portals[k].loginUrl));
  const log = logFor('listen');
  log(`Listening for "Fetch now" from the website · portals: ${keys.join(', ') || '(none set up)'} · every ${POLL_MS / 1000}s`);
  let busy = false, warned = {};
  const tick = async () => {
    if (busy) return;
    for (const k of keys) {
      try {
        const r = await pollRequest(portals[k].ingest);
        warned[k] = false;
        if (r && r.fetch) {
          busy = true;
          log(`"Fetch now" received for ${k}`);
          await fetchPortal(k, { report: true });
          busy = false;
        }
      } catch (e) {
        busy = false;
        if (!warned[k]) { log(`${k}: cannot reach Parivestra OS — ${e.message.split('\n')[0]} (will keep trying)`); warned[k] = true; }
      }
    }
  };
  await tick();
  setInterval(tick, POLL_MS);
}

if (mode === 'listen') {
  listen().catch((e) => { console.error(e.message); process.exit(1); });
} else {
  // Manual run: the old behaviour (also tells the website if the keys are in .env)
  fetchPortal(mode, { report: true, keepOpenOnTimeout: true }).then((ok) => { process.exitCode = ok ? 0 : 1; });
}
