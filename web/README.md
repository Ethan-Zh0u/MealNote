# FitTwin Food Journal (`web/`)

This directory contains the React PWA frontend, shared nutrition logic, local Node/SQLite server, Cloudflare Worker entrypoint, and test suite.

For the full overview, live demo link, phone installation guide, walkthrough, and roadmap, see [../README.md](../README.md).

## Quick commands (Node.js >= 24.10.0)

```sh
npm ci
cp -n .env.example .env  # optional DEEPSEEK_API_KEY for model requests
npm run build
npm test
npm start              # http://localhost:8787
```

Configure your Worker name, D1 binding and [deployment secrets](../README.md#deployment-and-public-sync) before deploying.

```sh
npx wrangler d1 migrations apply fittwin-journal-db --remote
npx wrangler deploy
```

Worker database changes use numbered files in [worker/migrations](worker/migrations).
Apply them before a deployment. The Node server keeps its SQLite and PostgreSQL
tables idempotent at startup because those databases are local or independently
configured from D1.

## Extending Ask AI

### Trace a request

1. [QuickEntry](src/QuickEntry.jsx) opens [Conversation](src/Conversation.jsx)
   with the selected journal day. The local handlers can
   [log a measured meal](shared/quick-log.js),
   [correct a portion](shared/portion-correction.js) or answer a question
   about [one meal](src/mealAnswer.js) or [one day](src/dayAnswer.js).
   Relative dates use the device calendar. An open intake can move to a
   different day before confirmation.
2. For an open question, the app sends the relevant journal facts to
   `/api/ask`. A skill uses the selected entry and its note. If a request to
   log a meal fails, the user can pick the items manually and return to the
   same conversation. The original request stays out of the meal note.
3. [ChatThread](src/ChatThread.jsx) keeps the question and ink mark in place
   as the answer arrives. [MealProposal](src/MealProposal.jsx) and
   [EntryDetails](src/EntryDetails.jsx) share a [row](src/MealRow.jsx).
   Tapping a row opens its portion editor. Edits to multiple rows in the
   same meal take one confirmation.
4. [Review recovery](src/reviewRecovery.js) uses tab storage on reload for
   pending new meals from the home chat. It skips entries that are already
   saved and asks you to confirm each remaining meal. The checkpoint excludes
   unsent text, photos, edits to existing entries and deletions.
   [Editor drafts](src/RecordEditor.jsx) are separate and use IndexedDB.

### Add a supplement type

Start in [shared/supplements.js](shared/supplements.js). Add a stable key under
`supplementTypes`, English and Chinese names and units, a non-global matching
expression, and the nutrient keys required for a usable shortcut. Add aliases
for generic names. Supply `reference` per 100 g and `referenceGrams` only if a
category estimate makes sense for that product.

The supplement menu, recipe editor, model's list of kinds and recipe tests
read this registry. A new serving unit also needs examples in
[server/supplement-actions.js](server/supplement-actions.js) and the portion
parser in [shared/nutrition.js](shared/nutrition.js). For a new nutrient,
check the label parser, display units, translations and model output schema.

### Add a journal action

1. Describe the intent and response fields in the routing prompt in
   [server/deepseek.js](server/deepseek.js). Include a similar question that
   should only get an answer.
2. Register a handler in [server/journal-actions.js](server/journal-actions.js).
   Both single and multi-action requests use this table. Validate quantities
   and target IDs. Return a proposal, a clarification, or `null` for an invalid
   operation. The handler must leave the journal unchanged.
3. Reuse a preview type in [shared/journal-context.js](shared/journal-context.js)
   when the result has the same effect. For a new effect, add its resolver,
   preview and confirmation in [src/Conversation.jsx](src/Conversation.jsx).
   Keep task and retry logic in [shared/conversation.js](shared/conversation.js).
   A retry can reuse completed steps while the same preview is open.
4. Test a successful confirmation, cancellation, missing data and failed save.
   Check the original record ID and the homepage after editing a saved entry.

### Recipe and intake rules

- `supplement_preset` saves a recipe or draft. `supplement` previews actual
  intake. For example, a label with 380 kcal per 100 g and a 50 g scoop gives
  190 kcal per scoop. Saving it adds nothing to the day. Logging 1.5 scoops adds
  285 kcal. Log the mixing liquid as a separate item in the same entry.
- `values` is per unit. `label.values` is per 100 g for dry supplements.
  Use `supplementItem` to create a snapshot, `intake` to calculate nutrients
  and `recipeFromItem` to save the recipe. Keep full precision until display.
  Unknown values stay null or absent. A confirmed zero remains zero.
- [server/products.js](server/products.js) handles public queries and label
  evidence. Keep package values, cited results and estimates distinguishable.
  A product name alone cannot establish how much the user consumed.
  Selecting a flavor updates the open review and preserves its date and
  portion. `estimatedWeight` marks a reference scoop size separately from
  the nutrients printed on the package.
- `putRecipe` updates one ID. [src/sync.js](src/sync.js) merges versions by
  ID and timestamp, including deletions. `recipesFor` also reads older
  `settings.sports` entries. Historical meals keep their own snapshots.

### Save and sync

[commitEntry](src/sync.js) writes the meal, optional shortcut and draft
removal in one IndexedDB transaction. Check the expected version before
editing or deleting a meal. Cloud uploads run separately and can be retried.
[Setting merges](shared/setting-sync.js) preserve independent changes
to profile fields, drink shortcuts, skills and chat turns. The
[server write](server/setting-store.js) retries a conditional update if
another device changes the stored version during the merge.

### Run focused tests

Use Node.js 24.10 or newer from this directory.

```sh
node --test tests/spoken-turns.test.js tests/ask-shortcuts.test.js tests/turn-planning.test.js
node --test tests/recipes.test.js tests/conversation-ui.test.js tests/quick-entry.test.js
node --test tests/review-flow.test.js tests/record-input.test.js tests/pending-drink.test.js
node --test tests/setting-sync.test.js tests/sync.test.js
```

These tests use simulated model and search responses, IndexedDB test storage,
and React components in jsdom. Test the actual search service, camera, and
mobile layout separately. Run the full suite with `npm test`. Set
`TEST_DATABASE_URL` to a disposable PostgreSQL database to include its account test.
