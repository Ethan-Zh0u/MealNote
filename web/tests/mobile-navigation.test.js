import test from 'node:test';
import assert from 'node:assert/strict';
import { act, button, click, host, Journal, mount, type, until, window } from './fixtures/ui.js';
import { getLocal, localDay, recordsFor, saveRecord, setLocal } from '../src/local.js';
import { waterItem } from '../shared/journal-context.js';

const active = selector => [...host.querySelectorAll(selector)].find(el => !el.closest('[hidden],[inert]'));
const panel = () => active('[data-journal-page]')?.dataset.journalPage;
const openJournal = async (t, account = crypto.randomUUID()) => mount(t, Journal, { account, offline: true });
const back = async check => {
  window.history.back();
  await until(check);
};

test('More, its destination and repeated dismissals reuse a single browser entry', async t => {
  await openJournal(t);
  const opener = button('更多');
  opener.focus();
  await click('更多');
  const size = window.history.length;
  await click('我的常用');
  assert.equal(window.history.length, size);
  assert.equal(window.history.state.journalDepth, 1);
  await back(() => !panel() && window.history.state?.journalDepth === 0);
  assert.equal(document.activeElement === opener, true);
  const forward = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }));
  window.history.forward();
  await forward;
  await until(() => window.history.state?.journalDepth === 0);
  assert.equal(panel(), undefined);
  assert.equal(active('dialog[open]'), undefined);
  for (let i = 0; i < 3; i++) {
    await click('更多');
    await click('关闭');
    await until(() => window.history.state?.journalDepth === 0);
    assert.equal(window.history.length, size);
  }
  await click('更多');
  const closed = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }));
  await click('关闭');
  await click('设置');
  await closed;
  assert.equal(window.history.state.journalDepth, 1);
  assert.equal(panel(), 'settings');
  assert.equal(window.history.length, size);
  await back(() => !panel() && window.history.state?.journalDepth === 0);
});

test('two taps from the same screen cannot push or pop two pages', async t => {
  await openJournal(t);
  const settings = button('设置');
  await act(async () => { settings.click(); settings.click(); });
  assert.equal(host.querySelectorAll('[data-journal-page=settings]').length, 1);
  await click('技能库');
  const exit = button('返回');
  await act(async () => { exit.click(); exit.click(); });
  assert.equal(panel(), 'settings');
  await back(() => !panel());
});

test('browser back first respects the inner controls and the original water edit guard', async t => {
  const account = crypto.randomUUID();
  await saveRecord({ account, id: 'glass', day: localDay(), created: Date.now(), name: '白水', kind: 'water', items: [waterItem(250, 'zh')] });
  await openJournal(t, account);
  await click('更多');
  await click('记饮水');
  await click('自定水量');
  await back(() => button('自定水量')?.getAttribute('aria-expanded') === 'false');
  assert.equal(panel(), 'water');
  await act(async () => active('.fluid-list button').click());
  await click('500 mL');
  const confirm = window.confirm;
  t.after(() => { window.confirm = confirm; });
  let calls = 0;
  window.confirm = () => ++calls > 1;
  await back(() => calls === 1);
  assert.equal(panel(), 'water-edit');
  assert.equal(window.history.state.journalDepth, 2);
  await back(() => panel() === 'water');
  assert.equal(calls, 2);
  assert.equal((await recordsFor(account))[0].items[0].consumed, 250);
  await back(() => !panel());
});

const tap = async selector => {
  const target = active(selector);
  assert.ok(target, selector);
  await act(async () => { target.focus(); target.click(); });
};

