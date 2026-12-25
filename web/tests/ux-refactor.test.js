import test from 'node:test';
import assert from 'node:assert/strict';
import { act, button, click, conversation, day, host, Journal, mount, say, type, until, window } from './fixtures/ui.js';
import { getLocal, localDay, recordsFor, saveRecord, setLocal } from '../src/local.js';
import { journalContext, mealPreset, resolveOperations, waterItem } from '../shared/journal-context.js';
import { quickLog } from '../shared/quick-log.js';
import { mergeSetting, stampProfile } from '../shared/setting-sync.js';

const active = selector => [...host.querySelectorAll(selector)].find(el => !el.closest('[hidden]'));

test('editing an existing entry asks before discarding changes', async t => {
  const account = crypto.randomUUID();
  const record = {
    account, id: 'edit-back', day: localDay(), created: Date.now(), kind: 'food', name: '鸡蛋', note: '',
    items: [{ id: 'edit-item', kind: 'food', name: '鸡蛋', served: 50, consumed: 50, nutrition: { kcal: 72 } }],
  };
  await saveRecord(record);
  const originalConfirm = window.confirm;
  t.after(() => { window.confirm = originalConfirm; });
  let prompts = 0;
  window.confirm = () => { prompts++; return false; };
  await mount(t, Journal, { account, offline: true });
  await until(() => host.querySelector('.entry'));
  await act(async () => host.querySelector('.entry').click());
  await click('编辑');
  await click('日期、时间、名称、备注和照片 · ' + new Date(record.created).toTimeString().slice(0, 5));
  await type(active('textarea'), '还没保存');
  await click('返回');
  assert.equal(prompts, 1);
  assert.ok(active('[data-journal-page="editor"]'));
  assert.equal((await recordsFor(account))[0].note, '');
  window.confirm = () => true;
  await click('返回');
  await until(() => !active('[data-journal-page="editor"]'));
  assert.equal((await recordsFor(account))[0].note, '');
});

test('home quick +250 mL water button logs water in one tap and undoes cleanly', async t => {
  const account = crypto.randomUUID();
  await mount(t, Journal, { account, offline: true });
  assert.ok(!button('记食物') && !button('记饮品') && !button('对话记录') && !button('建常用标签'));
  await click('+250 mL 水');
  await until(() => button('撤销 白水'));
  const rows = await recordsFor(account);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].items[0].consumed, 250);
  assert.match(host.querySelector('.day-values').textContent, /250/);
  await click('撤销 白水');
  await until(() => !button('撤销 白水'));
  assert.equal((await recordsFor(account)).length, 0);
});

test('browser back closes the home More sheet before leaving the journal', async t => {
  const account = crypto.randomUUID();
  await mount(t, Journal, { account, offline: true });
  await click('更多');
  assert.ok(active('dialog'));
  window.history.back();
  await until(() => !active('dialog'));
  assert.ok(active('.journal'));
});

test('a fresh journal session removes stale panel markers left by a reload', async t => {
  window.history.replaceState({ keep: 'this', journalBase: 'old', journalScreen: 'old', journalDepth: 3, journalMore: true }, '', '/');
  t.after(() => window.history.replaceState(null, '', '/'));
  await mount(t, Journal, { account: crypto.randomUUID(), offline: true });
  assert.deepEqual(window.history.state, { keep: 'this' });
});

test('nested panels keep one mobile stack and browser back unwinds one panel at a time', async t => {
  const account = crypto.randomUUID();
  await mount(t, Journal, { account, offline: true });
  await click('设置');
  assert.equal(window.history.state.journalDepth, 1);
  await click('技能库');
  assert.equal(window.history.state.journalDepth, 2);

  window.history.back();
  await until(() => !!active('[data-journal-page="settings"]'));
  assert.equal(window.history.state.journalDepth, 1);
  assert.equal(active('[data-journal-page="skills"]'), undefined);

  window.history.back();
  await until(() => !active('[data-journal-page]') && window.history.state.journalDepth === 0);
  assert.equal(window.history.state.journalDepth, 0);
  assert.ok(button('设置'));
});

