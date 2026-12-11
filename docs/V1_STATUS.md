# Parivestra OS V1 — status after merging the team's files

## 1. What came in and what was done with it

| File received | From | Verdict | What I changed |
|---|---|---|---|
| `parivestra-brain.zip`, `0002_brain_feedback.sql`, `HANDOFF.md` | Arya | ✅ Good, same as before | No change. Already merged. |
| `parivestra-brain-with-eod.zip` (EOD + SLM) | Shravani | ✅ Strong. Real queue, safety rules, tests | Migration renumbered to **0004**. Worker switched from Ollama to **Unsloth** (Ollama kept as an option). Accepts JSON that comes back in code fences or with extra text. Worker reads its own `.env`. Added a JWT helper and the Supabase role grant so the worker can log in. Daily plan rewired to the Core `tasks` / `deals` tables. Submitting while the AI is still processing is now refused. Mounted at `/eod`. |
| `pulse-revenue-implementation_1.zip` | Sneha | ✅ Good. Immutable ledger, proof required, DRR view | Renumbered to **0005**. **Four-eyes rule:** you cannot confirm revenue you reported yourself. Deals with no target show "no target yet" instead of red, so they don't raise false tasks. **Feedback loop fixed:** before, it always scored 100%. Now it compares the reported amount with what is finally confirmed (rejected = ₹0, corrections counted). Targets page shows names, not IDs. |
| `pulse-ops-v1zip.zip` | (starter) | ⚠ Demo only. Sample data in memory, its own `tasks` table that clashes with Core | Not merged as-is. Its good ideas were rebuilt properly on Core: the **Task board** (kanban), **Workflows** (agents + humans + approval) and the mobile menu. Its `schema.sql` must **not** be run. |
| `Parivestra-DSP-Frontend.zip` | Anuradha | ⚠ Demo only. Nothing saved, hard-coded sample rows | Rebuilt on Core with a real database (**0006**): Media mapping, Opportunity mapping (plus automatic "related-industry gaps"), and Campaigns & ROAS. Same screens and wording. |
| Omnichannel scouting | Nihal | ⏳ Not received | Slot still ready at `/module/scouting`. |

## 2. How each HR / sir point is implemented

| # | What sir asked | Where | How it works |
|---|---|---|---|
| 1 | V1 this week | Whole app | 6 of 7 modules live on one login and one database. Scouting's slot is ready. |
| 2 | Standardise every employee's EOD with an SLM | EOD + SLM → Submit EOD | The person writes in plain words. The worker sends it to **Unsloth (gemma-4-E2B)**, which returns task / metric / value / source / blocker. Any number the person didn't write is removed. The person reviews and corrects. Rules R1/R3 are checked in the database. How much the person had to change is scored on the Brain. |
| 3 | DSP as a separate flow: media mapping + opportunity mapping in related industries | DSP | Own section and own tables. **Media map:** which channels fit which industry. "Suggest with AI" asks Unsloth, and the result stays *suggested* until a lead approves it. **Opportunity map:** finds brands in industries we already sell to that have no deal yet (Ajio next to Myntra, Nykaa next to Tira, and so on). One click turns an opportunity into a task. **Campaigns:** planned vs actual ROAS. |
| 4 | Separate place to add agents, humans and agent + human workflows | People & agents, Workflows | Add agents (job, autonomy L0–L3, kill switch). Build workflows step by step: who does each step (agent or person) and which steps need approval (lead / finance / admin). Starting a run puts every step on the Task board. An agent step that sends messages or moves money cannot be saved without an approval step. |
| 5 | Recursion and feedback loops built in, for employees and agents | Brain → Feedback loop / Improvement | Every module records what it expects when work starts and what actually happened at the end. Revenue: reported vs confirmed. EOD: AI fields vs corrected. Workflows: an agent's step approved = 1, rejected = 0. DSP: planned vs actual ROAS. Scores, bias (always over or under), and improvement notes that go back into the next run. |
| 6 | Omnichannel scouting agents, 4–6 people day and night | Scouting slot | Waiting for Nihal's files. The Core already has `parties`, `deals`, `tasks` and the "Lead qualification" workflow (scouting agent → lead approval → person calls) ready for it. |
| — | Games and Media tracks layered on this | Deals, DRR board, Brain | Every deal carries `track` (core / games / media), and the DRR board and Brain filter by it. |
| — | PATE related to this build | Deals | Every deal carries the PATE `client_code`. Reading outstanding amounts from PATE is the next step. |
| — | Works on mobile and laptop (meeting) | Whole app | Sidebar on laptops; top bar with a slide-in menu on phones. Tables scroll sideways. |
| — | Unsloth for all agents | `agents/eod/llm_client.py`, `supabase/functions/llm`, `src/lib/llm.ts` | One model path everywhere. The key stays on the server or the worker, never in the browser. |

