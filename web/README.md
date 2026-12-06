# FitTwin Food Journal

FitTwin Food Journal (Meal Scan / Meal Note) is a mobile web app for logging daily meals, drinks, water, and sports supplements. You can snap a photo for an AI estimate, scan a nutrition label on your phone, or type entries by hand. The interface defaults to English and includes a language switch at the top for Chinese.

## Try it on your phone

A live instance is running on Ethan's Mac through Tailscale Funnel:

- URL: https://ethan-zhous-macbook-pro.tail681937.ts.net
- Invite code: `D31-l6tabO07PtVnq9cu`

Open the link in your phone browser, select Create account, enter the invite code, and pick your own username and password. Each person gets a separate account. Your meal records and photos stay on your own device; the server does not store them.

To use it like a regular app, add it to your home screen:

- iPhone (Safari): tap Share, then select Add to Home Screen.
- Android (Chrome): open the browser menu, then select Install app or Add to Home screen.

Because the service runs on Ethan's personal Mac, it is available while that Mac is awake and online. If the link does not open, ping Ethan in the WeChat group since the Mac might be asleep or shut down. Once you have signed in and opened the app online, you can still view and edit your local journal offline. AI photo estimates and open questions require a connection.

## Main features

### Food and drink capture

Use Snap food or Snap drink at the bottom of the screen to take one photo, capture two angles (overhead and side), or scan a nutrition label. You can crop or rotate photos before sending them for estimation. If you prefer manual logging, open Manual to pick from the built-in food and drink presets, search by English or Chinese name, or type your own entry. A single meal can hold several foods and drinks.

### Portion review and Ask AI

After an estimate comes back, check what you ate and adjust the portion before saving. From any saved meal or estimate preview, open Ask AI to check recorded nutrients, ask follow-up questions about that meal, or type a portion update such as "I ate 150 g" to preview the new numbers before saving. You can also run built-in or custom JSON skills from the meal breakdown.

### Water, pending drinks, and supplements

The bottom bar gives quick buttons to add water and undo the last entry. Open the water card to view daily history, set a goal based on body weight, or estimate bottle volume from a photo.

When you start a drink and do not know yet how much you will finish, choose "Just started, ask in 20 min." It moves to Pending drinks so it does not skew your daily totals until you confirm the amount. Protein powder, creatine, and energy gel shortcuts at the top support serving units, package labels, and saved presets.

## Daily nutrition summary and tips

The home screen shows your recorded calories and a bar breakdown for protein, carbs, fat, sugar, fiber, sodium, and caffeine. If an entry has unknown nutrition fields, the summary marks it as partial instead of filling in guesses.

Open Details & tips to see the full nutrient list, caffeine sources, and daily suggestions based on what you logged so far. You can also send that day's recorded totals to AI for a practical next-meal idea.

## Planning with What If

Open What If from the top bar, from a saved meal, or from an estimate preview before saving. It places your current day's totals (column A) side by side with a hypothetical change (column B) and shows the difference across calories, protein, sugar, caffeine, and fluid.

You can test skipping an item, eating half or double a portion, entering a custom percentage, or adding a recent meal or pending drink. Nothing in What If modifies your saved journal, so you can try different options before deciding what to eat or drink next.

## Running your own copy

If you want to run the app locally or deploy it on Windows, see `.env.example` for configuration keys and `deploy/windows/README.md` for the Windows setup and auto-update scripts.