test('More sheet handoff removes the modal before the destination panel opens', async t => {
  const account = crypto.randomUUID();
  await mount(t, Journal, { account, offline: true });
  await click('更多');
  await click('我的常用');
  await until(() => !!active('[data-journal-page="usuals"]'));
  assert.equal(active('dialog'), undefined);
  assert.equal(window.history.state.journalDepth, 1);
});

test('a failed Ask AI request keeps a visible retry action', async t => {
  let attempts = 0;
  await conversation(t, () => {
    attempts++;
    throw new Error('network');
  });
  await say('做个什么早餐比较方便？');
  assert.equal(attempts, 1);
  assert.ok(button('重试上一句'));
  await click('重试上一句');
  await until(() => attempts === 2);
  assert.ok(button('重试上一句'));
});

test('session recovery waits for an unfinished home question', async t => {
  const account = crypto.randomUUID();
  await mount(t, Journal, { account, offline: true, sessionExpired: true, onReauth: () => assert.fail('must finish the home question first') });
  const field = active('.quick-ask textarea');
  await type(field, '还没完成的记录');
  await until(() => button('请先完成当前操作'));
  assert.equal(button('请先完成当前操作').disabled, true);
});

test('unified My usuals creates, logs, edits and removes food meal usuals without polluting timeline', async t => {
  const account = crypto.randomUUID();
  await mount(t, Journal, { account, offline: true });
  await click('更多');
  await click('我的常用');
  await click('新建常用餐食');
  await click('水煮蛋');
  await click('再加一项');
  await click('白米饭');
  await type(active('input[placeholder*="水煮蛋"]'), '减脂早餐');
  await click('存为常用餐食');
  await until(() => button('记一笔'));
  assert.equal((await recordsFor(account)).length, 0);
  const stored = await getLocal(account, 'settings');
  assert.equal(stored.meals.length, 1);
  assert.equal(stored.meals[0].name, '减脂早餐');
  assert.equal(stored.meals[0].items.length, 2);
  await click('记一笔');
  await until(() => button('撤销 减脂早餐'));
  const logged = await recordsFor(account);
  assert.equal(logged.length, 1);
  assert.equal(logged[0].items.length, 2);
  await click('撤销 减脂早餐');
  await until(() => !button('撤销 减脂早餐'));
  assert.equal((await recordsFor(account)).length, 0);
  await click('编辑 减脂早餐');
  const prevConfirm = window.confirm;
  t.after(() => { window.confirm = prevConfirm; });
  window.confirm = () => true;
  await click('移除常用餐食');
  await until(() => button('新建常用餐食'));
  assert.equal((await getLocal(account, 'settings')).meals.length, 0);
});

test('EntryDetails saves a logged meal as usual in one tap and offers direct delete', async t => {
  const account = crypto.randomUUID();
  const meal = {
    account, id: 'm1', day: localDay(), created: Date.now(), kind: 'food', name: '鸡胸肉沙拉',
    items: [{ id: 'c1', kind: 'food', name: '鸡胸肉沙拉', served: 300, consumed: 300, nutrition: { kcal: 380, protein: 42 } }],
  };
  await saveRecord(meal);
  await mount(t, Journal, { account, offline: true });
  await until(() => host.querySelector('.entry'));
  await act(async () => host.querySelector('.entry').click());
  assert.ok(button('存为常用'));
  assert.ok(button('删除记录'));
  await click('存为常用');
  await until(() => host.textContent.includes('已存入「我的常用」'));
  const settings = await getLocal(account, 'settings');
  assert.equal(settings.meals.length, 1);
  assert.equal(settings.meals[0].name, '鸡胸肉沙拉');
  const prevConfirm = window.confirm;
  t.after(() => { window.confirm = prevConfirm; });
  window.confirm = () => true;
  await click('删除记录');
  await until(() => !active('.entry-details'));
  assert.equal((await recordsFor(account)).length, 0);
});

