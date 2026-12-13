import test from 'node:test';
import assert from 'node:assert/strict';
import { act, window, React, createRoot, LanguageProvider, Journal, mount, host, button, click, type, say, send, conversation, until } from './fixtures/ui.js';
import { draftsFor, getLocal, localDay, recordsFor, saveRecord, setLocal } from '../src/local.js';

const press = (input, options = {}) => act(async () =>
  input.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', ...options })));
const homeField = () => host.querySelector('.quick-ask textarea');
const composer = () => host.querySelector('.chat-composer textarea');
const field = start => [...host.querySelectorAll('label')].find(label =>
  !label.closest('[hidden]') && label.textContent.trim().startsWith(start))?.querySelector('input');
const journal = async (t, answer) => {
  const account = crypto.randomUUID();
  const calls = [];
  globalThis.fetch = async (url, options) => {
    if (url === '/api/config') return Response.json({ questions: true, ai: true });
    if (url === '/api/sync') return Response.json({ records: [], settings: {}, deleted: [] });
    if (url === '/api/ask') {
      calls.push(JSON.parse(options.body));
      return Response.json(answer);
    }
    if (url.startsWith('/api/settings/') || url.startsWith('/api/records/')) return Response.json({});
    throw Error(url);
  };
  await mount(t, Journal, { account });
  return { account, calls };
};

test('an unknown drink can become a shortcut and returns to the same chat without a phantom draft or intake',async t=>{
  const name = '火星限量紫雾特饮';
  const {account} = await journal(t,{answer:'暂时查不到',notFoundDrink:{name,kind:'preset'}});
  await type(homeField(),'帮我建一个火星限量紫雾特饮的快捷按钮');
  await press(homeField());
  await until(()=>button('手动创建'));
  await click('手动创建');
  assert.equal(field('饮品名称').value,name);
  await click('返回');
  assert.equal((await draftsFor(account)).length,0);
  await click('手动创建');
  await type(field('整杯容量'),'420');
  await type(field('热量'),'98');
  await click('存为常用饮品');
  assert.ok(!composer().closest('[hidden]'));
  assert.equal(button('手动创建'),undefined);
  assert.match(host.querySelector('.reply-body').textContent,/已将.*存为常用饮品/);
  assert.equal((await getLocal(account,'settings')).tags[0].served,420);
  assert.equal((await recordsFor(account)).length,0);
  await click('关闭');
  await click('对话记录');
  await until(()=>host.querySelector('.reply-body'));
  assert.equal(button('手动创建'),undefined);
});

test('completing an unidentified drink in chat keeps the requested date and supports follow-up corrections',async t=>{
  const name = '紫雾特饮';
  const {account} = await journal(t,{answer:'暂时查不到',notFoundDrink:{name,kind:'drink'}});
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate()-1);
  await type(homeField(),'帮我记昨天喝的紫雾特饮');
  await press(homeField());
  await until(()=>button('手动填写'));
  await click('手动填写');
  assert.equal(field('饮品名称').value,name);
  assert.equal(host.querySelector('.screen-bar time').dateTime,localDay(yesterday));
  await type(field('本次喝了'),'420');
  await type(field('热量'),'98');
  await click('保存');
  await until(()=>button('查看记录'));
  const [first] = await recordsFor(account);
  assert.equal(first.day,localDay(yesterday));
  assert.equal(button('手动填写'),undefined);
  await say('刚才那杯只喝了一半');
  await click('确认修改');
  await until(()=>!button('确认修改'));
  assert.deepEqual((await recordsFor(account)).map(row=>[row.id,row.items[0].consumed]),[[first.id,210]]);
});

test('Ask AI opens the conversation with the unsent home draft and returns it without logging', async t => {
  const {account,calls} = await journal(t,{});
  await type(homeField(),'先写一半');
  await click('Ask AI');
  assert.equal(composer().value,'先写一半');
  assert.equal(homeField().closest('.journal-home').hidden,true);
  await type(composer(),'晚餐吃了面');
  await click('关闭');
  assert.equal(homeField().value,'晚餐吃了面');
  assert.equal(calls.length,0);
  assert.equal((await recordsFor(account)).length,0);
});

test('the welcome orbit groups confirmed meals by local quarter-hour and distinguishes water', async t => {
  const row = (clock, kind, pending = false) => ({
    id:clock, kind, pending, created:new Date('2026-12-12T' + clock).getTime(),
  });
  await conversation(t, () => assert.fail('opening Ask AI must not send a request'), {
    rows:[row('08:02', 'food'), row('08:13', 'food'), row('12:00', 'water'), row('13:30', 'drink', true)],
  });
  await until(() => host.querySelector('.meal-orbit'));
  assert.equal(host.querySelectorAll('.meal-orbit i').length, 2);
  assert.equal(host.querySelector('.meal-orbit .cool').style.top, '100%');
});

