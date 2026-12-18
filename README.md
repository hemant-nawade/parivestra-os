# Parivestra OS · Internal Tools V1

One app, one Supabase database. Core + Company Brain are live. The other modules have their place ready
and plug in as their files arrive.

| Part | Owner | Status |
|---|---|---|
| Core: login, roles, people & agents, parties & deals, task board, events | Core | ✅ Live |
| Company Brain + Feedback loop | Arya | ✅ Live |
| Pulse · Revenue (targets, ledger, proof, DRR board) | Sneha | ✅ Live |
| EOD + SLM (Unsloth worker) | Shravani | ✅ Live |
| Agents, humans & workflows | Ramsha | ✅ Live |
| DSP · Media & opportunity map + campaigns | Anuradha | ✅ Live |
| Omnichannel scouting | Nihal | ⏳ Slot ready (files not received yet) |
| PATE link + Games / Media tracks | Core | ⏳ `client_code` + `track` already on every deal |

What changed in this version, and how each HR point is covered: **docs/V1_STATUS.md**.

```
supabase/
  migrations/0001_core.sql            Core schema, roles, RLS, signup trigger
  migrations/0002_brain_feedback.sql  Arya's Brain + feedback loop (unchanged)
  migrations/0003_core_bridge.sql     Connects Brain's role checks to Core
  migrations/0004_pulse_eod.sql       Shravani: EOD + SLM queue, daily reports, blockers, leave
  migrations/0005_pulse_revenue.sql   Sneha: targets, revenue ledger, DRR view, proofs bucket
  migrations/0006_dsp.sql             Anuradha: campaigns, media map, opportunity map
  migrations/0007_workflows.sql       Ramsha: agents + humans + workflows with approval gates
  migrations/0008_scouting.sql        Lead finder (from linkedin-lead-scout)
  migrations/0009_reporting.sql       Central reporting: pipelines, partners, commission %, rows, runs, QC
  0010_reporting_seed.sql (not in git)  Clients, partners and tracking IDs: company data, shared privately
  migrations/0011_reporting_master.sql Master view (demand × supply, PID level), CSV export, email automation
  migrations/0012_report_email_templates.sql  The two vendor mail templates (delivery team, AppsFlyer Stats)
  migrations/0013_reporting_autorun.sql      One daily runner: client sheet → vendor sheets (Setup page, client share %)
  migrations/0014_everyone_admin_for_now.sql  Everyone full access for now (roles later)
  migrations/0015_reporting_brain_auto.sql   Reporting numbers go to the Second Brain after every daily run
  migrations/0016_targets_money_fixes.sql    Deal health in India time, no negative gaps, paused deals kept, safe corrections
  migrations/0017_targets_money_more.sql     One-step money entry, holidays, target history, daily behind-deal tasks, one DRR meaning
  migrations/0018_reporting_access.sql       Admin sees all, members see only their accounts; run time per account
  migrations/0019_reporting_appsflyer.sql    AppsFlyer apps (Type 3) run by the same runner, like the Business Snapshot script
  migrations/0020_reporting_dashboard.sql    Dashboard like the Business Snapshot: clients and vendors, yesterday / week / month
  migrations/0021_reporting_mail_in_runner.sql  Emails sent by the same runner for all accounts + "Send now" button
  migrations/0022_reporting_dashboard_daily.sql  Dashboard boxes + daily chart (from clients / to vendors / we keep); monthly emails → daily
  migrations/0023_reporting_mail_instant.sql  Instant "Send now" via the runner web-app link (5-min check stays as backup)
  migrations/0024_reporting_run_now.sql  "Run now" button per account on Setup (runner web-app link; 5-min check as backup)
  migrations/0025_reporting_email_source.sql  New source "Report comes by email" (Zoho / UpPromote scheduled CSV export → runner Gmail)
  migrations/0026_reporting_ingest_remap.sql  report_ingest returns unmapped_ids; re-sending a file maps rows unmapped before
  migrations/0027_reporting_sales_pct.sql  "Commission = % of sales" per account (UpPromote gives ₹0 commission); fixes loaded rows
  seed_demo.sql                       Optional demo data for the presentation
  seed_demo_cleanup.sql               Removes the demo data
  functions/llm/                      Edge Function: Unsloth model proxy (key stays server-side)
agents/eod/                           Python worker: EOD text → structured JSON via Unsloth
apps/web/                             The app (React + Vite + TypeScript + Tailwind)
docs/HANDOFF-brain.md                 Arya's guide: how every module records expected vs actual
```