test('Ask AI supports food and mixed-meal presets and local quickLog matches saved meal usuals', async t => {
  const saved = [];
  await conversation(t, () => ({
    action: { type: 'preset', kind: 'food', description: '鸡胸肉沙拉' },
    estimate: { items: [{ kind: 'food', name: '鸡胸肉沙拉', served: 280, nutrition: { kcal: 340, protein: 38 } }] },
  }), {
    onSaveMealPreset: async (items, name) => saved.push({ items, name }),
  });
  await say('把鸡胸肉沙拉存为常用');
  assert.ok(button('存为常用'));
  await click('存为常用');
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, '鸡胸肉沙拉');

  // Verify quickLog matches saved meal usuals locally with fractional scaling.
  const preset = mealPreset(saved[0].items, '鸡胸肉沙拉', 'zh');
  const full = quickLog('记一份鸡胸肉沙拉', { settings: { meals: [preset] }, day, todayDay: day, lang: 'zh' });
  assert.equal(full?.type, 'log');
  assert.equal(full.items[0].consumed, 280);
  const half = quickLog('记半份鸡胸肉沙拉', { settings: { meals: [preset] }, day, todayDay: day, lang: 'zh' });
  assert.equal(half?.type, 'log');
  assert.equal(half.items[0].consumed, 140);

  // Verify resolveOperations accepts food presets without rejecting non-drink items.
  const { byId } = journalContext({ records: [], day, settings: { meals: [preset] } });
  const resolved = await resolveOperations({ action: { type: 'log', kind: 'both', id: 'meal-1', portion: { kind: 'fraction', value: 0.5 } } }, byId, null, { meals: [preset] }, 'zh');
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].items[0].consumed, 140);
});

test('Ask AI shows live day summary, supports New chat, non-blocking delete dismissal and Discard all', async t => {
  const meal = {
    id: 'm2', day, created: Date.now(), kind: 'food', name: '米饭',
    items: [{ id: 'r1', kind: 'food', name: '米饭', served: 150, consumed: 150, nutrition: { kcal: 180, protein: 4 } }],
  };
  let deletes = 0;
  await conversation(t, ({ question }) => {
    if (question.includes('删')) return { deleteEntry: { id: 'item-1' } };
    return { answer: '今天热量还可以。', ids: [] };
  }, {
    rows: [meal], allRecords: [meal],
    onNutrition: () => {},
    onDeleteEntry: async () => { deletes++; },
  });
  assert.match(host.querySelector('.chat-status-bar').textContent, /180 千卡/);
  await say('删掉这笔米饭');
  assert.ok(button('确认删除整笔记录'));
  // Asking an unrelated question safely dismisses the delete card without deleting anything.
  await say('今天热量怎么样？');
  assert.equal(deletes, 0);
  assert.ok(!button('确认删除整笔记录'));
  assert.match(host.textContent, /今天热量还可以/);
  assert.ok(button('新对话'));
  await click('新对话');
  await until(() => host.querySelector('.ask-welcome'));
  assert.equal(host.querySelectorAll('.chat-turn').length, 0);

  // Multi-step queue exposes a clear pending banner with Discard all.
  await say('昨天早饭一个鸡蛋，今天晚餐200毫升牛奶');
  await until(() => host.querySelector('.chat-pending-banner'));
  assert.match(host.querySelector('.chat-pending-banner').textContent, /还有 1 项待确认/);
  await click('全部放弃');
  assert.equal(host.querySelector('.proposal'), null);
  assert.equal(host.querySelector('.chat-pending-banner'), null);
});