test('a receipt can answer a follow-up and a day query counts every saved meal',async t=>{
  const {account,calls}=await journal(t,{answer:'unexpected external request'});
  await type(homeField(),'一个水煮蛋');
  await press(homeField());
  await until(()=>button('保存到日志'));
  await click('保存到日志');
  await say('250毫升牛奶');
  await click('保存到日志');
  await say('这杯多少热量？');
  assert.match([...host.querySelectorAll('.reply-body')].at(-1).textContent,/155 千卡/);
  await say('蛋白质呢？');
  assert.match([...host.querySelectorAll('.reply-body')].at(-1).textContent,/蛋白质.*g/);
  await say('今天的热量呢？');
  assert.match([...host.querySelectorAll('.reply-body')].at(-1).textContent,/226.5 千卡/);
  assert.equal((await recordsFor(account)).length,2);
  assert.equal(calls.length,0);
});

test('home composer respects input method & Shift+Enter and sends a single draft to the selected date', async t => {
  const { account, calls } = await journal(t, { action: { type: 'supplement', kind: 'gainer', count: 1 } });
  for (const el of host.querySelectorAll('.week button')) {
    const date = new Date(el.dataset.date + 'T12:00:00');
    assert.equal(el.firstElementChild.textContent, '日一二三四五六'[date.getDay()]);
  }
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const day = localDay(yesterday);
  await type(host.querySelector('input[type=date]'), day);
  const input = homeField();
  await type(input, '帮我记一勺增肌粉');
  await press(input, { isComposing: true });
  await press(input, { shiftKey: true });
  assert.equal(calls.length, 0);
  assert.equal(composer(), null);
  await press(input);
  await until(() => button('按常规增肌粉估算 (50 g/勺)'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].question, '帮我记一勺增肌粉');
  assert.ok(calls[0].facts.some(f => f.text.includes(day)));
  await act(async () => { assert.equal((await recordsFor(account)).length, 0); });
  await click('按常规增肌粉估算 (50 g/勺)');
  await click('保存到日志');
  await until(() => !host.querySelector('.proposal'));
  await click('关闭');
  assert.equal(homeField().value, '');
  assert.deepEqual((await recordsFor(account)).map(r => r.day), [day]);
  assert.ok(host.querySelector('.entry-text').textContent.includes('增肌粉'));
  await click('回到今天');
  assert.equal(host.querySelector('.entry'), null);
});

test('the day stays visible during backfill and changes after midnight only on an idle home screen', async t=>{
  const original=globalThis.Date;
  let now=new original(2026,10,29,23,58);
  globalThis.Date=class extends original {
    constructor(...args) { if(args.length) super(...args); else super(+now); }
    static now(){return +now;}
  };
  t.after(()=>{globalThis.Date=original;});
  await mount(t,Journal,{account:crypto.randomUUID(),offline:true});
  const date=host.querySelector('input[type=date]');
  const advance=async()=>act(async()=>{
    now.setDate(now.getDate()+1);
    document.dispatchEvent(new window.Event('visibilitychange'));
  });
  await advance();
  assert.equal(date.value,'2026-11-30');
  await type(homeField(),'吃了一个苹果');
  await advance();
  assert.equal(date.value,'2026-11-30');
  assert.equal(homeField().value,'吃了一个苹果');
  await click('记饮品');
  assert.equal(host.querySelector('.screen-bar time').dateTime,'2026-11-30');
  await click('返回');await click('回到今天');
  assert.equal(date.value,'2026-12-01');
  assert.equal(homeField().value,'');
  await click('记补剂');
  await advance();
  assert.equal(date.value,'2026-12-01');
  assert.equal(host.querySelector('.screen-bar time').dateTime,'2026-12-01');
});

test('a late proposal preserves the next question, editing the preview does not scroll away', async t => {
  let finish;
  await conversation(t, () => new Promise(resolve => { finish = resolve; }));
  await send('记录一勺蛋白粉');
  await type(composer(), '下一餐怎么搭配？');
  await act(async () => finish({ action: { type: 'supplement', kind: 'powder', count: 1 } }));
  await until(() => host.querySelector('.proposal'));
  assert.equal(composer().value, '下一餐怎么搭配？');
  let jumps = 0;
  const original = window.HTMLElement.prototype.scrollIntoView;
  window.HTMLElement.prototype.scrollIntoView = () => { jumps++; };
  t.after(() => { window.HTMLElement.prototype.scrollIntoView = original; });
  await click('按常规蛋白粉估算 (30 g/勺)');
  assert.equal(jumps, 0);
});