---

## 1. Supabase setup (once)

1. Create a Supabase project (or use the company one).
2. **Database → Extensions** → enable `vector`.
3. **SQL Editor**: run the files in `supabase/migrations/` in number order (0001 → 0027),
   then (demo only) `supabase/seed_demo.sql`.
4. **Authentication → Sign In / Providers → Email**: turn **Confirm email** OFF for the demo,
   so accounts work immediately.

## 2. Run the app

```bash
cd apps/web
cp .env.example .env.local        # paste Project URL + anon key (Settings → API)
npm install
npm run dev                       # http://localhost:5173
```

**The first account you sign up with becomes admin.** Everyone else joins as `member`,
and the admin changes roles in **People & agents**.

## 3. EOD worker (Unsloth) — makes "Submit EOD" structure the text

Run it on the laptop that runs Unsloth Studio (or any machine on the same Wi-Fi):

```bash
pip install -r agents/requirements.txt
cp agents/.env.example agents/.env            # fill UNSLOTH_* and SUPABASE_*
SUPABASE_JWT_SECRET=<Settings → API → JWT secret> python -m agents.make_worker_jwt   # → AGENT_WORKER_JWT
python -m agents.eod.worker                   # from the repo root; reads agents/.env itself
python -m pytest agents/eod/tests             # 14 tests
```

The worker can only claim EOD jobs and post the extraction. It cannot write reports, tasks,
leave or revenue. Without the worker, people can still submit EOD manually.

## 4. AI in the browser (Unsloth, gemma-4-E2B) — optional for V1

The model is called only through `callLLM()` (`src/lib/llm.ts`) → Edge Function `llm` → Unsloth server.
The API key is never in the browser or GitHub.

```bash
supabase secrets set UNSLOTH_BASE_URL=https://<public-url>/v1 UNSLOTH_API_KEY=... UNSLOTH_MODEL=gemma-4-E2B-it-GGUF
supabase functions deploy llm
```

⚠ The Edge Function runs in the cloud, so `UNSLOTH_BASE_URL` must be reachable from the internet
(for example a Cloudflare tunnel to the laptop running Unsloth Studio). `localhost` will not work.

---

## 5. Adding your module (Sneha, Shravani, Ramsha, Nihal, Anuradha)

1. **Pages** → `apps/web/src/pages/<your-module>/` (copy the style of `pages/core/Deals.tsx`).
2. **Routes** → add them in `apps/web/src/App.tsx` under `MODULE ROUTES`.
3. **Sidebar** → in `apps/web/src/core/modules.ts`, set your module's `status: 'live'` and fill `links`.
4. **Database** → `supabase/migrations/00XX_<module>.sql`. Your tables reference Core IDs
   (`deals.id`, `actors.id`, `tasks.id`). Never copy Core tables, and never write into another module's tables.
5. **Feedback loop** → call `recordExpectation()` when work starts and `recordOutcome()` when the result
   is known. The metric for each module is in `docs/HANDOFF-brain.md`.
6. **AI** → `callLLM()` / `callLLMJson()` only.

Use the shared UI pieces in `src/components/ui.tsx` and `src/components/form.tsx` so every screen looks the same.

## Roles

| Role | Can |
|---|---|
| member (account owner) | Read everything shared, post tasks, add parties, edit own deals |
| lead | + create deals and agents (up to L2), approve improvement notes, see everyone's scores |
| finance | Same as member for now. Revenue confirmation comes with Pulse |
| admin | Everything: roles, L3 agents, tool switches, audit log |

Agents never send messages or change money. They draft, and a person approves (PRD section 13).

## Checked before handover

- All 7 migrations run on a fresh Postgres 16 + pgvector, and run again without errors.
- Flows tested in SQL as real users: EOD queue → worker → review; revenue report → confirm
  (self-confirm blocked); DSP opportunity → task; workflow run → approval → agent scored.
- RLS checked as both member and admin:
  - a member sees only their own scores; the admin sees everyone's
  - a member cannot make themselves admin
  - a member cannot create deals or agents
- Demo seed and cleanup tested.
- App typecheck and production build are clean.
- Every screen was rendered against the demo data, with no console errors.
