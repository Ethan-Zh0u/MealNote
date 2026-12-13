import test from 'node:test';
import assert from 'node:assert/strict';
import { act, mount, host, Journal, PendingDrink, day, click, type, button, window, until } from './fixtures/ui.js';
import { recordsFor, localDay, saveRecord } from '../src/local.js';
import { intake } from '../shared/nutrition.js';

async function setup(t, item, confirm) {
  const record = { id:'pending', kind:'drink', created:Date.now(), name:'牛奶', day, pending:true, remindAt:Date.now()+120000,
    items:[{ id:'milk', name:'牛奶', kind:'drink', consumed:null, ...item }] };
  const saved=[];
  await mount(t,PendingDrink,{ record, confirm:confirm ?? (async r=>saved.push(r)), close:()=>{}, ask:()=>{} });
  return saved;
}
const field = name => host.querySelector('input[name="'+name+'"]');

test('half a known cup previews its calories before the pending entry is confirmed',async t=>{
  const saved=await setup(t,{served:300,nutrition:{kcal:180,protein:9}});
  assert.ok(button('保存饮用量').disabled);
  await click('半杯');
  assert.equal(field('drank').value,'150');
  assert.match(host.textContent,/90 千卡/);
  await click('保存饮用量');
  assert.equal(saved.length,1);
  assert.equal(saved[0].pending,false);
  assert.equal(saved[0].remindAt,null);
  assert.equal(saved[0].items[0].id,'milk');
  assert.equal(intake(saved[0].items[0]).kcal,90);
});

test('a per-100 label without a cup size cannot log an unmeasured fraction',async t=>{
  const saved=await setup(t,{served:null,label:{basis:'mL',values:{kcal:60}}});
  assert.ok(!button('半杯') || button('半杯').disabled);
  assert.ok(button('保存饮用量').disabled);
  await type(field('drank'),'200');
  assert.match(host.textContent,/120 千卡/);
  await click('保存饮用量');
  assert.equal(saved[0].items[0].consumed,200);
  assert.equal(intake(saved[0].items[0]).kcal,120);
});

test('manual mL invalidates the preset and keeps the cup reference until explicitly changed',async t=>{
  const saved=await setup(t,{served:300,nutrition:{kcal:180}});
  await click('半杯');
  await type(field('drank'),'0');
  assert.ok(button('保存饮用量').disabled);
  await type(field('drank'),'350');
  assert.ok(button('保存饮用量').disabled);
  assert.equal(button('半杯').getAttribute('aria-pressed'),'false');
  await type(field('drank'),'180');
  await click('保存饮用量');
  assert.equal(saved[0].items[0].served,300);
  assert.equal(saved[0].items[0].consumed,180);
  assert.equal(intake(saved[0].items[0]).kcal,108);
});

test('clearing the full cup invalidates half a cup instead of falling back to an older typed amount', async t=>{
  await setup(t,{served:null,label:{basis:'mL',values:{kcal:60}}});
  await type(field('drank'),'100');
  await type(field('cupVolume'),'300');
  await click('半杯');
  assert.equal(field('drank').value,'150');
  await type(field('cupVolume'),'');
  assert.equal(field('drank').value,'');
  assert.ok(button('保存饮用量').disabled);
  await type(field('cupVolume'),'240');
  assert.equal(field('drank').value,'120');
});

test('the pending notification leaves with the drink and the final amount is visible on the same day',async t=>{
  const account=crypto.randomUUID();
  await mount(t,Journal,{account,offline:true});
  await click('记饮品');await click('拿铁');await click('稍后确认饮用量');
  await until(()=>host.querySelector('.pending-row'));
  assert.match(host.querySelector('.day-view').textContent,/通知推送暂未开启/);
  await act(async()=>host.querySelector('.pending-row').click());
  await click('半杯');await click('保存饮用量');
  await until(()=>host.querySelector('.entry'));
  assert.ok(!host.querySelector('.pending-row'));
  assert.doesNotMatch(host.querySelector('.day-view').textContent,/待确认饮品|通知推送/);
  assert.match(host.querySelector('.entry-text').textContent,/175 mL/);
});