test('stop leaves the original question editable and ignores its late answer', async t => {
  let finish;
  await conversation(t, () => new Promise(resolve => { finish = resolve; }));
  // Plain diary lookups now finish locally. Use an open question to exercise
  // aborting a real outstanding request.
  const question = '我吃的这些怎么搭配更好？';
  await send(question);
  const stop = button('停止');
  const event = new window.MouseEvent('click',{bubbles:true,cancelable:true});
  await act(async()=>stop.dispatchEvent(event));
  assert.equal(event.defaultPrevented,true);
  assert.notEqual(button('发送'),stop);
  assert.equal(composer().value, question);
  await act(async () => finish({ answer: '迟到的回复' }));
  assert.doesNotMatch(host.textContent, /迟到的回复/);
});

test('the diary and recent meals order backfilled periods by mealtime and timed entries by the clock',async t=>{
  const account=crypto.randomUUID();
  const now=new Date();
  const make=(id,name,hour,period)=>({
    id,account,name,day:localDay(now),created:new Date(now).setHours(hour,0,0,0),period,kind:'food',
    items:[{id,name,kind:'food',served:100,consumed:100,nutrition:{kcal:100}}],
  });
  const rows=[make('a','苹果',13,'evening'),make('b','鸡蛋',20,'morning'),
    make('c','桃子',16),make('d','香蕉',1),make('e','牛肉',23)];
  for (const row of rows) await saveRecord(row);
  await mount(t,Journal,{account,offline:true});
  await until(()=>host.querySelectorAll('.entry').length===5);
  const names=list=>[...host.querySelectorAll(list)].map(el=>el.textContent.match(/苹果|鸡蛋|桃子|香蕉|牛肉/)?.[0]);
  assert.deepEqual(names('.entry'),['牛肉','苹果','桃子','鸡蛋','香蕉']);
  await click('常用与最近');
  assert.deepEqual(names('.repeat-list button'),['牛肉','苹果','桃子']);
  const stored=await recordsFor(account);
  for(const row of rows) assert.equal(stored.find(r=>r.id===row.id).created,row.created);
});

test('repeat entry shows a review first, then creates a separate record with its own id', async t => {
  const account = crypto.randomUUID();
  await setLocal(account, 'settings', { supplements: [
    { id: 'draft', kind: 'gainer', draft: true, name: '未完成' },
    { id: 'r', kind: 'powder', grams: 30, name: '可可蛋白粉', values: { kcal: 120, protein: 24 } },
  ] });
  await mount(t, Journal, { account, offline: true });
  await until(() => button('常用与最近'));
  assert.equal(host.querySelector('.quick-repeat'), null);
  await click('常用与最近');
  assert.equal(button('常用与最近').getAttribute('aria-expanded'), 'true');
  assert.doesNotMatch(host.querySelector('.quick-repeat').textContent, /未完成/);
  await act(async () => host.querySelector('.quick-repeat button').click());
  assert.equal((await recordsFor(account)).length, 0);
  await click('记录本次摄入');
  const [saved] = await recordsFor(account);
  assert.equal(saved.items[0].name, '可可蛋白粉');
  assert.notEqual(saved.items[0].id, 'r');
  assert.equal(saved.items[0].nutrition.kcal, 120);
  await click('撤销');
  assert.equal((await recordsFor(account)).length, 0);
  assert.ok(!button('撤销'));
});

test('recent meals keep shake water and weighed powder together, even when repeating half',async t=>{
  const account=crypto.randomUUID();
  const items=[
    {id:'powder',name:'抹茶蛋白粉',kind:'supplement',sportsKind:'powder',unit:'勺',served:1,
      gramsPerUnit:30,consumed:1.5,measuredGrams:45,nutrition:{kcal:120,protein:24}},
    {id:'water',name:'白水',kind:'water',served:300,consumed:300,nutrition:{kcal:0}},
  ];
  await saveRecord({account,id:'shake',name:'抹茶蛋白粉、白水',kind:'both',items,day:localDay(),created:Date.now()-1000});
  await saveRecord({account,id:'glass',name:'单独白水',kind:'water',items:items.slice(1),day:localDay(),created:Date.now()});
  await mount(t,Journal,{account,offline:true});
  await until(()=>host.querySelector('.journal[aria-busy=false]'));
  await click('常用与最近');
  assert.match(host.querySelector('.repeat-list')?.textContent??'',/抹茶蛋白粉/);
  assert.doesNotMatch(host.querySelector('.repeat-list').textContent,/单独白水/);
  await act(async()=>host.querySelector('.repeat-list button').click());
  await click('0.5×');
  assert.match(host.querySelector('.repeat-review').textContent,/150 mL/);
  await click('记录本次摄入');
  const rows=await recordsFor(account);
  const copy=rows.find(row=>!['glass','shake'].includes(row.id));
  assert.deepEqual(copy.items.map(i=>i.consumed),[.75,150]);
  assert.equal(copy.items[0].measuredGrams,22.5);
  assert.equal(rows.find(row=>row.id==='shake').items[0].measuredGrams,45);
  assert.notEqual(copy.items[0].id,'powder');
  await click('撤销');
  assert.equal((await recordsFor(account)).length,2);
});

