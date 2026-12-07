<p align="center">
  <img src="./web/public/journal-icon-rounded.png" width="108" alt="FitTwin Food Journal app icon">
</p>

<h1 align="center">FitTwin Food Journal</h1>

<p align="center">
  A mobile-first PWA for logging daily meals, drinks, water, and sports supplements with AI photo estimates, on-device label OCR, and conversational Ask AI.
</p>

<p align="center">
  <a href="https://fittwin-journal.fittwin-mealnote.workers.dev"><img src="https://img.shields.io/badge/Live_App-Open_Journal-a63d22?style=for-the-badge" alt="Live App"></a>
  <img src="https://img.shields.io/badge/Platform-iOS_%26_Android_PWA-3d352e?style=for-the-badge" alt="Platform">
  <img src="https://img.shields.io/badge/Language-EN_%2F_%E4%B8%AD%E6%96%87-6b6157?style=for-the-badge" alt="Bilingual">
  <img src="https://img.shields.io/badge/Runtime-Cloudflare_Workers_%2B_D1-c2593a?style=for-the-badge" alt="Cloudflare Workers">
</p>

<p align="center">
  <a href="#try-it-on-your-phone">Try on Phone</a> ·
  <a href="#install-as-a-phone-app">Install PWA</a> ·
  <a href="#features-at-a-glance">Features</a> ·
  <a href="#illustrated-walkthrough">Walkthrough</a> ·
  <a href="#development--deployment">Development</a>
</p>

---

## Try it on your phone

| Access | Details |
| :--- | :--- |
| **Live URL** | https://fittwin-journal.fittwin-mealnote.workers.dev |
| **Languages** | Defaults to English with a one-tap Chinese switch at the top |
| **Account & sync** | Open sign-up with your own username and password (no invite code required). Entries and settings sync across your devices and remain viewable offline. |

> [!NOTE]
> Opening from mainland China requires a VPN or proxy before visiting `*.workers.dev`. Use **Safari** on iPhone or **Chrome / Edge** on Android rather than WeChat's built-in browser. Without a proxy on a restricted network, the page can stall while connecting.

### Install as a phone app

Add FitTwin to your home screen to run it full-screen like a native app:

<table>
  <tr>
    <th align="left" width="50%">iPhone (Safari)</th>
    <th align="left" width="50%">Android (Chrome / Edge)</th>
  </tr>
  <tr>
    <td valign="top">
      <ol>
        <li>Open the live URL in <b>Safari</b> and wait for the page to render.</li>
        <li>Tap <b>Share</b> in the bottom toolbar.</li>
        <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
        <li>Tap <b>Add</b> and launch FitTwin from your home screen.</li>
      </ol>
    </td>
    <td valign="top">
      <ol>
        <li>Open the live URL in <b>Chrome</b> or <b>Edge</b> and wait for the page to render.</li>
        <li>Tap the browser menu (three dots) in the top-right corner.</li>
        <li>Select <b>Install app</b> or <b>Add to Home screen</b>.</li>
        <li>Or after signing in, open <b>Settings → Install web app</b>.</li>
      </ol>
    </td>
  </tr>
</table>

Once signed in online, you can browse and edit saved entries offline. AI photo estimates and open Ask AI questions require an internet connection.

## Features at a glance

<table>
  <tr>
    <td valign="top" width="50%">
      <h3>Photo &amp; Label Logging</h3>
      Snap one overhead shot or use <b>Two angles</b> (overhead + side) for AI meal estimation. Scan printed nutrition tables on-device with OCR, upload order screenshots, or pick from the built-in food and drink catalog.
    </td>
    <td valign="top" width="50%">
      <h3>Context-Aware Ask AI</h3>
      Edit portions in plain language (<code>"I ate half the rice"</code>), save one-tap drink shortcuts, plan meals around workouts with DeepSeek thinking mode, and check cited brand labels or sports nutrition research.
    </td>
  </tr>
  <tr>
    <td valign="top" width="50%">
      <h3>Hydration &amp; Supplements</h3>
      Log water with quick vessel buttons, undo the latest water entry, estimate bottle volume from a photo, or track pending drinks. Log <b>Protein powder</b>, <b>Creatine</b>, and <b>Energy gel</b> by scoop, serving, or grams.
    </td>
    <td valign="top" width="50%">
      <h3>Daily Nutrition Overview</h3>
      Track all 7 daily metrics in one row on the home screen (protein, carbs, fat, fiber, sugar, sodium, caffeine). Open <b>Daily nutrition</b> for reference scales and caffeine sources. A dash marks unknown values; an asterisk marks partial totals.
    </td>
  </tr>
</table>

## Illustrated walkthrough