test('pending drink and water Ask AI keep the correct original entry and unsaved amount', async t => {
  const account = crypto.randomUUID();
  const base = { account, day: localDay(), created: Date.now() };
  await saveRecord({ ...base, id: 'water', kind: 'water', name: '白水', items: [waterItem(250, 'zh')] });
  await saveRecord({ ...base, id: 'tea', kind: 'drink', name: '奶茶', pending: true,
    items: [{ id: 'cup', name: '奶茶', kind: 'drink', served: 400, consumed: null, nutrition: { kcal: 180 } }] });
  await openJournal(t, account);
  for (const [selector, change, name, id, label, volume] of [
    ['.pending-row', '半杯', '奶茶', 'tea', '保存饮用量', 200],
    ['.entry[data-kind=water]', '500 mL', '白水', 'water', '保存', 500],
  ]) {
    await tap(selector);
    await click(change);
    await tap('.ask-action');
    assert.equal(active('.detail-ask-head h2').textContent, name);
    await type(active('.chat-composer textarea'), '还没发出的' + name);
    await click('关闭');
    assert.equal(button(change).getAttribute('aria-pressed'), 'true');
    const before = (await recordsFor(account)).find(r => r.id === id);
    assert.equal(before.items[0].consumed, id === 'tea' ? null : 250);
    await click(label);
    await until(() => !panel() && window.history.state?.journalDepth === 0);
    const rows = await recordsFor(account);
    assert.equal(rows.length, 2);
    assert.equal(rows.find(row => row.id === id).items[0].consumed, volume);
    assert.ok([...host.querySelectorAll('.entry')].some(row => row.textContent.includes(name) && row.textContent.includes(volume)));
  }
  assert.match(active('.nc-water-copy').textContent, /700/);
  assert.equal(active('.pending-row'), undefined);
});

test('an unsent home question does not hide More or replace drafts for water, drinks, food or supplements', async t => {
  const account = crypto.randomUUID();
  await openJournal(t, account);
  const home = active('.quick-ask textarea');
  await act(async () => home.focus());
  await type(home, '首页问题');
  await act(async () => home.blur());
  assert.ok(!active('.quick-ask').hasAttribute('data-editing'));
  for (const category of ['记饮水', '记饮品', '手动记一笔', '记补剂']) {
    await click('更多');
    await click(category);
    await tap('.ask-action');
    assert.equal(active('.chat-composer textarea').value, '');
    await type(active('.chat-composer textarea'), category + '草稿');
    await click('关闭');
    await tap('.ask-action');
    assert.equal(active('.chat-composer textarea').value, category + '草稿');
    await click('关闭');
    await click('返回');
    assert.equal(home.value, '首页问题');
  }
  assert.deepEqual(await recordsFor(account), []);
});

test('drink camera and cup label keep their context, and a saved cup updates nutrition and caffeine', async t => {
  const account = crypto.randomUUID();
  await openJournal(t, account);
  await click('更多');
  await click('记饮品');
  for (const [source, hint] of [['拍饮品', /拍全饮品/], ['拍杯贴或标签', /对准杯贴/]]) {
    await click(source);
    assert.match(active('.capture').textContent, hint);
    await back(() => !!active('.entry-methods'));
    assert.equal(window.history.state.journalDepth, 1);
  }
  assert.deepEqual(await recordsFor(account), []);
  await click('美式咖啡');
  await click('保存');
  await until(() => !panel() && window.history.state?.journalDepth === 0);
  const [coffee] = await recordsFor(account);
  assert.equal(coffee.kind, 'drink');
  assert.equal(coffee.items[0].consumed, 350);
  assert.match(active('.nc-figure').textContent, /10/);
  await click('营养详情');
  await tap('[data-nutrient=caffeine]');
  assert.match(active('.caffeine-hero').textContent, /150mg/);
  await tap('.caffeine-entry');
  assert.match(active('.entry-details').textContent, /美式咖啡/);
  await back(() => panel() === 'caffeine');
  await back(() => panel() === 'nutrition');
  await back(() => !panel());
});

