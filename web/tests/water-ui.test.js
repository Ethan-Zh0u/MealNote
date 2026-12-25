import test from 'node:test';
import assert from 'node:assert/strict';
import { act, host, button, click, type, mount, Journal, WaterLog, until } from './fixtures/ui.js';
import { localDay, recordsFor, saveRecord, getLocal, setLocal } from '../src/local.js';
import { summarize } from '../shared/nutrition.js';
import { waterItem } from '../shared/journal-context.js';

const active = selector => [...host.querySelectorAll(selector)].find(el=>!el.closest('[hidden]'));
async function openLog(t, account = crypto.randomUUID()) {
  await mount(t, Journal, { account, offline:true });
  await click('更多'); await click('记饮水');
  return account;
}
async function tap(selector) {
  const target = active(selector);
  assert.ok(target && !target.disabled,selector);
  await act(async()=>target.click());
  await until(()=> !target.disabled || !target.isConnected);
}

test('editing a water clock removes the old period and keeps the measured bottle size',async t=>{
  const account=crypto.randomUUID();
  const earlier=new Date();
  earlier.setDate(earlier.getDate()-1);
  const day=localDay(earlier);
  const item={...waterItem(250,'zh'),served:500};
  await saveRecord({account,id:'half',revision:'before',day,period:'evening',
    created:new Date(day+'T18:30:00').getTime(),name:'白水',kind:'water',items:[item]});
  await mount(t,Journal,{account,offline:true});
  await type(host.querySelector('input[type=date]'),day);
  await click('更多'); await click('记饮水');await tap('.fluid-log button');
  await type(active('input[type=time]'),'08:15');
  await click('保存');
  const [saved]=await recordsFor(account);
  assert.equal(saved.period,undefined);
  assert.equal(saved.created,new Date(day+'T08:15:00').getTime());
  assert.deepEqual([saved.id,saved.items[0].id,saved.items[0].served,saved.items[0].consumed],['half',item.id,500,250]);
  await click('返回');
  assert.doesNotMatch(host.querySelector('.entry').textContent,/晚上/);
});

test('each cup adds once, updates the water total, then undo removes the exact entry just created', async t => {
  const account = crypto.randomUUID();
  // Historical data can have a later local time than a backfill, even on the same day.
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const day = localDay(yesterday);
  await saveRecord({account, id:'keep', day, kind:'water', name:'白水', created:new Date(day+'T23:59:59.999').getTime(),
    items:[waterItem(350, 'zh')]});
  await mount(t, Journal, { account, offline:true });
  await type(host.querySelector('input[type=date]'), day);
  await click('更多'); await click('记饮水');
  assert.match(active('.water-overview').textContent, new RegExp(day));
  for (const ml of [250,500,550,1500]) {
    await tap('[data-volume="' + ml + '"]');
    await until(() => active('.water-undo'));
    const records = await recordsFor(account);
    assert.equal(records.length, 2);
    assert.ok(records.every(row=>row.day===day));
    assert.equal(summarize(records).fluid.value,350+ml);
    await tap('.water-undo');
    assert.deepEqual((await recordsFor(account)).map(r=>r.id),['keep']);
    assert.equal(active('.water-undo'), undefined);
  }
});

test('back dismisses an open goal or custom amount first without writing water', async t => {
  const account = await openLog(t);
  assert.equal(button('拍照估水量'),undefined);
  for (const title of ['设置目标','自定水量','对照照片']) {
    await click(title);
    await type(active('.water-panel input[type=number]'),'900');
    await click('返回');
    assert.ok(active('.water-page'));
    assert.ok(!active('.water-panel'));
  }
  await click('返回');
  assert.ok(!active('.water-page'));
  assert.deepEqual(await recordsFor(account),[]);
  assert.equal((await getLocal(account,'settings'))?.waterGoal,undefined);
});

