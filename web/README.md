# FitTwin Food Journal for web

The mobile web app defaults to English and includes an in-app switch for Chinese. FitTwin opens on the date picker, weekly record strip, drink and supplement shortcuts, daily totals, water log and timeline. The bottom dock contains water shortcuts, **Snap food**, **Snap drink** and the **Manual** menu.

- **Food and drinks.** Take one photo, capture two angles or scan a nutrition label. Review, crop or rotate pictures before sending the selection for analysis. Use the food catalogue, drink tags or a custom entry to log manually. A meal can contain several items and drinks.
- **Review and questions.** Confirm which items you had and how much, then save. Ask AI from the estimate or the saved meal. The app calculates simple facts locally, previews portion changes before saving, and keeps each meal's conversation on the device. For open questions, DeepSeek classifies, drafts and checks the response. The skill library accepts JSON skills and shows their input scope before running.
- **Water, drinks and supplements.** Use quick amounts, undo, water history, a custom goal or a photo volume estimate. Confirm how much of a pending drink you had before it enters daily totals. Protein powder, creatine and energy gel support serving units, label values and saved presets.
- **Daily review.** View nutrient totals, coverage and advice. What If compares the selected day's records with a portion scenario without saving it.

PostgreSQL has a `journal_users` table with `username` and `password_hash`. A signed HTTP-only cookie remembers this browser or installed app for 30 days. Signing out clears the cookie and ends its session on the running server. Keep `SESSION_SECRET` stable across restarts.

IndexedDB stores records, estimates, drafts, settings and photos for each user on the current device. Signing out leaves these records on this device. Opening the same account on a different device starts with that device's journal. After the first online sign-in and page load, the installed app can open the cached interface and show or edit the local journal offline. DeepSeek and new remote reminders require a connection.

The browser processes label OCR on the device. The first use downloads the bundled Chinese and English recognition files from the journal server. When users choose AI estimation or ask an open question, the backend forwards the selected photos or text. Ask AI sends the facts for one meal. The daily AI suggestion sends the recorded totals and coverage. The backend does not save meal content in PostgreSQL.

## Windows

1. Install [Node.js 24 LTS](https://nodejs.org/en/download/) and [PostgreSQL](https://www.postgresql.org/download/windows/). In pgAdmin or psql, create a login named `journal` and an empty database named `fittwin_journal` owned by that login.
2. In PowerShell, change to the `web` directory inside MealScan. Copy the configuration template and install the packages.

   ```powershell
   Copy-Item .env.example .env
   npm.cmd ci
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

3. Set `DATABASE_URL` in `.env`. URL-encode any special characters in the database password. Paste the generated value into `SESSION_SECRET`. Add `DEEPSEEK_API_KEY` if the team needs estimates. The browser uses the backend for model requests.
4. Build and start the app.

   ```powershell
   npm.cmd run build
   npm.cmd start
   ```

5. Open [http://localhost:8787](http://localhost:8787). Register one account and check that a saved record remains after signing out and signing back in.

Run the same `npm ci`, `npm run build` and `npm start` commands on macOS. Use `cp .env.example .env` for the configuration file.

## Share with teammates

Point a named [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/get-started/) from your public hostname to `http://127.0.0.1:8787`. Set `JOURNAL_ORIGIN` to that HTTPS origin and `JOURNAL_INVITE_CODE` to a shared registration code of at least 12 characters, then restart the server. Share the URL and invite code. Each teammate creates a separate username and password. The Windows computer, PostgreSQL, the Node process and the tunnel need to stay running. For unattended use, configure the Node process and tunnel to start when Windows starts, and keep the computer awake.

## Install on a phone

On iPhone, open the HTTPS link in Safari, select **Add to Home Screen** in the share menu and open FitTwin from the icon. In Chrome on Android, open the browser menu and select **Install app** or **Add to Home screen**.

To enable drink notifications, run `npm.cmd run push:keys` once and copy the generated key pair into `.env`. Set `VAPID_SUBJECT` to a contact URI such as `mailto:you@example.com`. Allow notifications in the installed app. Use **Just started, ask in 20 min** to save a pending drink and schedule a push. Confirm or postpone it from **Pending drinks**. The server keeps pending delivery times and push subscriptions in `data/reminders.json` so a process restart can resume scheduled delivery. Drink names and nutrition values stay in the on-device journal.

## Verify

Run `npm test` for record isolation, portion changes, labels, meal answers, accounts and reminder routing. Set `TEST_DATABASE_URL` to an empty test database to exercise registration and login against PostgreSQL.

The browser camera checks brightness, sharpness and frame movement before saving a picture. It uses on-screen angle guidance for the second view, while the iPhone build uses ARKit pose data. Verify camera permission, installation, offline reopening and lock-screen delivery on the final HTTPS domain with iPhone and Android devices.
