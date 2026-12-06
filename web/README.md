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
4. Once signed in, you can also scroll to the bottom of the home screen, open **Connection & usage**, and select **Install web app**.

Once you have signed in and opened the app online, you can still view and edit your local journal offline. AI photo estimates and open questions require an internet connection (and a VPN or proxy where `*.workers.dev` is blocked).

## Main features

### Log food or a drink

Tap **Food** or **Drinks** below the calendar. Choose **Take photo** to use the full-screen camera or pick a picture from your library. For a meal, choose **Single** or **Two angles**. Take the second shot from the side, keeping the same plate in view.

Review the photo, crop or rotate it if needed, then tap **Identify food** or **Identify drink** to send it to DeepSeek. If the app finds several items, check the ones you had. Tap **Save to journal** when the preview looks right.

Use **Scan label** for a package or cup sticker. For a printed nutrition table, you can read it on your device and confirm the units before applying the values. You can also use the food and drink lists to enter items by hand. **Food** includes an option to upload an order screenshot.

### Ask AI

Open **Ask AI** from the screen you're using. You can ask a question or describe a change in your own words.

- In a preview, say "I ate half the rice." Check the new amount, apply it to the preview, then save the meal. In a saved entry, confirming the change updates that entry.
- In **Drinks**, try "Save a large Luckin Americano as a shortcut." Check the drink and tap **Save shortcut**. Each tap on that shortcut in **Drinks** or **Water** logs one full drink for the selected day.
- In **Today's advice**, try "What if I lift tonight?" Then ask what to have for dinner or how to plan tomorrow's meals. You can describe food you forgot to log as part of the discussion. To add it to the journal, ask to log it and confirm the preview.

Ask AI uses the selected date, device time, recorded portions and nutrient totals, and up to four recent exchanges. For a single meal, the other entries form a separate subtotal. Meal planning and questions that weigh training, timing and intake use DeepSeek's thinking mode. Checking a portion or logging against a saved shortcut uses the amounts already in the journal.

Ask for a brand's label or current sports nutrition guidance to search the web. A new branded entry or shortcut can also use published label details. Only the public product name or research topic goes to DeepSeek Search. Open the links under the answer or preview to check its sources. For a product with several versions, confirm the flavor or product line before using the label values. Meal breakdown also lets you run built-in or imported JSON skills on selected meal details.

### Water and training supplements

Open **Water** to add a glass or bottle, undo the latest water entry, set a goal or estimate bottle volume from a photo. If you're still drinking, you can confirm the amount later. Pending drinks enter the daily totals when you confirm them. Servers with Web Push enabled can also send a reminder after 20 minutes.

Under **Drinks**, choose **Protein powder**, **Creatine** or **Energy gel**. You can log a serving count, enter a recipe from the package, or reuse a saved recipe.

### Daily nutrition and account

The home chart shows protein, carbs, fat and fiber. Open **Daily nutrition** for the full chart and tap the caffeine bar to see its sources. A dash means the value is unknown. An asterisk marks a subtotal that covers only some items.

To sign out, scroll to the bottom of the home screen and choose **Sign out** beside your account name (or open **Connection & usage**).