test('a saved water goal and custom size survive back, quick add, edit and independent undo', async t => {
  const account=await openLog(t);
  await click('设置目标');
  const goal=active('input[name="waterGoal"]');
  await type(goal, '-1');
  assert.ok(button('保存目标').disabled);
  await type(goal,'1000');
  await click('保存目标');
  assert.equal((await getLocal(account,'settings')).waterGoal,1000);
  await click('自定水量');
  const ml=active('input[name="waterVolume"]');
  for (const invalid of ['','0','-1','0.001','5001']) {
    await type(ml,invalid);
    assert.ok(button('添加').disabled, 'Invalid water amount ' + invalid);
  }
  await type(ml,'375');
  await tap('input[type="checkbox"]');
  await click('添加');
  await until(() => !active('input[name="waterVolume"]') && active('.vessel-custom:enabled'));
  assert.equal((await getLocal(account,'settings')).customWater,375);
  assert.match(active('.water-overview').textContent,/38%/);
  await click('返回');
  await click('更多'); await click('记饮水');
  await tap('.vessel-custom');
  assert.equal(summarize(await recordsFor(account)).fluid.value,750);
  await tap('.water-undo');
  const [before]=await recordsFor(account);
  await tap('.fluid-log button');
  await type(active('input[name="waterVolume"]'),'425');
  await click('保存');
  const [after]=await recordsFor(account);
  assert.equal(after.id,before.id);
  assert.equal(after.items[0].id,before.items[0].id);
  assert.equal(after.items[0].consumed,425);
  assert.notEqual(after.revision,before.revision);
  await click('返回');
  assert.match(host.querySelector('.entry-value').textContent,/425 mL/);
});

test('an incomplete drink stays unknown and pending drinks stay outside the water log', async t => {
  const account=crypto.randomUUID();
  const drink={kind:'drink',name:'咖啡',servingFraction:.5,consumed:null,nutrition:{kcal:80}};
  const row={account,id:'coffee',day:localDay(),created:Date.now(),name:drink.name,kind:'drink',items:[drink]};
  await saveRecord(row);
  await saveRecord({...row,id:'later',name:'待喝果汁',pending:true});
  await openLog(t,account);
  assert.match(active('.water-overview').textContent,/水量未知/);
  assert.match(active('.fluid-log').textContent,/咖啡.*水量未知/);
  assert.doesNotMatch(active('.fluid-log').textContent,/待喝果汁/);
  await tap('[data-volume="250"]');
  assert.match(active('.water-overview').textContent,/250/);
  assert.match(active('.water-overview').textContent,/已知/);
});

test('saving a custom shortcut can fail after the drink was saved without submitting it twice', async t => {
  const added=[];
  await mount(t, WaterLog, { records:[],day:localDay(),settings:{},config:{},
    onAdd:async volume=>{added.push(volume);return {id:'new',updatedAt:Date.now()};},
    onSettings:async()=>{throw Error('offline');} });
  await click('自定水量');
  await type(active('input[name="waterVolume"]'),'300');
  await tap('input[type="checkbox"]');
  await click('添加');
  assert.deepEqual(added,[300]);
  assert.match(active('[role="alert"]').textContent,/已记录.*常用/);
  assert.ok(!button('添加'));
});

test('a different water revision with a tied timestamp cannot be undone as the just-added glass', async t=>{
  const changed={id:'same',kind:'water',revision:'other-device',updatedAt:600,created:500,items:[waterItem(425,'zh')]};
  await mount(t,WaterLog,{records:[changed],day:localDay(),settings:{},config:{},
    onAdd:async()=>({id:'same',revision:'our-tap',updatedAt:600,created:500}),
    onUndo:()=>assert.fail('undo targeted an edited entry')});
  await tap('.water-vessels button');
  assert.ok(!button('撤销'));
  assert.match(active('.water-overview').textContent,/425/);
});

test('backfilling 250 mL at an earlier clock time must not delete an older 350 mL log', async t => {
  const account=crypto.randomUUID();
  const earlier=new Date();
  earlier.setDate(earlier.getDate()-2);
  const day=localDay(earlier);
  await saveRecord({account,id:'old',day,created:new Date(day+'T23:59:59.999').getTime(),
    name:'白水',kind:'water',items:[waterItem(350,'zh')]});
  await mount(t, Journal, {account,offline:true});
  await type(host.querySelector('input[type=date]'),day);
  await click('更多'); await click('记饮水');
  await tap('.water-vessels button');
  await click('撤销');
  const left = await recordsFor(account);
  assert.equal(summarize(left).fluid.value,350);
  assert.equal(left[0].id,'old');
});
