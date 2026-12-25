<p align="center">
  <img src="./web/public/journal-icon-rounded.png" width="108" alt="FitTwin Food Journal app icon">
</p>

<h1 align="center">FitTwin Food Journal</h1>

<p align="center">
  Tell MealNote what you ate, check the portions and save the meal to your FitTwin journal. You can also take a photo, scan a nutrition label or choose foods by hand.
</p>

<p align="center">
  <a href="https://fittwin-journal.fittwin-mealnote.workers.dev"><img src="https://img.shields.io/badge/Live_Demo-Personal_Instance-a63d22?style=for-the-badge" alt="Live Demo"></a>
  <img src="https://img.shields.io/badge/Platform-iOS_%26_Android_PWA-3d352e?style=for-the-badge" alt="Platform">
  <img src="https://img.shields.io/badge/Language-EN_%2F_%E4%B8%AD%E6%96%87-6b6157?style=for-the-badge" alt="Bilingual">
  <img src="https://img.shields.io/badge/License-MIT-4f6d5a?style=for-the-badge" alt="MIT License">
</p>

<p align="center">
  <a href="#try-it-on-your-phone">Live Demo</a> ·
  <a href="#log-a-meal-with-ask-ai">Try Ask AI</a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="#install-as-a-phone-app">Install PWA</a> ·
  <a href="#features-at-a-glance">Features</a> ·
  <a href="#illustrated-walkthrough">Walkthrough</a>
</p>

---

## Try it on your phone