test('a drink shortcut on the water page logs once and can undo just that glass', async t => {
  const account = crypto.randomUUID();
  await setLocal(account, 'settings', { tags: [{ id: 'cup', kind: 'drink', name: '乌龙茶', served: 330, consumed: 330, nutrition: { kcal: 0 } }] });
  await openJournal(t, account);
  await click('更多');
  await click('记饮水');
  await tap('.shortcut-card');
  await until(() => button('撤销 乌龙茶'));
  assert.deepEqual((await recordsFor(account)).map(row => row.items[0].consumed), [330]);
  await click('撤销 乌龙茶');
  await until(() => !button('撤销 乌龙茶'));
  assert.deepEqual(await recordsFor(account), []);
});

test('missing nutrition stays distinct from zero and a blank previous day keeps its date', async t => {
  const account = crypto.randomUUID();
  await saveRecord({ account, id: 'no-kcal', name: '果汁', day: localDay(), created: Date.now(), kind: 'drink',
    items: [{ id: 'juice', name: '果汁', kind: 'drink', served: 200, consumed: 200, nutrition: { sugar: 0 } }] });
  await openJournal(t, account);
  assert.equal(active('.nc-figure .rolling').textContent, '—');
  assert.equal(active('.nc-macro[data-nutrient=protein] .rolling').textContent, '—');
  assert.equal(active('.nc-water-copy .rolling').textContent, '200');
  const yesterday = host.querySelectorAll('.week button')[5];
  await act(async () => yesterday.click());
  assert.equal(active('.day-view').dataset.dir, 'prev');
  assert.equal(active('.nc-figure .rolling').textContent, '0');
  await click('营养详情');
  assert.equal(active('.screen-bar time').dateTime, yesterday.dataset.date);
  await tap('[data-page-back]');
  assert.equal(active('.day-view').dataset.dir, 'idle');
  await click('回到今天');
  assert.equal(active('.day-view').dataset.dir, 'next');
  assert.equal(active('.nc-water-copy .rolling').textContent, '200');
});

// Hold the Web Animations clock partway through navigation. Only the timing
// API is simulated. The Journal, its pages, history and focus handlers are live.
function motionClock(t, width, height, reduced = false) {
  const { matchMedia, scrollTo, scrollY, innerWidth, innerHeight } = window;
  const prototype = window.Element.prototype;
  const original = prototype.animate;
  t.after(() => {
    Object.assign(window, { matchMedia, scrollTo, scrollY, innerWidth, innerHeight });
    if (original) prototype.animate = original;
    else delete prototype.animate;
  });
  Object.assign(window, {
    innerWidth: width, innerHeight: height, matchMedia: () => ({ matches: reduced }),
    scrollTo: (_, y) => { window.scrollY = y; },
  });
  const runs = [];
  prototype.animate = function (frames, timing) {
    const { promise, resolve } = Promise.withResolvers();
    const run = {
      target: this, frames, timing, finished: promise,
      effect: { getComputedTiming: () => ({ progress: 0.4 }) },
      finish() { if (!this.done) { this.done = true; resolve(); this.onfinish?.(); } },
      cancel() { if (!this.done) { this.done = true; resolve(); this.oncancel?.(); } },
    };
    runs.push(run);
    return run;
  };
  return runs;
}