## 3. Safety rules kept

- Agents only draft. A person approves anything that goes out or touches money.
- Revenue entries are never edited (corrections are new rows). Proof is needed before confirming. The reporter can't confirm their own entry.
- The EOD worker uses its own database role and can only claim and post EOD jobs.
- AI media suggestions and opportunities don't count until a lead approves them.

## 4. Checked

- All 7 migrations run on a fresh Postgres 16 + pgvector, and run a second time without errors. Demo seed and cleanup work too.
- Tested as real users:
  - EOD: queue → worker → extraction → review → score
  - Revenue: report → confirm by finance (self-confirm blocked, edits blocked) → DRR colours
  - DSP: opportunity → task; a member cannot approve a media fit
  - Workflows: run → approval (a member can't approve; admin approves) → next step → done, agent scored
- EOD worker: 14 Python tests pass, including a real HTTP call to a fake Unsloth server.
- App: TypeScript check clean, production build clean, 11 frontend tests pass. Every new screen was rendered with demo data on laptop and phone sizes, with no console errors.
- **Not checked:** the real Supabase project and the real Unsloth server. Their access wasn't available here.

## 5. Still open

1. Nihal's omnichannel scouting files.
2. PATE: read outstanding and vendor payments per `client_code`.
3. Google / Meta read-only sync for campaign numbers (typed in by hand in V1).
4. Improvement notes are still written by a lead. Auto-drafting them is next.

## Update · 7 Dec 2026 (after the PIOS review meeting)
- **Lead finder (scouting)** added from `hemant-nawade/linkedin-lead-scout`: migration `0008_scouting.sql`, page `/scouting`.
  Rule-based qualification ported to TypeScript (keywords, intent, lead type, vertical, CPA/CPL…, GEO, contacts, risky-category flag, post date from the LinkedIn id). Duplicate posts are blocked. Pipeline New → Reviewed → Contacted → Won/Lost. "Make company + task" creates a party and a follow-up task (event `lead.converted`). Every lead carries a PIOS information state (observed / inferred / verified).
  Not yet: automatic Google discovery (needs a Serper key), the Playwright scout-session script, Telegram alerts, vendor webhook.
- **AI is OFF.** Unsloth is not connected. AI buttons show "coming soon" and are disabled unless `VITE_AI_ENABLED=true`. Agent runs and scores on Home are sample data.

## Update · 11 Dec 2026 · Central reporting (Prathmesh sir's review)
What sir asked → where it is:
- **One common infra, demand → data pipeline → supply:** a *pipeline* per client source (Hypd Meesho, LehLah Nykaa, Snapdeal…), with many *partners* (destinations) each owning tracking IDs / PIDs. Page: Reporting → Business snapshot.
- **4 types:** 1 Sheet to sheet · 2 CRM to sheet / MMP · 3 MMP to sheet / Email · 4 Misc. Set per pipeline, filter on the snapshot.
- **Task 1 · production grade, anyone can switch on/off and change % and values:** on/off switch per pipeline and per partner; "Change commission" per partner (dynamic %, e.g. pass 70 / keep 30) with a required reason and a full change log. A percentage cannot be changed any other way.
- **Task 2 · plug and play:** "New pipeline" (pick the type) and "Add partner" (name, IDs, %, partner sheet). Data comes in by CSV upload with column mapping (saved per pipeline) or by the Apps Script connector (`integrations/apps-script/push_to_parivestra.gs`, daily trigger, per-pipeline key).
- **Snapshot numbers like the "Parivestra Business Snapshot" sheet:** WRR / MRR / DRR (revenue) and WRC / MRC / DRC (what we keep) per pipeline and in total; passed to partners; problems.
- **Engine (in the database, `report_ingest`):** clean IDs (case/spaces), map ID → partner per pipeline, whole-row duplicate check, date check, split gross commission by the partner's %, log a run; unknown IDs, IDs under two partners, bad rows and missing % become "Problems to check". "Re-check unknown IDs" re-maps after you fix a mapping.
- **Second brain:** "Send this month's numbers to the Brain" writes revenue, our commission and orders as observed facts on the client's profile. Model-based insights wait for AI (still off).
- **Scouting link:** "Find more partners" opens Lead finder for that client.
- Seeded from the Reporting Logic sheet (10 pipelines, 37 partners, all IDs; no passwords). Only Hypd Meesho has a known % (80 to partners, from the script). All pipelines start **off**.

Not done yet: writing back into each partner's Google Sheet (the existing scripts still do that), AppsFlyer API pull, UpPromote export. The Hypd source sheet is not shared with us, so its exact columns are not confirmed.

## Update · 11 Dec 2026 (evening) · Reporting rebuilt into sir's three parts
Feedback from the 11 Dec call: reporting needs three sub-sections, backend utility first, UI can stay simple.
- **Add accounts** (`/reporting/accounts`): add demand (client, sub-account, Type 1–4, input source, default %), then add supply under an existing demand (partner, PIDs, %, destination sheet). Supply cannot be added without a demand.
- **Master view** (`/reporting/master`): the Reporting Logic sheet as a live matrix. Rows = demand accounts, columns = supply partners, cell = commission going to that partner, its % and orders. Today / last 7 days / this month. Open a row to see every PID; click a cell to see its PIDs and change the % (logged).
- **Reports** (`/reporting/reports`): every demand → supply report. View CSV for any dates and download it. Email automation per report: recipients, CC, frequency (daily / weekly / monthly), hour (IST), subject and message with placeholders, CSV attached. Daily = yesterday, weekly = last 7 days, monthly = last month. Sending runs through Apps Script MailApp on the company Google account (`integrations/apps-script/send_parivestra_reports.gs`, hourly trigger); a report is never sent twice for the same period, failures are shown on the page.
- **Dashboard** (`/reporting`): weekly and monthly level (WRR / MRR / DRR, WRC / MRC / DRC).
- EaseMyTrip and Google added as AppsFlyer (Type 3) demand accounts.
- Waiting on: Krishna sir's email template; Hypd source sheet access.

## Update · 11 Dec 2026 (afternoon)
- **Hypd source columns confirmed** from "Copy of HYPD <> Parivestra | FY26-27" (shared by Krishna sir):
  - Meesho, tab **Sales** (≈4.3 lakh rows, one row per order line): `order_date`, `influencer_username` (the partner ID), `order_value`, `commission_value`, `brand_name`, `tag` (affiliate / non-affiliate). The Summary tab counts only `tag = affiliate`.
  - Amazon, tab **Amazon Earning**: `Date shipped`, `Hypd_Username` (the partner ID; *not* `Tracking ID`), `Quantity`, `Revenue`, `Earnings`, `Type` (SALES / RETURN, returns are negative).
- CSV load: column guessing fixed for these headers, "only rows where … equals …" filter (defaults to `tag = affiliate`), no orders column → 1 order per row.
- `push_to_parivestra.gs`: reads only the last N rows (big sheets), `only` filters, defaults set for Hypd Meesho, Amazon settings in a comment.
- **AppsFlyer connector** by Arya: `integrations/apps-script/appsflyer_to_parivestra.gs` (Partners by date report, per-PID counts × ₹ rate, sends only changes so late AppsFlyer updates don't double count). Waiting on paid event + ₹ rate per client and the AppsFlyer token.
- Email templates from the two mails vendors get today (0012).
