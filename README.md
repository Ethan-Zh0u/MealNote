# FitTwin Food Journal (MealNote)

Private development repository for FitTwin Food Journal, a mobile PWA for logging meals, drinks, water, and sports supplements. Meal entries and photos stay in the user's browser storage. The backend handles accounts, daily AI limits, and DeepSeek API requests.

Live deployment: https://fittwin-journal.fittwin-mealnote.workers.dev (turn on a VPN or proxy in mainland China before opening `*.workers.dev`). Team setup, invite code, and iPhone/Android home-screen installation steps are in [web/README.md](web/README.md).

## Repository layout

- `web/src/`: React frontend, bilingual UI strings, browser storage helpers, and client-side OCR setup.
- `web/shared/`: shared nutrition calculation, food and drink catalogs, daily advice, and built-in skills.
- `web/worker/`: Cloudflare Worker entrypoint ([web/worker/index.js](web/worker/index.js)) backed by D1 (`fittwin-journal-db`) and static assets from `web/dist/`.
- `web/server/`: Node.js and Express server ([web/server/start.js](web/server/start.js)) backed by PostgreSQL, with optional Web Push reminders.
- `web/deploy/windows/`: Windows service and auto-update scripts ([web/deploy/windows/README.md](web/deploy/windows/README.md)).
- `web/tests/`: Node test suite covering storage, nutrition rules, API contracts, and the Cloudflare Worker.
- `scripts/publish-public.sh`: exports `web/` from a committed revision, runs hygiene and build checks, and pushes it to `Nitto793/FitTwin_Ressearch`.

## Local development

Run these commands from `web/` with Node.js `>=24.10.0`:

```sh
npm install
npm run build
npm test
```

To run the local Node server on port `8787`, copy `web/.env.example` to `web/.env`, fill in `DATABASE_URL`, `SESSION_SECRET`, and optionally `DEEPSEEK_API_KEY`, then run:

```sh
npm start
```

Without a PostgreSQL `DATABASE_URL`, `npm test` skips the PostgreSQL integration test while running the rest of the suite.

## Deployment and public sync

Deploy the production Cloudflare Worker (`fittwin-journal`, configured in [web/wrangler.jsonc](web/wrangler.jsonc)) from `web/`:

```sh
npx wrangler deploy
```

Set `DEEPSEEK_API_KEY`, `SESSION_SECRET`, and `JOURNAL_INVITE_CODE` as Cloudflare Worker secrets before deploying.

To sync committed changes under `web/` to `PredictionEngine/formats/MealScan/web` on the `release/food-journal-web` branch of `Nitto793/FitTwin_Ressearch`, run from the repository root:

```sh
./scripts/publish-public.sh
```

Pass `--dry-run` to run the export, hygiene checks, clean `npm ci`, `npm run build`, and `npm test` without pushing.
