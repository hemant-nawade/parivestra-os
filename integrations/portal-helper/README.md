# Portal helper (Arya)

Fetches yesterday's report from portals that have a captcha (UpPromote / Hypd Storefront, Tomhill…) and sends it to Parivestra OS.
A person solves the captcha, only when the saved login has expired. Nothing is bypassed.

## Setup (once, on the helper PC)
1. `npm install` · `npx playwright install chromium` (Google Chrome must be installed too)
2. Copy `env.example` → `.env` and fill it (never commit `.env`). Copy `portals.example.json` → `portals.json` and fix the real URLs and the vendor's unique ID.
3. Reporting → Setup → the account → **Edit** → *Portal helper* = `uppromote` (the name in `portals.json`). Save.

## Use
- `node helper.js listen` (or double-click `run_helper.bat`) and leave it open. On Setup, press **Fetch now** on the account.
  The helper opens the portal; if asked, solve the captcha and click Login. The card shows the status.
- `node helper.js uppromote` fetches once, without the website button.
- `node send_to_parivestra.js uppromote 2026-12-20` re-sends a saved CSV.

Needs Supabase migration `0028`. Not in git: `.env`, `portals.json`, `profile-*` (saved login), `exports/`, `logs/`.