test('reversing a push keeps the current position, scroll, focus and local SVG references', async t => {
  const runs = motionClock(t, 390, 844);
  await openJournal(t);
  window.scrollTo(0, 340);
  const origin = active('.nc-water-open');
  await tap('.nc-water-open');
  const under = host.querySelector('.motion-layer[data-depth=below][inert]');
  assert.equal(under.querySelector('.motion-viewport').scrollTop, 340);
  assert.equal(under.querySelector('.nc-ring-value').getAttribute('stroke'), 'url(#motion-nc-energy-ink)');
  assert.ok(under.querySelector('#motion-nc-energy-ink'));
  const incoming = runs.find(run => run.target.matches('[data-plane=above]'));
  assert.equal(incoming.frames[0].transform, 'translate3d(100%, 0, 0)');
  assert.equal(window.scrollY, 0);
  await tap('[data-page-back]');
  const over = host.querySelector('.motion-layer[data-depth=above]');
  assert.equal(host.querySelectorAll('.motion-layer').length, 1);
  assert.equal(under.isConnected, false);
  assert.equal(over.querySelector('[data-journal-page]'), null);
  const refs = over.querySelectorAll('[clip-path]');
  assert.ok(refs.length);
  for (const g of refs) assert.ok(over.contains(document.getElementById(g.getAttribute('clip-path').slice(5, -1))));
  const outgoing = runs.find(run => run.target === over);
  assert.equal(outgoing.frames[0].transform, 'translate3d(60%, 0, 0)');
  assert.ok(outgoing.timing.duration < incoming.timing.duration);
  assert.equal(window.scrollY, 340);
  assert.ok(document.activeElement === origin);
  await act(async () => outgoing.finish());
  assert.equal(host.querySelector('.motion-layer, [data-plane]'), null);
});

test('closing then reopening More cancels its old exit and the selected page covers its menu', async t => {
  const runs = motionClock(t, 320, 568);
  await openJournal(t);
  await tap('.dock-more');
  await tap('[data-panel-back]');
  const stale = runs.find(run => run.target.matches('.motion-layer[data-depth=sheet] .review-sheet'));
  assert.ok(stale);
  const dimmer = runs.find(run => run.target.matches('.motion-layer[data-depth=sheet] .motion-backdrop'));
  assert.deepEqual(dimmer?.frames, [{ opacity: 1 }, { opacity: 0 }]);
  assert.equal(dimmer.timing.duration, stale.timing.duration);
  await tap('.dock-more');
  await act(async () => stale.finish());
  assert.ok(active('dialog[open]'));
  active('dialog[open]').style.transform = 'translate3d(0, 45px, 0)';
  await tap('[data-action=usuals]');
  assert.equal(panel(), 'usuals');
  assert.ok(host.querySelector('.motion-layer[inert] .motion-menu .more-item'));
  assert.equal(host.querySelector('.motion-menu .more-sheet').style.transform, 'translate3d(0, 45px, 0)');
  assert.equal(host.querySelector('dialog[open]'), null);
  await act(async () => window.dispatchEvent(new window.Event('orientationchange')));
  assert.equal(host.querySelector('.motion-layer, [data-plane], [data-receded]'), null);
  await until(() => window.history.state?.journalDepth === 1);
  await back(() => !panel());
  assert.ok(document.activeElement.matches('.dock-more'));
});

test('grabbing a rising sheet keeps its position and a cancelled drag cannot dismiss it', async t => {
  const runs = motionClock(t, 390, 844);
  await openJournal(t);
  await tap('.dock-more');
  const sheet = active('.review-sheet');
  const handle = active('.sheet-handle');
  const entrance = runs.find(run => run.target === sheet);
  sheet.getAnimations = () => runs.filter(run => run.target === sheet && !run.done);
  sheet.getBoundingClientRect = () => ({ height: 600, top: entrance.done ? 244 : 364 });
  const pointer = (type, y, id = 1) => act(async () => {
    const event = new window.MouseEvent(type, { bubbles: true, clientY: y });
    Object.defineProperty(event, 'pointerId', { value: id });
    handle.dispatchEvent(event);
  });
  await pointer('pointerdown', 370);
  assert.equal(sheet.style.transform, 'translate3d(0, 120px, 0)');
  await pointer('pointermove', 399);
  assert.equal(sheet.style.transform, 'translate3d(0, 149px, 0)');
  await pointer('pointerdown', 470, 2);
  await pointer('pointerup', 502, 2);
  await pointer('pointermove', 630);
  await pointer('pointercancel', 630);
  assert.ok(sheet.isConnected);
  assert.equal(runs.at(-1).frames[0].transform, 'translate3d(0, 380px, 0)');
  await act(async () => runs.at(-1).finish());
  await pointer('pointerdown', 250);
  await pointer('pointermove', 591);
  await pointer('pointerup', 591);
  await until(() => !sheet.isConnected && window.history.state?.journalDepth === 0);
  assert.ok(document.activeElement.matches('.dock-more'));
});