test('a repeat selected before changing days cannot be confirmed on the newly selected date',async t=>{
  const account=crypto.randomUUID();
  await saveRecord({account,id:'egg',name:'鸡蛋',kind:'food',day:localDay(),created:Date.now(),
    items:[{id:'egg-item',name:'鸡蛋',kind:'food',served:50,consumed:50,nutrition:{kcal:72}}]});
  await mount(t,Journal,{account,offline:true});
  await until(()=>button('常用与最近'));
  await click('常用与最近');
  await act(async()=>host.querySelector('.repeat-list button').click());
  assert.ok(button('记录本次摄入'));
  const yesterday=new Date();
  yesterday.setDate(yesterday.getDate()-1);
  await type(host.querySelector('input[type=date]'),localDay(yesterday));
  assert.equal(host.querySelector('.repeat-review'),null);
  assert.equal(button('常用与最近').getAttribute('aria-expanded'),'false');
  assert.equal((await recordsFor(account)).length,1);
});

for (const offline of [true,false]) test('unresolved meal goes straight to one manual review and back to the same conversation ('+(offline?'offline':'bad response')+')',async t=>{
  const account=crypto.randomUUID();
  let calls=0;
  globalThis.fetch=async url=>{
    if (url==='/api/config') return Response.json({questions:true,ai:true});
    if (url==='/api/sync') return Response.json({records:[],settings:{},deleted:[]});
    if (url==='/api/ask') { calls++;return new Response('<!DOCTYPE html>Bad Gateway',{status:502}); }
    return Response.json({});
  };
  await mount(t, Journal, {account,offline});
  const request='帮我记昨天吃的鸡蛋和牛奶';
  const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);
  await type(homeField(),request);await press(homeField());
  await until(()=>host.querySelector('[role=alert]'));
  assert.ok(button('手动记录'));
  assert.doesNotMatch(host.textContent,/DOCTYPE|Unexpected token/);
  await click('手动记录');
  const editor=host.querySelector('[data-journal-page=editor]');
  assert.ok(editor.textContent.includes(request));
  assert.ok(!editor.querySelector('.ask-action'));
  assert.equal(editor.querySelector('time').dateTime,localDay(yesterday));
  await click('返回');
  assert.equal(composer().value,request);
  assert.equal((await draftsFor(account)).length,0);
  await click('手动记录');
  await click('水煮蛋');await click('再加一项');await click('饮品');await click('全脂牛奶');await click('半杯');
  await click('保存');
  await until(()=>button('查看记录'));
  const [saved]=await recordsFor(account);
  assert.deepEqual(saved.items.map(i=>i.consumed),[50,120]);
  assert.equal(saved.day,localDay(yesterday));
  assert.ok(!saved.note);
  assert.equal(composer().value,'');
  assert.ok(!button('手动记录'));
  assert.match(host.querySelector('.saved-reply').textContent,new RegExp(localDay(yesterday)));
  assert.equal(calls,offline?0:1);
  await say('如果明天喝了奶茶会怎么样？');
  assert.ok(!button('手动记录'));
  assert.equal((await recordsFor(account)).length,1);
});

test('offline quick actions only advertise working local logs and questions', async t => {
  const account=crypto.randomUUID();
  await mount(t, Journal, { account, offline:true });
  assert.ok(!button('下一餐吃什么？'));
  assert.ok(!button('建常用标签'));
  await click('查热量');
  await until(()=>host.querySelector('.reply-body'));
  assert.ok(!host.querySelector('[role=alert]'));
  await click('关闭');
  await click('记水量');
  await until(()=>button('250 mL'));
  await click('250 mL');
  await until(()=>button('保存到日志'));
  await click('保存到日志');
  await click('关闭');
  assert.equal((await recordsFor(account))[0].items[0].consumed,250);
});

