# Parivestra OS — deployment handover

Everything needed to run Parivestra OS (website + reporting automation) on company accounts / a VPS.
No keys or passwords are in this repo; they are handed over privately (see "Secrets" at the end).

## 1. What the system is made of

| Part | Tech | Where it runs today | Code |
|---|---|---|---|
| Website (frontend) | React 18 + Vite + TypeScript + Tailwind | Vercel (auto-deploy from `main`) | `apps/web` |
| Database + login + logic | Supabase (Postgres, Auth, RLS, SQL functions) | Supabase cloud | `supabase/migrations` (0001 → 0029) |
| Reporting runner | Google Apps Script (hourly + 5-min triggers, web-app link) | Google account that can open all client/vendor sheets | `integrations/apps-script/parivestra_runner.gs` |
| Portal helper (UpPromote, Tomhill) | Node.js + Playwright | Arya's laptop → to move to VPS / GitHub Actions | separate private repo (Arya) |

Data flow: client sheet / AppsFlyer API / report email / portal helper / Excel upload → Supabase (`report_ingest`)
→ vendor share worked out → Dashboard + daily vendor emails.

## 2. Website (frontend)

### Option A — Vercel (as today)
1. Import the repo in Vercel. Root directory: `apps/web`. Framework: Vite.
2. Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (anon / publishable key only).
3. `apps/web/vercel.json` already sends every route to `index.html`.

### Option B — VPS (Ubuntu + Nginx)
```bash
# Node 20+
cd apps/web
cp .env.example .env        # fill VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm ci
npm run build               # output: apps/web/dist (static files)
sudo cp -r dist/* /var/www/parivestra-os/
```
Nginx site (single-page app: unknown paths → index.html):
```nginx
server {
  listen 80;
  server_name os.example.com;
  root /var/www/parivestra-os;
  location / { try_files $uri /index.html; }
}
```
Then HTTPS with certbot (`sudo certbot --nginx -d os.example.com`).
Rebuild + copy `dist` after every `git pull`.

The website is only static files; all data and logic live in Supabase, so no server process is needed.

## 3. Database (Supabase)

- Either keep the current project (pzatqhygbkpuebvqbjqe) and transfer it to the company organisation,
  or create a new project and run every file in `supabase/migrations` **in order** (0001 → 0029) in the SQL Editor.
- New project only: also re-enter the AppsFlyer apps (private seed SQL, handed over separately — not in git),
  clients, vendors and the runner key; and make the first user admin (first sign-up becomes admin).
- Auth → URL configuration: set the Site URL / redirect URL to the new website address.
- Never put the `service_role` key in the website or the runner; only the anon key is used anywhere.

## 4. Reporting runner (Google Apps Script)

Must run on a Google account that can **open every client sheet and write every vendor sheet**
(ideally a company account, not an intern's).

1. script.google.com → New project → paste `integrations/apps-script/parivestra_runner.gs` → Save.
2. Project settings → Script properties:
   `SUPABASE_URL`, `SUPABASE_ANON`, `RUNNER_KEY` (website: Setup → Runner key → Show key), `APPSFLYER_TOKEN`.
3. Services (+) → Drive API → Add (only needed for Excel files that arrive by email).
4. Run `installDailyTrigger` once and allow access (Sheets, Gmail, external requests).
   It sets: hourly run (each account at its own run time + due vendor emails) and a 5-minute check (Send now / Run now).
5. Deploy → New deployment → Web app (Execute as: Me, Access: Anyone) → copy the `/exec` URL →
   website: Setup → Runner key → "Instant Send now" → paste → Save. (After code changes: Deploy → Manage deployments → Edit → New version.)
6. Share every client sheet (Viewer) and vendor sheet (Editor) with this Google account.
7. Gmail daily limit: ~100 emails on a normal Gmail, ~1,500 on Google Workspace.

AppsFlyer: max 3 API calls per app per day (built in). Do not run test functions repeatedly.

## 5. Portal helper on a VPS (UpPromote / Tomhill)

Small VPS is enough: 1–2 vCPU, 2 GB RAM, Ubuntu 22.04/24.04.
```bash
sudo apt update && sudo apt install -y git
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
git clone <private helper repo> portal-helper && cd portal-helper
npm ci && npx playwright install --with-deps chromium
cp .env.example .env   # portal login, SUPABASE_URL, SUPABASE_ANON, PARIVESTRA_STREAM_ID, PARIVESTRA_KEY
```
Daily at 9:00 IST (`crontab -e`, server in UTC):
```
30 3 * * * cd /home/ubuntu/portal-helper && node helper.js uppromote >> run.log 2>&1
```
Login session is saved; when it expires the portal asks for a captcha, which a person solves once
(e.g. run the login script on a laptop and copy the saved session to the VPS). No captcha bypass.
Account key for the helper: website → Master view → account → Connect Apps Script → Show key.

## 6. Secrets (hand over privately, never in git / WhatsApp groups)

- Supabase: project access (or transfer), anon key; service_role key stays with the owner only.
- Runner key, AppsFlyer token, Apps Script web-app URL.
- Website admin login (change the password after handover).
- Portal logins (UpPromote, Tomhill), helper `.env`.
- Private AppsFlyer seed SQL (client app IDs, events, rates).

## 7. After deploy — quick check

1. Log in as admin → Setup: accounts and vendors visible.
2. Press **Run now** on one sheet account → Last run ✅ within ~1 minute.
3. Reports → Send now to your own email → mail arrives.
4. Dashboard shows numbers for yesterday / this month.