test('Ask AI uses one passage, does not nest the same day chat and clears on immediate return', async t => {
  const runs = motionClock(t, 430, 932);
  await openJournal(t);
  await tap('.ask-wordmark');
  await until(() => active('.welcome-intro'));
  assert.ok(active('.ask-passage[data-active]'));
  assert.equal(host.querySelectorAll('.motion-layer').length, 1);
  const sheet = runs.find(run => run.target.matches('[data-passage][data-plane=above]'));
  assert.equal(sheet.timing.duration, 300);
  assert.equal(sheet.frames[0].transform, 'translate3d(0, 944px, 0)');
  assert.ok(sheet.frames.every(frame => !('opacity' in frame) && !('filter' in frame)));
  await tap('.chat-status-bar');
  assert.equal(panel(), 'nutrition');
  assert.equal(active('.ask-passage[data-active]'), undefined);
  await tap('.ask-action');
  assert.equal(panel(), 'ask');
  assert.equal(host.querySelectorAll('[data-journal-page=ask]').length, 1);
  await tap('[data-page-back]');
  assert.ok(active('.ask-passage[data-active]'));
  assert.equal(host.querySelectorAll('.motion-layer').length, 1);
  assert.ok(runs.some(run => run.target.matches('.journal-home') && run.timing.duration === 220));
  await act(async () => { for (const run of runs) run.finish(); });
  assert.equal(host.querySelector('.motion-layer, [data-plane], .ask-passage[data-active]'), null);
});

test('reduced motion skips the menu, page and Ask AI animations even with Web Animations available', async t => {
  const runs = motionClock(t, 320, 568, true);
  await openJournal(t);
  for (const target of ['.dock-more', '[data-action=water]', '.ask-action', '[data-page-back]', '[data-page-back]']) {
    await tap(target);
    assert.equal(host.querySelector('.motion-layer, [data-plane], .ask-passage[data-active]'), null);
  }
  assert.equal(runs.length, 0);
  assert.ok(!panel());
});

for (const [lang, label, amount] of [['zh', '我只喝了半杯', 200], ['en', 'I drank 400 mL', 400]]) {
  test('pending drink suggestions review the original cup before saving in ' + lang, async t => {
    const account = crypto.randomUUID();
    const key = 'fittwin-journal-lang';
    const previous = localStorage.getItem(key);
    localStorage.setItem(key, lang);
    t.after(() => localStorage.setItem(key, previous));
    await saveRecord({ account, id: 'coffee', day: localDay(), created: Date.now(), name: 'Latte', kind: 'drink', pending: true,
      items: [{ id: 'cup', kind: 'drink', name: 'Latte', served: 400, consumed: null, nutrition: { kcal: 180, caffeine: 100 } }] });
    await openJournal(t, account);
    await tap('.pending-row');
    await tap('.ask-action');
    assert.match(active('.context-strip').textContent, /400 mL/);
    await click(label);
    await until(() => active('.proposal'));
    assert.equal((await recordsFor(account))[0].pending, true);
    await tap('.proposal .primary');
    await until(() => !panel() && window.history.state?.journalDepth === 0);
    const entries = await recordsFor(account);
    assert.deepEqual(entries.map(r => [r.id, r.items[0].id, r.pending, r.items[0].consumed]), [['coffee', 'cup', false, amount]]);
    assert.equal(active('.nc-water-copy .rolling').textContent, String(amount));
    assert.equal(active('.nc-figure .rolling').textContent, String(amount * 180 / 400));
  });
}