test('drink shortcuts undo the exact cup and the drink and water links never create a navigation loop', async t=>{
  const account=crypto.randomUUID();
  await setLocal(account,'settings',{tags:[{id:'tea',kind:'drink',name:'茶',served:300,consumed:300,nutrition:{kcal:5}}]});
  await mount(t,Journal,{account,offline:true});
  await click('记饮品');
  await click('记白水');
  await click('饮品');
  assert.equal(host.querySelectorAll('[data-journal-page]').length,1);
  const logCup = () => act(async()=>host.querySelector('.shortcut-card').click());
  await logCup();
  await until(()=>button('撤销 茶'));
  const [first]=await recordsFor(account);
  await logCup();
  await until(()=>host.querySelectorAll('.entry').length===2);
  await click('撤销 茶');
  assert.deepEqual((await recordsFor(account)).map(row=>row.id),[first.id]);
  await click('返回');
  assert.equal(host.querySelectorAll('.entry').length,1);
  await click('记饮水');
  await click('饮品');
  await click('记白水');
  assert.equal(host.querySelectorAll('[data-journal-page]').length,1);
  await logCup();
  await until(()=>button('撤销 茶'));
  await click('撤销 茶');
  assert.deepEqual((await recordsFor(account)).map(row=>row.id),[first.id]);
});


test('closing Ask AI after making a recipe opens that recipe on the supplement page', async t => {
  const {account}=await journal(t,{action:{type:'supplement_preset',kind:'powder',product:'甲牌乳清蛋白粉'}});
  await click('记饮品');
  await click('训练补剂');
  await click('蛋白粉');
  await act(async()=>[...host.querySelectorAll('.ask-action')].find(b=>!b.closest('[hidden]')).click());
  await say('帮我建立甲牌乳清蛋白粉的标签');
  await click('按常规蛋白粉估算 (30 g/勺)');
  await click('只保存常用配方');
  await until(()=>!host.querySelector('.proposal'));
  await click('关闭');
  assert.match(host.querySelector('.recipe-title').textContent,/甲牌乳清蛋白粉/);
  await click('1.5 勺');
  await click('记录本次摄入');
  const entries = await recordsFor(account);
  assert.equal(entries.length,1);
  assert.equal(entries[0].items[0].name,'甲牌乳清蛋白粉');
  assert.equal(entries[0].items[0].consumed,1.5);
});


test('home opens supplements directly, including saved recipes and unfinished labels', async t => {
  const account = crypto.randomUUID();
  await setLocal(account, 'settings', { supplements: [
    { id: 'other', kind: 'powder', name: '香草乳清', grams: 30, values: { kcal: 120, protein: 24 } },
    { id: 'draft', kind: 'gainer', name: '草莓增肌粉', draft: true },
    { id: 'selected', kind: 'powder', name: '可可乳清', grams: 25, values: { kcal: 100, protein: 20 } },
    { id: 'gone', kind: 'gel', name: '已删除', deleted: true },
  ] });
  await mount(t, Journal, { account, offline: true });
  await click('记补剂');
  const shelf = host.querySelector('.supplement-shelf');
  assert.match(shelf.textContent, /草莓增肌粉.*草稿/);
  assert.doesNotMatch(shelf.textContent, /已删除/);
  await act(async () => [...shelf.querySelectorAll('button')].find(b => b.textContent.includes('可可乳清')).click());
  assert.equal(host.querySelector('.recipe-title h2').textContent, '可可乳清');
  await click('0.5 勺');
  await click('记录本次摄入');
  await until(() => host.querySelector('.entry-text'));
  const [saved] = await recordsFor(account);
  assert.equal(saved.items[0].consumed, 0.5);
  assert.equal(saved.items[0].recipeId, 'selected');
  assert.match(host.querySelector('.entry-value').textContent, /50 千卡/);
});

test('many saved shortcuts do not hide recent meals, even with duplicate names', async t => {
  const account = crypto.randomUUID();
  const tags = Array.from({ length: 8 }, (_, i) => ({
    id: String(i), name: '饮品' + i, kind: 'drink', consumed: 200, served: 200, nutrition: { kcal: i },
  }));
  await setLocal(account, 'settings', { tags });
  await saveRecord({ id:'egg', account, created:Date.now(), name:'鸡蛋', kind:'food', day:localDay(),
    items: [{ id:'egg-item',name:'鸡蛋', kind:'food', consumed:50, served:50, nutrition:{kcal:72} }] });
  await mount(t, Journal, { account, offline: true });
  await until(() => button('常用与最近'));
  await click('常用与最近');
  assert.match(host.querySelector('.repeat-list').textContent, /鸡蛋/);
  await click('鸡蛋');
  await click('0.5×');
  await click('记录本次摄入');
  const entries = await recordsFor(account);
  assert.equal(entries.length, 2);
  assert.equal(entries.find(r=>r.id!=='egg').items[0].consumed, 25);
});