for (const [kind,remove] of [['pending','删除待确认饮品'],['drink','删除这笔记录'],['water','删除这笔白水']])
test('stale deletion explains the conflict on the open '+kind+' screen and refreshes on return',async t=>{
  const account=crypto.randomUUID(),now=Date.now();
  const before={account,created:now,day:localDay(),name:'原记录',kind:kind==='water'?'water':'drink',id:'local',revision:'first',
    pending:kind==='pending',items:[{id:'cup',name:'原记录',kind:kind==='water'?'water':'drink',served:250,consumed:kind==='pending'?null:250,nutrition:{kcal:0}}]};
  await saveRecord(before);
  const original=window.confirm;
  t.after(()=>{window.confirm=original;});
  window.confirm=()=>true;
  await mount(t,Journal,{account,offline:true});
  await until(()=>host.querySelector('.pending-row,.entry'));
  await act(async()=>host.querySelector('.pending-row,.entry').click());
  if (kind==='drink') await click('修改历史与餐食工具');
  await saveRecord({...before,revision:'second',updatedAt:now+100,name:'最新记录'});
  await click(remove);
  const active=host.querySelector('[data-journal-page]:not([hidden])');
  assert.match(active.querySelector('[role=alert]')?.textContent??'',/记录有变动/);
  assert.deepEqual((await recordsFor(account)).map(item=>item.revision),['second']);
  await click('返回');
  await until(()=>host.querySelector('.pending-row,.entry')?.textContent.includes('最新记录'));
});

test('a pending drink from last night can be settled today without switching or counting it today',async t=>{
  const account=crypto.randomUUID();
  const lastNight=new Date();lastNight.setDate(lastNight.getDate()-1);
  const yesterday=localDay(lastNight);
  for (let i=0;i<3;i++) {
    await saveRecord({account,day:yesterday,created:lastNight.getTime()+i,name:'牛奶'+i,id:'drink'+i,kind:'drink',pending:true,
      items:[{id:'milk'+i,kind:'drink',name:'牛奶'+i,served:200,consumed:null,nutrition:{kcal:120}}]});
  }
  await mount(t,Journal,{account,offline:true});
  assert.ok(host.querySelector('.pending-strip'));
  assert.equal(host.querySelectorAll('.pending-strip .pending-row').length,2);
  await click('更多待确认饮品 · 1');
  const oldest=[...host.querySelectorAll('.pending-row')].find(el=>el.textContent.includes('牛奶0'));
  assert.ok(oldest.querySelector('time'));
  await act(async()=>oldest.click());
  assert.match(host.querySelector('.detail-head').textContent,new RegExp(yesterday));
  await click('半杯');await click('保存饮用量');
  await until(()=>!button('保存饮用量'));
  const logged=(await recordsFor(account)).filter(item=>!item.pending);
  assert.deepEqual(logged.map(row=>[row.id,row.day,row.items[0].consumed]),[['drink0',yesterday,100]]);
  assert.equal(host.querySelector('input[type=date]').value,localDay());
  assert.equal(host.querySelector('.entry'),null);
  assert.match(host.querySelector('.day-view [role=status]').textContent,new RegExp(yesterday));
  await type(host.querySelector('input[type=date]'),yesterday);
  assert.equal(host.querySelector('.entry-value').textContent,'60 千卡');
});

test('a drink reminder waits for the initial cloud sync and opens the original row on its actual date',async t=>{
  const account=crypto.randomUUID();
  const now=new Date();
  now.setDate(now.getDate()-1);
  const yesterday=localDay(now);
  const remote={id:'other-device',kind:'drink',name:'拿铁',day:yesterday,created:now.getTime(),updatedAt:now.getTime(),pending:true,
    items:[{id:'cup',kind:'drink',name:'拿铁',served:350,consumed:null,nutrition:{kcal:140}}]};
  let release, syncs=0;
  globalThis.fetch=async url=>{
    if(url==='/api/sync'){
      syncs++;
      return new Promise(resolve=>{release=()=>resolve(Response.json({records:[remote],settings:{},deleted:[]}));});
    }
    return Response.json({});
  };
  window.history.replaceState(null,'','/?day=2025-02-30&drink=other-device');
  await mount(t,Journal,{account});
  await until(()=>release);
  assert.equal(window.location.search,'');
  assert.equal(host.querySelector('input[type=date]').value,localDay());
  assert.doesNotMatch(host.textContent,/已处理|没有这杯/);
  await act(async()=>release());
  await until(()=>button('保存饮用量'));
  assert.equal(syncs,1);
  assert.equal(host.querySelector('input[type=date]').value,yesterday);
  await click('半杯');
  await click('保存饮用量');
  await until(()=>host.querySelector('.entry-value'));
  assert.equal(host.querySelector('.entry-value').textContent,'70 千卡');
  const records=await recordsFor(account);
  assert.equal(records.length,1);
  assert.equal(records[0].id,remote.id);
  assert.equal(records[0].day,yesterday);
  assert.equal(records[0].pending,false);
});