test('a draft survives suggested prompts and declining New chat keeps the open review', async t => {
  const account = crypto.randomUUID();
  await openJournal(t, account);
  await tap('.ask-wordmark');
  await until(() => active('.welcome-intro'));
  const field = active('.chat-composer textarea');
  await type(field, '还想补充一种食物');
  await tap('.template-chip');
  assert.equal(field.value, '还想补充一种食物');
  await type(field, '记 300 毫升水');
  await tap('.template-chip');
  assert.equal(field.value, '记 300 毫升水');
  await type(field, '');
  await click('记一餐');
  await click('记水量');
  assert.equal(field.value, '记 300 毫升水');
  await tap('.ai-send');
  await until(() => active('.proposal'));
  const original = window.confirm;
  t.after(() => { window.confirm = original; });
  let count = 0;
  window.confirm = () => ++count === 2;
  await click('新对话');
  assert.ok(active('.proposal'));
  await click('新对话');
  assert.equal(count, 2);
  await until(() => active('.welcome-intro') && !button('关闭').disabled);
  assert.deepEqual(await recordsFor(account), []);
});

test('Manage from drink shortcuts opens the drinks filter and returns to the same picker', async t => {
  const account = crypto.randomUUID();
  await setLocal(account, 'settings', { tags: [{ id: 'tea', kind: 'drink', name: '茶', served: 330, consumed: 330, nutrition: { kcal: 0 } }] });
  await openJournal(t, account);
  await click('更多');
  await click('记饮品');
  await click('管理');
  assert.match(active('.usuals-tabs [aria-pressed=true]').textContent, /饮品/);
  assert.ok(!button('新建常用餐食'));
  await back(() => panel() === 'editor');
  assert.ok(active('.shortcut-card'));
  assert.deepEqual(await recordsFor(account), []);
});

test('return focus follows the tapped button when a mobile browser leaves focus elsewhere', async t => {
  await openJournal(t);
  const opener = button('设置');
  // Safari can dispatch a button click without moving focus to it.
  await act(async () => active('.nc-water-open').focus());
  await click('设置');
  const skills = button('技能库');
  await click('技能库');
  await back(() => panel() === 'settings');
  assert.ok(document.activeElement === skills);
  await back(() => !panel());
  assert.ok(document.activeElement === opener);
});

test('a fast close of Ask AI continues from the visible height and restores the source after rotation', async t => {
  const runs = motionClock(t, 390, 844);
  await openJournal(t);
  const source = active('.ask-wordmark');
  await tap('.ask-wordmark');
  await tap('[data-page-back]');
  const sheet = runs.find(run => run.target.matches('.motion-layer[data-passage]'));
  assert.equal(sheet.frames[0].transform, 'translate3d(0, 513.6px, 0)');
  assert.ok(sheet.timing.duration < 220);
  assert.ok(document.activeElement === source);
  await act(async () => window.dispatchEvent(new window.Event('orientationchange')));
  assert.equal(host.querySelector('.motion-layer, [data-plane], [data-passage], .ask-passage[data-active]'), null);
  assert.equal(active('.journal-home').style.transformOrigin, '');
});

test('long conversations reserve the actual composer height without scrolling on every keystroke', async t => {
  const account = crypto.randomUUID();
  const turns = Array.from({ length: 12 }, (_, i) => ({ id: 'q' + i, date: 1 + i, question: '提问 ' + i, answer: '回答 '.repeat(35) }));
  await setLocal(account, 'chat-day-' + localDay(), { turns });
  const proto = window.HTMLElement.prototype;
  const scroll = proto.scrollIntoView;
  const height = Object.getOwnPropertyDescriptor(proto, 'offsetHeight');
  const positions = [];
  t.after(() => { proto.scrollIntoView = scroll; Object.defineProperty(proto, 'offsetHeight', height); });
  Object.defineProperty(proto, 'offsetHeight', { configurable: true, get() { return this.matches('.chat-composer') ? 173 : 0; } });
  proto.scrollIntoView = function (options) {
    if (this.matches('.chat-end')) positions.push([this.style.scrollMarginBottom, options.block]);
  };
  await openJournal(t, account);
  await tap('.ask-wordmark');
  await until(() => active('.chat-turn'));
  await type(active('.chat-composer textarea'), '一段未发送的长问题'.repeat(12));
  assert.deepEqual(positions, [['173px', 'end']]);
  assert.equal(host.querySelectorAll('.chat-turn').length, 12);
});