const mixedLunch = { action:{type:'log',kind:'both',description:'午餐'}, estimate:{items:[
  {kind:'food',name:'米饭',served:150,nutrition:{kcal:180,protein:4}},
  {kind:'drink',name:'牛奶',served:250,nutrition:{kcal:160,protein:8}},
]} };

test('home and chat share unfinished text for the selected day, without auto-sending',async t=>{
  const {calls} = await journal(t,mixedLunch);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate()-1);
  const date = host.querySelector('input[type=date]');
  await type(homeField(),'我的午餐有');
  await click('对话记录');
  await until(()=>composer()?.value === '我的午餐有');
  await type(composer(),'我的午餐有米饭');
  await click('关闭');
  assert.equal(homeField().value,'我的午餐有米饭');
  await type(date,localDay(yesterday));
  assert.equal(homeField().value,'');
  await type(homeField(),'昨天的晚餐');
  await click('回到今天');
  assert.equal(homeField().value,'我的午餐有米饭');
  await type(date,localDay(yesterday));
  assert.equal(homeField().value,'昨天的晚餐');
  assert.equal(calls.length,0);
});

test('reopening an adjusted preview preserves the amount, confirms in chat once and opens its saved entry',async t=>{
  const {calls,account} = await journal(t,mixedLunch);
  await type(homeField(),'午饭吃了米饭喝了牛奶');
  await press(homeField());
  await until(()=>button('调整 牛奶'));
  await click('调整 牛奶');
  await click('半杯');
  await click('关闭');
  assert.match(host.querySelector('.quick-ask').textContent,/继续核对/);
  assert.equal((await recordsFor(account)).length,0);
  await act(async()=>host.querySelector('.quick-hints button').click());
  await until(()=>host.querySelector('.proposal') && button('保存到日志'));
  assert.match(host.querySelector('.proposal').textContent,/125 mL/);
  const mark=host.querySelector('.proposal .ask-mark');
  await say('确认保存');
  await until(()=>button('查看记录'));
  assert.equal(calls.length,1);
  assert.equal(host.querySelector('.saved-reply .ask-mark'),mark);
  await click('查看记录');
  assert.match(host.querySelector('.detail-energy').textContent,/260/);
  await click('查看各项营养与来源');
  assert.ok(host.querySelectorAll('.item-reading').length===2);
  for (const detail of host.querySelectorAll('.item-reading')) assert.match(detail.textContent,/AI 估算/);
  await click('返回');
  await click('关闭');
  assert.equal((await recordsFor(account)).length,1);
  assert.doesNotMatch(host.querySelector('.quick-ask').textContent,/继续核对/);
});

async function reviewSession(t) {
  const account=crypto.randomUUID();
  const tab=window.sessionStorage;
  tab.clear();
  let root;
  async function reload(who=account, checkpoint) {
    if (root) await act(async()=>{
      window.dispatchEvent(new window.Event('pagehide'));
      root.unmount();
    });
    if (checkpoint) tab.setItem('fittwin-journal-review-v1',checkpoint);
    root=createRoot(host);
    await act(async()=>root.render(React.createElement(LanguageProvider,{},React.createElement(Journal,{account:who,offline:true}))));
    await until(()=>host.querySelector('.journal[aria-busy=false]') && button('对话记录'));
  }
  t.after(async()=>{ tab.clear(); await act(async()=>root.unmount()); });
  await reload();
  return {account,reload};
}

test('a stale tab checkpoint never submits an already saved meal again and preserves later steps',async t=>{
  const {account,reload}=await reviewSession(t);
  await type(homeField(),'昨天早饭一个鸡蛋，午饭150克米饭，今天晚餐200毫升牛奶');
  await press(homeField());
  await until(()=>button('保存到日志'));
  await act(async()=>window.dispatchEvent(new window.Event('pagehide')));
  const stale=window.sessionStorage.getItem('fittwin-journal-review-v1');
  assert.ok(stale);
  await say('保存');
  await reload(account,stale);
  await click('对话记录');
  await until(()=>button('保存到日志'));
  assert.match(host.querySelector('.proposal').textContent,/150 g.*中午/);
  await say('保存');
  await reload(account,stale);
  await click('对话记录');
  await until(()=>button('保存到日志'));
  assert.match(host.querySelector('.proposal').textContent,/200 mL.*晚上/);
  await say('保存');
  await reload(account,stale);
  await click('对话记录');
  await until(()=>host.querySelector('.reply-body'));
  assert.equal(host.querySelector('.proposal'),null);
  const rows=await recordsFor(account);
  assert.deepEqual(rows.map(r=>r.period).sort(),['evening','midday','morning']);
  await say('昨天早饭一个鸡蛋');
  await say('保存');
  assert.equal((await recordsFor(account)).length,4);
});

