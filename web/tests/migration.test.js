import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createMealAI } from '../server/deepseek.js';
import { reminders } from '../server/reminders.js';
import { drinks, foods } from '../shared/catalog.js';
import { drinkNutrition } from '../shared/drink.js';
import { comparePortion, intake, proposedChange, readLabel, summarize, waterRange } from '../shared/nutrition.js';
import { parseSkill } from '../shared/skills.js';

test('mixed meal keeps independent grams and mL, and count stays unknown before confirmation', () => {
  const food = { kind: 'food', served: 200, consumed: 150, nutrition: { kcal: 400, protein: 20 } };
  const drink = { kind: 'drink', served: 400, consumed: 200, nutrition: { kcal: 160, caffeine: 100 } };
  const log = summarize([{ items: [food, drink] }, { pending: true, items: [drink] }]);
  assert.equal(log.kcal.value, 380);
  assert.equal(log.fluid.value, 200);
  assert.equal(log.caffeine.value, 50);
  assert.deepEqual(log.protein, { value: 15, known: 1, total: 2 });
  assert.equal(comparePortion(drink, 400).fluid.delta, 200);
  assert.equal(drink.consumed, 200);
});

test('package label requires its matching mass or volume and converts kJ and mg', () => {
  const label = readLabel('每100克\n能量 1803 kJ\n蛋白质 10 g\n钠 129 mg');
  assert.equal(label.confirmed, true);
  assert.equal(label.basis, 'g');
  assert.equal(label.values.sodium, 129);
  assert.equal(intake({ kind: 'food', consumed: 136, nutrition: {}, label }).kcal.toFixed(1), '586.1');
  assert.equal(intake({ kind: 'drink', consumed: 136, nutrition: {}, label }).kcal, null);
  const byVolume = readLabel('每100毫升\n能量 70 千卡\n咖啡因 17 mg');
  assert.equal(byVolume.basis, 'mL');
  assert.equal(intake({ kind: 'drink', consumed: 200, nutrition: {}, label: byVolume }).caffeine, 34);
  assert.equal(readLabel('每份\n能量 900 千卡').confirmed, false);
});

test('Ask AI only proposes an explicit record update, with no conversion between g and mL', () => {
  const food = { kind: 'food', served: 100, consumed: 40, nutrition: { kcal: 200 } };
  const proposal = proposedChange('我吃了 150 克，剩了 50 克', food);
  assert.equal(proposal?.served, 200);
  assert.equal(proposal?.consumed, 150);
  assert.equal(intake(proposal).kcal, 300);
  assert.equal(food.consumed, 40);
  assert.equal(proposedChange('如果我吃了 50 克', food), null);
  assert.equal(proposedChange('我吃了 50 mL', food), null);
  assert.equal(proposedChange('我把剩下半碗也吃了', food).consumed, 100);
  assert.equal(proposedChange('我喝了半瓶', { kind: 'drink', served: 500 }).consumed, 250);
});

test('bundled food and drink catalogues and sports package bases are reusable', () => {
  const eggs = foods.find(food => food.name === 'Boiled egg');
  assert.equal(eggs.nameZh, '水煮蛋');
  assert.equal(eggs.gramsPerPortion, 50);
  assert.equal(intake({ ...eggs, consumed: 100 }).kcal, 143);
  const latte = drinks.find(drink => drink.name === 'Latte');
  assert.equal(latte.nameZh, '拿铁');
  const cup = drinkNutrition(latte, 350, 2, latte.sugarSetting, latte.milk);
  assert.equal(cup.kcal, 140);
  assert.equal(cup.caffeine, 150);
  assert.equal(drinkNutrition(latte, 350, 1, latte.sugarSetting, latte.milk).caffeine, 75);
  const supplement = { kind: 'supplement', unit: 'scoop', consumed: 1.5, served: 1, nutrition: { protein: 20 }, gramsPerUnit: 30 };
  assert.equal(intake(supplement).protein, 30);
  assert.deepEqual(waterRange(70), { low: 1350, high: 1550, goal: 1450 });
});

test('imports a native-style skill with summary and hint', () => {
  const draft = { id: 'portion-audit', version: 1, name: 'Portion audit', summary: 'Check basis', instruction: 'Explain leftovers',
    fields: [{ id: 'basis', label: 'Basis', hint: 'Weighed grams', required: true }] };
  assert.equal(parseSkill(draft).purpose, 'Check basis');
  assert.equal(parseSkill(draft).fields[0].placeholder, 'Weighed grams');
});

test('per-meal answer is classified, grounded and reviewed before display', async () => {
  const queue = [{ route: 'nutrition' }, { answer: 'About 20 g of protein.', ids: ['item-1'] }, { accept: true }];
  let calls = 0;
  const ai = createMealAI({ key: 'synthetic', fetcher: async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(queue.shift()) } }],
  })) });
  const result = await ai.ask({ question: 'Is the protein enough in this meal?', facts: [{ id: 'item-1', text: '20 g' }], history: [], spend: () => calls++ });
  assert.equal(calls, 3);
  assert.deepEqual(result.ids, ['item-1']);
  assert.equal(result.contextual, true);
});

test('unsent reminder survives a process restart without retaining meal records', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'journal-reminders-')), 'jobs.json');
  const queue = reminders(path, async () => assert.fail('first process should have stopped'), 100);
  queue.schedule('tester:sample', { endpoint: 'synthetic' }, { url: '/?drink=sample' });
  queue.close();
  const pending = JSON.parse(await readFile(path, 'utf8'));
  assert.deepEqual(Object.keys(pending[0][1]).sort(), ['due', 'expires', 'payload', 'subscription']);
  let restored;
  const delivered = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('no delivery')), 1200);
    restored = reminders(path, async (subscription, payload) => {
      clearTimeout(timeout); resolve(payload.url);
    });
  });
  assert.equal(delivered, '/?drink=sample');
  restored.close();
});

test('a malformed reminder queue does not prevent the server from starting', async t => {
  const path = join(await mkdtemp(join(tmpdir(), 'journal-reminders-bad-')), 'jobs.json');
  await writeFile(path, '{not-json');
  const queue = reminders(path, () => assert.fail('a malformed job must not be delivered'));
  t.after(() => queue.close());
  assert.doesNotThrow(() => queue.cancel('missing'));
});