[Open FitTwin Food Journal](https://fittwin-journal.fittwin-mealnote.workers.dev) in Safari on iPhone or Chrome or Edge on Android. Create an account with a username and password. The app opens in English. Tap **中文** on the sign-in screen or open **Settings → Language** after signing in.

The demo runs on the author's personal instance. Entries and settings sync to your account. Use sample meals to try it out, or [run your own copy](#run-locally). If your network blocks `workers.dev`, open the link in a standalone browser on a network that allows it.

### Log a meal with Ask AI

On the home screen, type in **What did you have?** and tap **Send**. Try this conversation with an internet connection and AI enabled.

| Send this message | What to check |
| --- | --- |
| Can you log two boiled eggs and a glass of water for lunch yesterday? | Ask AI keeps the eggs with lunch and asks how much water you drank. |
| Actually, only one egg was mine. | The portion changes to one egg. You can still answer the water question. |
| The glass was 400 ml, I left a quarter of it. | The preview shows one egg and 300 mL of water for yesterday's lunch. |
| Save it. | Open yesterday in the calendar. Both items should appear in a single lunch entry. |

You can also tap **Save to journal**. While the preview is open, `Don't save yet` keeps it available to edit. `Cancel` discards it. Asking `What if I had another glass?` leaves the journal unchanged.

To add something to a past date, select the date first. Check **Logging to** under the week strip, then use Ask AI or a logging button. Tap **Today** to return.

### Install as a phone app

Add the journal to your home screen, then sign in with your existing account.

<table>
  <tr>
    <th align="left" width="50%">iPhone (Safari)</th>
    <th align="left" width="50%">Android (Chrome / Edge)</th>
  </tr>
  <tr>
    <td valign="top">
      <ol>
        <li>Open the live URL in <b>Safari</b> and wait for the page to render.</li>
        <li>Tap <b>Share</b>.</li>
        <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
        <li>Tap <b>Add</b> and launch FitTwin from your home screen.</li>
      </ol>
    </td>
    <td valign="top">
      <ol>
        <li>Open the live URL in <b>Chrome</b> or <b>Edge</b> and wait for the page to render.</li>
        <li>Open the browser menu.</li>
        <li>Select <b>Install app</b> or <b>Add to Home screen</b>.</li>
        <li>If your browser offers it, you can also use <b>Settings → Install web app</b>.</li>
      </ol>
    </td>
  </tr>
</table>

After signing in online, you can review saved entries and edit them offline on that device. Reconnect to sync. If an update fails, open **Settings → Sync now**.

## Features at a glance

| I want to… | Where to start |
| --- | --- |
| Repeat a meal | Open **Usuals & recent**, choose an entry and check the portions. Use a multiplier such as **0.5×** for half of every item, then tap **Log this intake**. |
| See today's totals | The home screen shows calories, protein and fluids. Tap **Nutrition** for the full breakdown. Unknown values stay separate from measured zeroes. |
| Finish a drink later | Open **More → Drinks**. When logging one drink for today, choose **Confirm amount later** or **Remind me in 20 min** if reminders are enabled. Open **Pending drinks** and enter what you drank. The drink counts towards totals after confirmation. |
| Add water | Tap **+250 mL** on the home screen or open **More → Water** to choose a container, enter a custom amount or check a photo. Check how much you drank before saving a photo estimate. |
| Record a supplement | Open **More → Supplements**. Pick a saved recipe or enter the label values and the amount you took. Saving a recipe alone leaves daily totals unchanged. |
| Plan the next meal | Tap the pen in the home input to open **Ask AI** for the selected day. Reopen it to read earlier messages for that day. |

## Run locally

Use Node.js 24.10.0 or newer. The public copy lives inside the FitTwin research repository. The following commands check out just the MealNote project.

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/Nitto793/FitTwin_Ressearch.git
cd FitTwin_Ressearch
git sparse-checkout set PredictionEngine/Ethan/MealNote
cd PredictionEngine/Ethan/MealNote/web
```

If you already have the standalone MealNote repository, start in its `web/` directory. Install the locked dependencies and create a local configuration file on first use.

```sh
npm ci
cp -n .env.example .env
npm run build
npm start
```

Open [localhost:8787](http://localhost:8787). The server creates a local session secret and a SQLite database at `web/data/journal.sqlite` when `DATABASE_URL` is empty.

Manual entry, on-device label recognition and common Ask AI commands work without a model key. Try `Log 300 mL of water`. For photo estimates, product searches and open-ended questions, set `DEEPSEEK_API_KEY` in `web/.env` and restart the server. Keep that file private.

## Illustrated walkthrough

### 1. Log a meal from photos

```mermaid
flowchart TD
    Food["Photo"] --> Framing{"Single or Two angles?"}
    Framing -->|Single| Overhead["Take one overhead photo"]
    Framing -->|Two angles| Pair["Take an overhead photo, then a side photo"]
    Overhead --> Review["Review photos → Identify food"]
    Pair --> Review
    Review --> Estimate["Check detected items and estimated portions"]
    Estimate --> Save["Save to journal"]
```

| Frame the plate | Hold the phone steady |
| :---: | :---: |
| <img src="./web/src/assets/plate.png" width="260" alt="Line drawing of a plate with rice and vegetables"> | <img src="./web/src/assets/grip.png" width="260" alt="Line drawing of a hand holding a phone with its camera facing down"> |
| Start directly above the plate and keep the whole meal in view. | For **Two angles**, leave the plate in place and take a second photo from the side. |

1. Tap **Photo**. Choose **Single** or **Two angles**. Crop or rotate the photos if needed.
2. Tap **Identify food**. Check the selected items and tap a row to adjust its portion. If you use **Ask AI** to change a portion, tap **Apply to preview** to return to the estimate.
3. Tap **Save to journal**. For an existing photo or order screenshot, use **More → Photo or order** and choose **Meal photo** or **Order / receipt**.

### 2. Correct a saved meal

```mermaid
flowchart TD
    Open["Open the saved meal"] --> Method{"How do you want to edit it?"}
    Method -->|Ask AI| Ask["Change the rice to 120 g"]
    Ask --> Check["Check the old and new amounts"]
    Check --> Confirm["Confirm change"]
    Method -->|By hand| Row["Tap the rice and edit its portion"]
    Row --> Save["Save changes"]
    Confirm --> Updated["Check the original entry and the daily totals"]
    Save --> Updated
```

If you logged two lattes, identify the cup by time. For example, send `I only drank half of the afternoon latte.` With two 350 mL cups, the saved total stays at 700 mL until you confirm. The revised total is 525 mL. The morning cup stays at 350 mL.

To remove a single food, check the name on the removal button before tapping it. Typing `Save` cannot confirm a deletion. Choose **Keep entry** to cancel the removal.

### 3. Check the source and the portion

For a burger, fries and a drink, check each line separately. A published menu may describe a whole packet of fries. If you ate only a few, the journal needs a portion estimate or a weight before it can scale the menu values. A **Category estimate** uses a similar food or drink when exact product data is missing.

Open **Item nutrition & sources** in a saved meal with several items to review the figures. If you have the package, use **Scan label** and check whether the values refer to one serving, 100 g or 100 mL.

### 4. Save a shortcut for a regular drink

In Ask AI, send `Save a large iced Americano as a shortcut`. Check the cup size and nutrition, then tap **Save drink usual**. The drink appears in **More → Drinks → My drinks** and **More → My usuals → Drinks**. Daily totals stay unchanged.

Tapping a shortcut in **My drinks** logs one full cup immediately. Tap **Undo** to remove that cup. If you only drank half, open the entry and tell Ask AI `I only drank half.` Check the revised amount before confirming.

For a closer look at a meal, open **History and meal tools** in the entry. Manage built-in and imported skills in **Settings → Skill library**.

## Development & deployment

### Repository layout

| Path | Role |
| :--- | :--- |
| `web/src/` | React frontend, bilingual UI strings, local IndexedDB storage, cloud sync client, and client-side OCR |
| `web/shared/` | Shared nutrition math, food and drink catalogs, daily advice, context builder, and built-in skills |
| `web/worker/` | Cloudflare Worker entrypoint ([web/worker/index.js](web/worker/index.js)) backed by D1 (`fittwin-journal-db`) and static assets |
| `web/server/` | [Node.js and Express server](web/server/start.js) with SQLite or PostgreSQL and optional Web Push |
| `web/tests/` | Node test suite covering storage, sync, nutrition rules, Ask AI scenarios, API contracts, and the Worker |
| `scripts/publish-public.sh` | Available in the standalone repository. Checks the export and syncs the project to the public repository. |

### Local development & testing

From `web/`, run the full suite or focus on conversation and review behavior.

```sh
npm test
node --test tests/spoken-turns.test.js tests/ask-shortcuts.test.js tests/review-flow.test.js
```

The tests simulate model and search responses. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to include the account integration test. The running server uses `DATABASE_URL` and `SESSION_SECRET` for PostgreSQL. See the [developer guide](web/README.md) for the request flow and test fixtures.

### Deployment and public sync

The hosted app uses a Cloudflare Worker and D1. Before deploying your own copy, configure your Worker name and D1 binding in [web/wrangler.jsonc](web/wrangler.jsonc). Set `SESSION_SECRET` and `DEEPSEEK_API_KEY` as Worker secrets. Set `JOURNAL_INVITE_CODE` to restrict sign-up. The hosted version supports pending drinks. Web Push reminders require the Node server with VAPID configured.

```sh
# From web/
npm run build
npx wrangler deploy
```

The maintainer runs the following command from the standalone repository root to verify a committed export of `README.md`, `LICENSE` and `web/`. Omit `--dry-run` to publish that revision to `PredictionEngine/Ethan/MealNote` on the public `main` branch.

```sh
bash scripts/publish-public.sh "$(git rev-parse HEAD)" --dry-run
```

## Roadmap: local diet & nutrition literature RAG

Ask AI currently answers `research` questions through live web search (`/v1/tools/search`), while **Daily advice** uses fixed adult reference thresholds in [web/shared/advice.js](web/shared/advice.js). The next stage adds a focused local diet-health literature layer inside MealNote to ground daily dietary advice and nutrition Q&A in vetted public health guidelines and systematic reviews.

### Planned architecture

1. **Diet-health starter corpus (15 to 30 papers and guidelines)**: Focus strictly on everyday diet quality and the nutrients tracked by MealNote (`kcal`, `protein`, `carbs`, `fat`, `sugar`, `fiber`, `sodium`, `caffeine`, `fluid`). Broader training, sleep, and readiness literature lives in the FitTwin What-If module.
2. **Stage 1: D1 FTS5 full-text retrieval with web fallback**: Store section-level chunks and verified summaries in Cloudflare D1 with `title`, `authors`, `year`, `doi` or `isbn`, `topic`, and `section` metadata. When Ask AI handles daily nutrition advice or `research` queries, pull matching local chunks as `paper-source-N` facts and pass them through the existing answer and review pipeline. Fall back to `/v1/tools/search` when the local corpus has no strong match.
3. **Stage 2: Optional hybrid vector retrieval**: If the diet corpus expands to several hundred documents, generate offline embeddings from the same D1 chunk table into Cloudflare Vectorize while keeping the Ask AI fact schema and frontend source links unchanged.

### Initial diet-health references for Daily advice

| Daily advice metric | Reference | Identifier | Key guidance covered |
| :--- | :--- | :--- | :--- |
| Sugar | WHO (2015), *Guideline: Sugars Intake for Adults and Children* | ISBN `978-92-4-154902-8` / NCBI `NBK285556` | Free sugars below 10% of total energy (conditional target below 5%) |
| Sodium | WHO (2012), *Guideline: Sodium Intake for Adults and Children* | ISBN `978-92-4-150483-6` / NCBI `NBK133558` | Adult sodium intake below 2,000 mg/day |
| Non-sugar sweeteners | WHO (2023), *Use of Non-Sugar Sweeteners: WHO Guideline* | ISBN `978-92-4-007361-6` / NCBI `NBK592355` | Guidance on zero-sugar drinks and long-term weight control |
| Dietary fiber & carbs | Reynolds et al. (2019), *The Lancet* | DOI `10.1016/S0140-6736(18)31809-9` / PMID `30638909` | 25 to 29 g/day dietary fiber and whole-grain intake meta-analysis |
| Total fat | WHO (2023), *Total Fat Intake for the Prevention of Unhealthy Weight Gain* | ISBN `978-92-4-007365-4` | Adult total fat guidance for weight management |
| Caffeine | EFSA NDA Panel (2015), *EFSA Journal* | DOI `10.2903/j.efsa.2015.4102` | General healthy adult daily caffeine reference (400 mg/day) |
| Ultra-processed foods | Lane et al. (2024), *BMJ* | DOI `10.1136/bmj-2023-077310` / `PMC10899807` | Umbrella review linking high UPF exposure to cardiometabolic risks |
| Protein | ISSN Position Stand: Protein and Exercise (2017), *JISSN* | DOI `10.1186/s12970-017-0177-8` / `PMC5477040` | Daily protein (1.4 to 2.0 g/kg) and per-meal distribution (20 to 40 g) |
| Meal timing | ISSN Position Stand: Nutrient Timing (2017), *JISSN* | DOI `10.1186/s12970-017-0189-4` / `PMC5596471` | Evenly spaced protein feedings and post-exercise fueling |
| Hydration | Sawka et al. (2007), ACSM Position Stand, *MSSE* | DOI `10.1249/mss.0b013e31802ca597` / PMID `17277604` | Fluid and electrolyte replacement principles |