test('a reload between confirmations resumes only the unsaved meals and their original calendar periods',async t=>{
  const {account,reload}=await reviewSession(t);
  await type(homeField(),'昨天早饭一个鸡蛋，午饭150克米饭，今天晚餐200毫升牛奶');
  await press(homeField());
  await until(()=>button('保存到日志'));
  await say('保存');
  assert.equal((await recordsFor(account)).length,1);
  await say('米饭只吃了一半');
  await type(composer(),'这句没有发送');
  await reload();
  assert.match(host.querySelector('.quick-ask').textContent,/继续核对/);
  await click('对话记录');
  await until(()=>button('保存到日志'));
  assert.equal(composer().value,'');
  assert.match(host.querySelector('.proposal').textContent,/75 g.*中午/);
  await say('保存');
  await click('关闭');
  await reload();
  await click('对话记录');
  await until(()=>button('保存到日志'));
  assert.match(host.querySelector('.proposal').textContent,/200 mL.*晚上/);
  await say('保存');
  await reload();
  const rows=await recordsFor(account);
  assert.equal(rows.length,3);
  const yesterday=new Date();
  yesterday.setDate(yesterday.getDate()-1);
  assert.deepEqual(rows.map(row=>[row.day,row.period,row.items[0].consumed]).sort(),[
    [localDay(yesterday),'morning',50],[localDay(yesterday),'midday',75],[localDay(),'evening',200],
  ].sort());
  assert.doesNotMatch(host.querySelector('.quick-ask').textContent,/继续核对/);
});

test('refresh can resume a submitted review in the same tab without submitting again, and discards private unsent text', async t=>{
  const {account,reload}=await reviewSession(t);
  await type(homeField(),'一杯牛奶和一个水煮蛋');await press(homeField());
  await until(()=>button('保存到日志'));
  await say('牛奶改成120毫升');
  await type(composer(),'这句还没发出去');
  await reload();
  assert.match(host.querySelector('.quick-ask').textContent,/继续核对/);
  assert.equal((await recordsFor(account)).length,0);
  await click('对话记录');
  await until(()=>button('保存到日志'));
  assert.equal(composer().value,'');
  assert.match(host.querySelector('.proposal').textContent,/120 mL/);
  await click('关闭');
  await reload();
  await click('对话记录');
  await until(()=>button('保存到日志'));
  await click('保存到日志');
  await until(()=>button('查看记录'));
  await reload();
  assert.equal((await recordsFor(account)).length,1);
  assert.doesNotMatch(host.querySelector('.quick-ask').textContent,/继续核对/);
  await type(homeField(),'一杯牛奶');await press(homeField());
  await until(()=>button('保存到日志'));
  await reload('another-account');
  assert.doesNotMatch(host.querySelector('.quick-ask').textContent,/继续核对|牛奶/);
  await reload(account);
  assert.doesNotMatch(host.querySelector('.quick-ask').textContent,/继续核对/);
});

test('one confirmation logs a supplement and saves a full-scoop recipe while preserving the actual dose', async t=>{
  const {account}=await journal(t,{action:{type:'supplement',kind:'powder',count:1}});
  await type(homeField(),'记录一勺蛋白粉');
  await press(homeField());
  await until(() => button('按常规蛋白粉估算 (30 g/勺)'));
  await click('按常规蛋白粉估算 (30 g/勺)');
  await click('1.5 勺');
  await act(async()=>host.querySelector('.proposal input[type=checkbox]').click());
  await click('保存到日志');
  await until(()=>button('查看记录'));
  const rows=await recordsFor(account);
  assert.equal(rows.length,1);
  assert.equal(rows[0].items[0].consumed,1.5);
  const [saved] = (await getLocal(account,'settings')).supplements;
  assert.equal(saved.values.kcal,120);
  assert.equal(saved.grams,30);
  await click('查看记录');
  assert.match(host.querySelector('.entry-details').textContent,/同类估算/);
  await click('返回');
  await click('关闭');
  assert.match(host.querySelector('.entry-value').textContent, /180 千卡/);
  await click('记补剂');
  await act(async()=>host.querySelector('.recipe-choice').click());
  assert.equal(button('1 勺').getAttribute('aria-pressed'),'true');
});