test('releasing a touch cannot move the camera out from under the subsequent click', async t => {
  await openJournal(t);
  const original = globalThis.requestAnimationFrame;
  t.after(() => { globalThis.requestAnimationFrame = original; });
  // Hold the next frame until the browser dispatches the click for this press.
  globalThis.requestAnimationFrame = () => 0;
  const field = active('.quick-field textarea');
  const camera = active('.dock-capture');
  const pointer = name => camera.dispatchEvent(new window.MouseEvent(name, { bubbles: true, cancelable: true }));
  await act(async () => field.focus());
  await type(field, '先保留这段文字');
  await act(async () => { pointer('pointerdown'); field.blur(); pointer('pointerup'); });
  assert.ok(active('.quick-ask').hasAttribute('data-editing'));
  await act(async () => camera.click());
  assert.ok(active('.capture'));
  await tap('[data-page-back]');
  assert.equal(field.value, '先保留这段文字');
  await act(async () => field.focus());
  await act(async () => { pointer('pointerdown'); field.blur(); pointer('pointercancel'); });
  assert.ok(!active('.quick-ask').hasAttribute('data-editing'));
  assert.ok(!panel());
});

test('closing a disclosure can be reversed before the exit animation ends', async t => {
  const runs = motionClock(t, 390, 844);
  const account = crypto.randomUUID();
  await saveRecord({ account, id: 'tea', day: localDay(), created: Date.now(), kind: 'drink', name: '奶茶', pending: true,
    items: [{ id: 'cup', name: '奶茶', kind: 'drink', served: 400, consumed: null, nutrition: { kcal: 180 } }] });
  await openJournal(t, account);
  await tap('.pending-row');
  const toggle = active('.size-setting .disclosure-toggle');
  await act(async () => toggle.click());
  const content = active('.size-setting .disclosure-panel');
  await act(async () => toggle.click());
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.ok(content.hasAttribute('inert'));
  const exit = runs.find(run => run.target === content);
  assert.ok(exit);
  await act(async () => toggle.click());
  await act(async () => exit.finish());
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.ok(active('.size-setting input'));
});

test('starting a new chat keeps old per-view messages out after the first new reply', async t => {
  const account = crypto.randomUUID();
  const day = localDay();
  // One of the already visible replies came from a phone two minutes fast.
  await setLocal(account, 'chat-drink-' + day, { turns: [
    { id: 'prior', question: '旧问题', answer: '早先的饮品回答', date: 10 },
    { id: 'fast-clock', question: '第二个旧问题', answer: '另一台设备的回答', date: Date.now() + 120000 },
  ] });
  await openJournal(t, account);
  await click('更多');
  await click('记饮品');
  await tap('.ask-action');
  await until(() => active('.chat-turn'));
  assert.match(active('.chat-log').textContent, /早先的饮品回答/);
  assert.match(active('.chat-log').textContent, /另一台设备的回答/);
  await click('新对话');
  await until(() => active('.ask-welcome') && !button('关闭').disabled);
  await click('今天喝了多少水？');
  await until(() => active('.chat-turn .reply-body') && active('.chat-log').getAttribute('aria-busy') === 'false');
  await click('关闭');
  await tap('.ask-action');
  await until(() => active('.chat-turn'));
  assert.doesNotMatch(active('.chat-log').textContent, /早先的饮品回答|另一台设备的回答/);
  assert.match(active('.chat-log').textContent, /今天喝了多少水/);
  const chat = await getLocal(account, 'chat-day-' + day);
  assert.ok(chat.clearedAt <= Date.now());
  assert.deepEqual(await recordsFor(account), []);
});