### 1. Log a meal from photos

```mermaid
flowchart TD
    Food["Food → Take photo"] --> Framing{"Single or Two angles?"}
    Framing -->|Single| Overhead["Take one overhead photo"]
    Framing -->|Two angles| Pair["Take an overhead photo, then a side photo"]
    Overhead --> Review["Review photos → Identify food"]
    Pair --> Review
    Review --> Estimate["Check detected items and estimated portions"]
    Estimate --> Save["Save to journal"]
```

| Step 1: Overhead shot | Step 2: Side shot in **Two angles** mode |
| :---: | :---: |
| <img src="./web/src/assets/plate.png" width="260" alt="Line drawing of a plate with rice and vegetables"> | <img src="./web/src/assets/grip.png" width="260" alt="Line drawing of a hand holding a phone with its camera facing down"> |
| Hold the phone directly above the plate so the whole meal fits in the frame. | Keep the plate in place, move the phone to the side, and aim the lens at the same serving. |

1. Tap **Food** or **Drinks** below the calendar (when browsing a past date, top buttons default to today; use the backfill bar below them to add to a past date).
2. Take one or two photos, crop or rotate if needed, then tap **Identify food** or **Identify drink**.
3. Keep the items you actually had checked. To adjust an amount before saving, open **Ask AI**, state the portion, and tap **Apply to preview**.
4. Tap **Save to journal**. For an existing picture, use **Food → Photos & orders → Meal photo**.

### 2. Correct a portion or save a drink shortcut with Ask AI

```mermaid
flowchart LR
    Entry["Open saved meal"] --> Ask["Ask AI → State actual portion"]
    Ask --> Preview["Review before/after card"]
    Preview --> Confirm["Confirm change"]
    Confirm --> Details["Updated in Meal details"]
```

- **Adjust a meal**: Open a saved entry, tap **Ask AI**, and type `"Change the rice I ate to 120 g"`. Review the before/after card and tap **Confirm change**.
- **Save a drink shortcut**: In **Drinks**, ask `"Save a large Luckin Americano as a shortcut"` and tap **Save shortcut**. Next time, one tap in **Drinks** or **Water** logs the full cup.
- **Plan around training**: Open **Today's advice** and ask `"What if I lift tonight?"` or `"What should I have for dinner?"`. Ask AI uses your selected date, device time, recorded totals, recent 7-day summary, and up to four recent turns.

> [!TIP]
> Only public product names or general research topics are sent to web search. Open the source links below an answer or preview to inspect cited labels, and run built-in or imported JSON skills from **Meal breakdown**.

## Development & deployment

### Repository layout

| Path | Role |
| :--- | :--- |
| `web/src/` | React frontend, bilingual UI strings, local IndexedDB storage, cloud sync client, and client-side OCR |
| `web/shared/` | Shared nutrition math, food and drink catalogs, daily advice, context builder, and built-in skills |
| `web/worker/` | Cloudflare Worker entrypoint ([web/worker/index.js](web/worker/index.js)) backed by D1 (`fittwin-journal-db`) and static assets |
| `web/server/` | Node.js and Express server ([web/server/start.js](web/server/start.js)) backed by PostgreSQL with optional Web Push |
| `web/tests/` | Node test suite covering storage, sync, nutrition rules, Ask AI scenarios, API contracts, and the Worker |
| `scripts/publish-public.sh` | Exports `web/` from a committed revision, runs hygiene/build/test checks, and syncs to `Nitto793/FitTwin_Ressearch` |

### Local development

Run from `web/` with Node.js `>=24.10.0`:

```sh
npm install
npm run build
npm test
```

To run the local Node server on port `8787`, copy `web/.env.example` to `web/.env`, set `DATABASE_URL`, `SESSION_SECRET`, and optionally `DEEPSEEK_API_KEY`, then run `npm start`. Without `DATABASE_URL`, `npm test` skips the PostgreSQL integration test while running the rest of the suite.

### Production deploy & public sync

Deploy the Cloudflare Worker (`fittwin-journal`, configured in [web/wrangler.jsonc](web/wrangler.jsonc)) from `web/`:

```sh
npx wrangler deploy
```

Set `DEEPSEEK_API_KEY` and `SESSION_SECRET` as Cloudflare Worker secrets before deploying (optionally set `JOURNAL_INVITE_CODE` if you want invite-only sign-up). To sync committed changes under `web/` to `PredictionEngine/formats/MealScan/web` on `Nitto793/FitTwin_Ressearch` (`release/food-journal-web`), run from the repository root:

```sh
./scripts/publish-public.sh
```

Pass `--dry-run` to run the export, hygiene checks, clean `npm ci`, `npm run build`, and `npm test` without pushing.