test('the pending, preview and saved reply share a single mark and do not replay the question',async t=>{
  let resolve;
  await conversation(t,()=>new Promise(done=>{resolve=done;}),{ onLog:async()=>({id:'m'}) });
  await send('帮我记这顿午餐');
  const origin = host.querySelector('.chat-turn .ask-mark');
  const question = host.querySelector('.user-message');
  assert.equal(origin.dataset.state,'thinking');
  assert.ok(origin.querySelector('.ask-orbit'));
  await act(async()=>resolve(mixedLunch));
  assert.equal(host.querySelector('.proposal .ask-mark'),origin);
  assert.equal(origin.dataset.state,'preview');
  await click('保存到日志');
  assert.equal(host.querySelector('.saved-reply .ask-mark'),origin);
  assert.equal(origin.dataset.state,'saved');
  assert.ok(origin.querySelector('.saved-check'));
  assert.equal(host.querySelector('.user-message'),question);
});

test('a named correction works before and after logging without adding an entry or calling AI again', async t => {
  const {calls,account} = await journal(t,mixedLunch);
  await type(homeField(),'午餐米饭和牛奶');
  await press(homeField());
  await until(()=>button('调整 牛奶'));
  await say('牛奶其实只用了150毫升');
  assert.match(host.querySelector('.proposal').textContent,/150 mL/);
  assert.equal(calls.length,1);
  await click('保存到日志');
  await until(()=>button('查看记录'));
  const before=(await recordsFor(account))[0];
  assert.equal(before.items[1].consumed,150);
  await say('牛奶只喝了半杯');
  await click('确认修改');
  await until(()=>!host.querySelector('.proposal'));
  assert.equal(host.querySelectorAll('.view-record').length,1);
  assert.doesNotMatch(host.querySelector('.saved-reply').textContent,/276 千卡/);
  assert.match(host.querySelector('.saved-reply').textContent,/此后有修改/);
  await click('查看记录');
  assert.match(host.querySelector('.detail-energy').textContent,/260/);
  await click('返回');
  await click('关闭');
  const records=await recordsFor(account);
  assert.equal(records.length,1);
  assert.equal(records[0].id,before.id);
  assert.deepEqual(records[0].items.map(i=>i.id),before.items.map(i=>i.id));
  assert.deepEqual(records[0].items.map(i=>i.consumed),[150,125]);
  assert.equal(host.querySelector('.entry-value').textContent,'260 千卡');
  assert.equal(calls.length,1);
});

test('separate entries retain their own links and editing one detail retires only its old total',async t=>{
  await journal(t,{answer:'unexpected request'});
  await type(homeField(),'一杯牛奶');
  await press(homeField());
  await until(()=>button('保存到日志'));
  await click('保存到日志');
  await until(()=>button('查看记录'));
  await say('一个水煮蛋');
  await click('保存到日志');
  await until(()=>host.querySelectorAll('.view-record').length===2);
  await click('查看记录');
  await click('调整 全脂牛奶');
  await click('半杯');
  await click('保存修改');
  await until(()=>button('编辑'));
  await click('返回');
  const [milk,egg]=host.querySelectorAll('.saved-reply');
  assert.match(milk.textContent,/此后有修改/);
  assert.doesNotMatch(milk.textContent,/148\.8 千卡/);
  assert.match(egg.textContent,/71\.5 千卡/);
  assert.equal(host.querySelectorAll('.view-record').length,2);
});

test('a missed drink search can go straight to Ask AI with the typed query and return to the same search', async t => {
  const { calls, account } = await journal(t,{action:{type:'log',kind:'drink',description:'珍珠鲜奶'},
    estimate:{items:[{kind:'drink',name:'珍珠鲜奶',served:400,nutrition:{kcal:220}}]}});
  await click('记饮品');
  const search=host.querySelector('input[type=search]');
  await type(search,'珍珠鲜奶');
  assert.ok(button('拍杯贴或标签'));
  assert.equal(calls.length,0);
  await click('用 Ask AI 估算');
  await until(()=>button('保存到日志'));
  assert.equal(calls[0].question,'帮我记 珍珠鲜奶');
  await click('保存到日志');
  await until(()=>button('查看记录'));
  await click('关闭');
  assert.equal(search.value,'珍珠鲜奶');
  await click('返回');
  assert.equal(host.querySelectorAll('.draft-line').length,0);
  assert.deepEqual((await recordsFor(account)).map(r => r.name),['珍珠鲜奶']);
});