// Simulate the browser's history event after the system has already moved
// the page. Keep normal history traversal for the actual state and focus.
function visualBack() {
  window.addEventListener('popstate', event => {
    Object.defineProperty(event, 'hasUAVisualTransition', { value: true });
  }, { capture: true, once: true });
  window.history.back();
}

test('an OS swipe goes back once without replaying Ask AI or the page exit', async t => {
  const runs = motionClock(t, 390, 844);
  await openJournal(t);
  const settle = async () => act(async () => { for (const run of runs) run.finish(); });
  const countExits = () => runs.filter(r => r.target.matches('.motion-layer[data-depth=above]')).length;
  window.scrollTo(0, 207);
  const origin = active('.nc-water-open');
  await tap('.nc-water-open');
  await settle();
  const askButton = active('.ask-action');
  await tap('.ask-action');
  await until(() => panel() === 'ask' && !button('关闭')?.disabled);
  await type(active('.chat-composer textarea'), '这杯喝了一半');
  await settle();
  visualBack();
  await until(() => panel() === 'water' && window.history.state?.journalDepth === 1);
  assert.equal(countExits(), 0);
  assert.equal(host.querySelector('.motion-layer, [data-plane], .ask-passage[data-active]'), null);
  assert.ok(document.activeElement === askButton);
  await tap('.ask-action');
  assert.equal(active('.chat-composer textarea').value, '这杯喝了一半');
  await settle();
  await tap('[data-page-back]');
  assert.equal(countExits(), 1);
  await settle();
  visualBack();
  await until(() => !panel() && window.history.state?.journalDepth === 0);
  assert.equal(countExits(), 1);
  assert.equal(window.scrollY, 207);
  assert.ok(document.activeElement === origin);
  await tap('.nc-water-open');
  await settle();
  await back(() => !panel());
  assert.equal(countExits(), 2);
  await settle();
});

test('an OS swipe closes More without a second sheet or dimmer exit', async t => {
  const runs = motionClock(t, 390, 844);
  await openJournal(t);
  await tap('.dock-more');
  await act(async () => { for (const run of runs) run.finish(); });
  visualBack();
  await until(() => !active('dialog[open]') && window.history.state?.journalDepth === 0);
  assert.equal(host.querySelector('.motion-layer, [data-receded]'), null);
  assert.ok(document.activeElement.matches('.dock-more'));
  await tap('.dock-more');
  await tap('[data-panel-back]');
  assert.ok(host.querySelector('.motion-layer[data-depth=sheet]'));
});

test('an OS swipe interrupted by a discard guard does not affect later taps', async t => {
  const account = crypto.randomUUID();
  await saveRecord({ account, id: 'glass', day: localDay(), created: Date.now(), name: '白水', kind: 'water', items: [waterItem(250, 'zh')] });
  const runs = motionClock(t, 390, 844);
  await openJournal(t, account);
  await tap('.entry[data-kind=water]');
  await act(async () => { for (const run of runs) run.finish(); });
  await click('500 mL');
  const confirm = window.confirm;
  t.after(() => { window.confirm = confirm; });
  let asked = 0;
  window.confirm = () => ++asked > 1;
  visualBack();
  await until(() => asked === 1);
  assert.equal(panel(), 'water-edit');
  assert.equal(window.history.state.journalDepth, 1);
  await tap('[data-page-back]');
  assert.equal(asked, 2);
  assert.ok(host.querySelector('.motion-layer[data-depth=above]'));
  assert.equal((await recordsFor(account))[0].items[0].consumed, 250);
  await until(() => window.history.state?.journalDepth === 0);
});