test('editing a meal or water entry supports changing its date across days', async t => {
  const account = crypto.randomUUID();
  const today = localDay();
  const prev = new Date();
  prev.setDate(prev.getDate() - 1);
  const yesterday = localDay(prev);

  const midnight = new Date(today + 'T00:00:00').getTime();
  await saveRecord({
    account, id: 'move-meal', day: today, created: midnight,
    kind: 'food', name: '鸡蛋',
    items: [{ id: 'e1', kind: 'food', name: '鸡蛋', served: 50, consumed: 50, nutrition: { kcal: 72 } }],
  });
  await saveRecord({
    account, id: 'move-water', day: today, created: midnight,
    kind: 'water', name: '白水', items: [waterItem(300, 'zh')],
  });

  await mount(t, Journal, { account, offline: true });
  await until(() => host.querySelectorAll('.entry').length === 2);

  // Move food entry to yesterday
  await act(async () => [...host.querySelectorAll('.entry')].find(e => e.textContent.includes('鸡蛋')).click());
  await click('编辑');
  await click('日期、时间、名称、备注和照片 · 00:00');
  await type(active('[data-journal-page="editor"] input[type="date"]'), yesterday);
  await click('保存修改');
  await until(() => !active('[data-journal-page="editor"]'));
  await click('返回');
  const afterMeal = await recordsFor(account);
  assert.equal(afterMeal.find(r => r.id === 'move-meal').day, yesterday);
  assert.equal(host.querySelector('input[type="date"]').value, yesterday);

  // Switch back to today and move water entry to yesterday
  await click('回到今天');
  await act(async () => [...host.querySelectorAll('.entry')].find(e => e.textContent.includes('白水')).click());
  await type(active('input[type="date"]'), yesterday);
  await click('保存');
  await until(() => !active('.water-page'));
  const afterWater = await recordsFor(account);
  assert.equal(afterWater.find(r => r.id === 'move-water').day, yesterday);
});

test('Settings saves body weight and calorie/protein/water goals, syncs cleanly and updates nutrition view & AI facts', async t => {
  const account = crypto.randomUUID();
  await mount(t, Journal, { account, offline: true });
  await click('设置');
  const labelInput = start => [...host.querySelectorAll('.goal-fields label')]
    .find(l => l.textContent.startsWith(start))?.querySelector('input');
  await type(labelInput('体重'), '70');
  await type(labelInput('每日热量目标'), '2100');
  await type(labelInput('每日蛋白质目标'), '140');
  await type(labelInput('每日饮水目标'), '2200');
  await click('保存目标');
  await until(() => host.textContent.includes('目标已保存'));
  const saved = await getLocal(account, 'settings');
  assert.equal(saved.weight, 70);
  assert.equal(saved.kcalGoal, 2100);
  assert.equal(saved.proteinGoal, 140);
  assert.equal(saved.waterGoal, 2200);

  // Verify goals surface in Home summary and Ask AI context facts.
  await click('返回');
  assert.match(host.querySelector('.day-values').textContent, /2,100/);
  assert.match(host.querySelector('.day-values').textContent, /140/);
  const { facts } = journalContext({ records: [], day: localDay(), settings: saved });
  assert.ok(facts.some(f => f.id === 'kcal-goal' && f.text.includes('2100 kcal')));
  assert.ok(facts.some(f => f.id === 'protein-goal' && f.text.includes('140 g')));

  // Verify setting-sync merges new goals and meal presets independently across devices.
  const local = stampProfile({}, { kcalGoal: 2100, meals: [{ id: 'm1', name: '早餐', items: [] }] }, 200);
  const remote = stampProfile({}, { proteinGoal: 140, meals: [{ id: 'm2', name: '晚餐', items: [] }] }, 300);
  const merged = mergeSetting('settings', { value: local, updatedAt: 200 }, { value: remote, updatedAt: 300 }).value;
  assert.equal(merged.kcalGoal, 2100);
  assert.equal(merged.proteinGoal, 140);
  assert.deepEqual(merged.meals.map(m => m.id).sort(), ['m1', 'm2']);
});
