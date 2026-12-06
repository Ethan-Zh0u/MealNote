# FitTwin Food Journal

FitTwin Food Journal (Meal Scan / Meal Note) is a mobile web app for logging daily meals, drinks, water, and sports supplements. You can snap a photo for an AI estimate, scan a nutrition label on your phone, or type entries by hand. The interface defaults to English and includes a language switch at the top for Chinese.

## Try it on your phone

The app is deployed on Cloudflare Workers and runs online around the clock:

- URL: https://fittwin-journal.fittwin-mealnote.workers.dev
- Invite code: `D31-l6tabO07PtVnq9cu`

If you are opening the app from mainland China, turn on a VPN or proxy before visiting the `*.workers.dev` link, and open it in Safari or Chrome (avoid WeChat's built-in browser). Without a VPN or proxy on a restricted network, the page can stall on a black or blank screen while waiting to connect.

Wait for the sign-in screen to finish loading, select Create account, enter the invite code, and pick your own username and password. Each person gets a separate account. Your meal records and photos stay on your own device; the server does not store them.

### Install as a phone app

After the page loads in your browser, add it to your home screen to run it full-screen like a standalone app:

iPhone (use Safari; avoid WeChat's built-in browser):

1. Open https://fittwin-journal.fittwin-mealnote.workers.dev in Safari (with a VPN or proxy enabled if needed) and wait until the page renders.
2. Tap Share in the bottom toolbar (the square icon with an upward arrow).
3. Scroll down, select Add to Home Screen, and tap Add in the top-right corner.
4. Open FitTwin from the new icon on your home screen.

Android (Chrome or Edge):

1. Open https://fittwin-journal.fittwin-mealnote.workers.dev in Chrome or Edge (with a VPN or proxy enabled if needed) and wait until the page renders.
2. Open the browser menu (the three-dot button in the top-right corner).
3. Select Install app or Add to Home screen and confirm.
4. Once signed in, you can also open the top-right menu button, go to Connection & usage, and select Install web app.

Once you have signed in and opened the app online, you can still view and edit your local journal offline. AI photo estimates and open questions require an internet connection (and a VPN or proxy where `*.workers.dev` is blocked).

## Main features

### Food and drink capture

Use Snap food or Snap drink at the bottom of the screen to take one photo, capture two angles (overhead and side), or scan a nutrition label. You can crop or rotate photos before sending them for estimation. If you prefer manual logging, open Manual to pick from the built-in food and drink presets, search by English or Chinese name, or type your own entry. A single meal can hold several foods and drinks.

### Portion review and Ask AI

After an estimate comes back, check what you ate and adjust the portion before saving. From any saved meal or estimate preview, open Ask AI to check recorded nutrients, ask follow-up questions about that meal, or type a portion update such as "I ate 150 g" to preview the new numbers before saving. You can also run built-in or custom JSON skills from the meal breakdown.

### Water, pending drinks, and supplements

Open the water card to add preset or custom water amounts, undo the latest water entry, view daily history, set a goal based on body weight, or estimate bottle volume from a photo.

When you start a drink and do not know yet how much you will finish, choose "Just started, ask in 20 min." It moves to Pending drinks so it does not skew your daily totals until you confirm the amount. Protein powder, creatine, and energy gel shortcuts at the top support serving units, package labels, and saved presets.

## Daily nutrition summary and tips

The home screen shows your recorded calories and a bar breakdown for protein, carbs, fat, sugar, fiber, sodium, and caffeine. If an entry has unknown nutrition fields, the summary marks it as partial instead of filling in guesses.

Open Details & tips to see the full nutrient list, caffeine sources, and daily suggestions based on what you logged so far. You can also send that day's recorded totals to AI for a practical next-meal idea.

## Planning with What If

Open What If from the top bar, from a saved meal, or from an estimate preview before saving. It places your current day's totals (column A) side by side with a hypothetical change (column B) and shows the difference across calories, protein, sugar, caffeine, and fluid.

You can test skipping an item, eating half or double a portion, entering a custom percentage, or adding a recent meal or pending drink. Nothing in What If modifies your saved journal, so you can try different options before deciding what to eat or drink next.
