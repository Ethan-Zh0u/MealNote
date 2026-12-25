import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { getLocal } from '../src/local.js';
import { saveLocalSetting, syncAccount } from '../src/sync.js';
import { mergeSetting, resetChat, stampProfile } from '../shared/setting-sync.js';
import { storeSetting } from '../server/setting-store.js';
import { openSqliteAccounts } from '../server/store.js';
import { putRecipe } from '../shared/supplements.js';

const profile = (previous, patch, updatedAt) => ({
  updatedAt, value:stampProfile(previous?.value, { ...previous?.value, ...patch }, updatedAt, previous?.updatedAt),
});

test('a concurrent chat, shortcut or goal is pulled before sync finishes',async()=>{
  for(const key of ['settings','chat-day-2026-12-09']) {
    const account=crypto.randomUUID();
    const chat=key!=='settings';
    const local=await saveLocalSetting(account,key,chat?{turns:[{id:'a',date:1}]}:{waterGoal:1700});
    let cloud=chat?{value:{turns:[{id:'b',date:2}]},updatedAt:local.updatedAt}
      :profile(null,{customWater:330,tags:[{id:'tea',name:'Tea',served:300}]},local.updatedAt);
    let reads=0,writes=0;
    const apiFetch=async(url,opts)=>{
      if(url==='/sync') return {settings:reads++?{[key]:cloud}:{}};
      writes++;
      return storeSetting(key,opts.body,async()=>({updated_at:cloud.updatedAt,payload:JSON.stringify(cloud.value)}),
        async(updatedAt,raw)=>{cloud={updatedAt,value:JSON.parse(raw)};return true;});
    };
    await syncAccount(account,{apiFetch});
    assert.equal(reads,2,key);
    assert.equal(writes,1,key);
    const stored=await getLocal(account,key);
    assert.deepEqual(stored,cloud.value);
    if(chat) assert.equal(stored.turns.length,2);
    else assert.deepEqual([stored.waterGoal,stored.customWater,stored.tags[0].id],[1700,330,'tea']);
    await syncAccount(account,{apiFetch});
    assert.equal(writes,1,'no repeated uploads after convergence');
  }
});

test('a later weight edit does not replace a water goal set on the other device', () => {
  const base = profile(null,{ weight:60, waterGoal:1800 },10);
  const phone = profile(base,{ waterGoal:2100 },20);
  const laptop = profile(base,{ weight:64 },30);
  const merged = mergeSetting('settings',phone,laptop);
  assert.equal(merged.value.weight,64);
  assert.equal(merged.value.waterGoal,2100);
  assert.deepEqual(merged.value.fieldTimes,{ weight:30, waterGoal:20 });
  assert.equal(mergeSetting('settings',phone,merged),merged);
  const cleared = profile(phone,{ waterGoal:null },40);
  const changed = mergeSetting('settings',cleared,merged);
  assert.equal(changed.value.waterGoal,null);
  assert.equal(changed.value.weight,64);
});

test('shortcut and skill removals survive unrelated edits on an offline device', () => {
  const tea={ id:'tea', served:350 }, espresso={ id:'espresso', served:60 };
  const skill={ id:'custom.skill', name:'Check' };
  const base=profile(null,{ tags:[tea],skills:[skill] },10);
  const phone=profile(base,{ tags:[],skills:[] },20);
  const oldDevice=profile(base,{ tags:[espresso,tea],customWater:420 },40);
  const merged=mergeSetting('settings',phone,oldDevice);
  assert.deepEqual(merged.value.tags,[espresso]);
  assert.deepEqual(merged.value.skills,[]);
  assert.equal(merged.value.customWater,420);
  const later=profile(oldDevice,{ weight:70 },50);
  const final=mergeSetting('settings',merged,later);
  assert.deepEqual(final.value.tags,[espresso]);
  assert.deepEqual(final.value.skills,[]);
  assert.equal(final.value.weight,70);
  assert.equal(mergeSetting('settings',phone,final),final);
});

test('drinks imported without IDs survive unrelated changes and have the same identity on both devices',()=>{
  const raw={value:{tags:[{name:'茶',served:300},{name:'美式',served:400}]},updatedAt:10};
  const withGoal=profile(raw,{waterGoal:1800},15);
  const laptop=profile(raw,{weight:75},20);
  const tea=withGoal.value.tags[0];
  assert.ok(tea.id);
  assert.equal(tea.id,laptop.value.tags[0].id);
  const rename=profile(withGoal,{tags:[{...tea,name:'红茶'},withGoal.value.tags[1]]},18);
  const merged=mergeSetting('settings',rename,laptop);
  assert.deepEqual(merged.value.tags.map(drink=>drink.name),['红茶','美式']);
  assert.equal(merged.value.weight,75);
  assert.equal(merged.value.waterGoal,1800);
  assert.equal(mergeSetting('settings',raw,merged),merged);
});

test('a recipe edit moves time forward and deletion wins an equal timestamp regardless of order',async t=>{
  const base=putRecipe({},'powder',{id:'a',name:'Whey'},120);
  const edited=putRecipe(base,'powder',{id:'a',name:'Whey B'},105);
  assert.equal(edited.supplements[0].updatedAt,121);
  const store=openSqliteAccounts(':memory:');
  t.after(()=>store.close());
  const user=crypto.randomUUID();
  await store.add(user,'sample');
  for(const id of ['a','b']){
    const key='recipe-'+id;
    const upsert=value=>storeSetting(key,{updatedAt:120,value},()=>store.setting(user,key),(...args)=>store.putSetting(user,key,...args));
    const live={...base.supplements[0],id},deleted={id,kind:'powder',deleted:true,updatedAt:120};
    for (const item of id==='a' ? [live,deleted] : [deleted,live]) await upsert(item);
    assert.deepEqual((await store.sync(user)).settings[key].value,deleted);
  }
});

test('offline devices converge on one profile, with no repeated upload after a clean sync', async t => {
  const store=openSqliteAccounts(':memory:');
  t.after(()=>store.close());
  const user=crypto.randomUUID();
  await store.add(user,'sample');
  const a=crypto.randomUUID(), b=crypto.randomUUID();
  let writes=0;
  const apiFetch=async (path,options)=>{
    if (path==='/sync') return store.sync(user);
    const key=path.split('/').at(-1);
    writes++;
    const result=await storeSetting(key,options.body,()=>store.setting(user,key),(...args)=>store.putSetting(user,key,...args));
    assert.equal(result.status,200);
    return result;
  };
  const sync=account=>syncAccount(account,{apiFetch});
  await saveLocalSetting(a,'settings',{waterGoal:1800,tags:[{id:'tea',served:250}]});
  await sync(a);
  await sync(b);
  await saveLocalSetting(a,'settings',previous=>({...previous,waterGoal:2400,tags:[]}));
  await saveLocalSetting(b,'settings',previous=>({...previous,customWater:350,tags:[...previous.tags,{id:'milk',served:200}]}));
  await Promise.all([sync(a),sync(b)]);
  await sync(a);
  await sync(b);
  const left=await getLocal(a,'settings'), right=await getLocal(b,'settings');
  assert.deepEqual(left,right);
  assert.deepEqual(left.tags,[{id:'milk',served:200}]);
  assert.equal(left.waterGoal,2400);
  assert.equal(left.customWater,350);
  const total=writes;
  await Promise.all([sync(a),sync(b)]);
  assert.equal(writes,total);
});

test('an independent follow-up cannot restore the retry buttons of a completed drink',()=>{
  const saved = {id:'d',date:20,isActionLog:true,entryId:'cup'};
  const later = {id:'follow',date:30,answer:'daily total'};
  const old = {id:'d',date:10,notFoundDrink:{name:'A'}};
  const chat=turns=>({value:{turns},updatedAt:turns.at(-1).date});
  const result=mergeSetting('chat-drink',chat([old,later]),chat([saved]));
  assert.deepEqual(result.value.turns,[saved,later]);
});

test('a stale chat upload keeps the latest task and the newest 24 distinct turns', () => {
  const many=Array.from({length:24},(_,i)=>({id:String(i),date:i}));
  const current={updatedAt:300,value:{turns:many,task:null}};
  const old={updatedAt:200,value:{turns:[many[23],{id:'offline',date:24}],task:{intent:'volume'}}};
  const merged=mergeSetting('chat-day',old,current);
  assert.equal(merged.value.turns.length,24);
  assert.deepEqual(merged.value.turns.at(-1),{id:'offline',date:24});
  assert.equal(merged.value.task,null);
  assert.equal(mergeSetting('chat-day',old,merged),merged);
});

test('an offline read cannot reopen an already answered water prompt',()=>{
  const task={intent:'water_amount',sourceTurn:'question'};
  const prompt={id:'question',date:1,question:'喝了水',quickReplies:['330 mL']};
  const resolved={...prompt,completed:true,quickReplies:[]};
  const entry={id:'answer',isActionLog:true,entryId:'water',date:2};
  const later={id:'detour',date:3,question:'昨天呢？'};
  const cloud={value:{turns:[resolved,entry],task:null},updatedAt:2};
  const device={value:{turns:[prompt,later],task},updatedAt:3};
  const result=mergeSetting('chat-day',device,cloud);
  assert.equal(result.value.task,null);
  assert.deepEqual(result.value.turns,[resolved,entry,later]);
  assert.equal(mergeSetting('chat-day',device,result),result);
  const newRequest={...prompt,id:'new',date:5};
  const next=mergeSetting('chat-day',{updatedAt:5,value:{turns:[prompt,newRequest],task:{...task,sourceTurn:'new'}}},result);
  assert.equal(next.value.task.sourceTurn,'new');
  assert.deepEqual(next.value.turns[0],resolved);
});

test('contention and an oversize merged chat never report a successful overwrite', async () => {
  const current={updated_at:12,payload:JSON.stringify({turns:[{id:'a',answer:'a'.repeat(260000)}]})};
  const req=answer=>({updatedAt:14,value:{turns:[{id:'b',answer}]}});
  const conflict=await storeSetting('chat-day',req('ok'),()=>current,()=>false);
  assert.equal(conflict.status,409);
  const oversized=await storeSetting('chat-day',req('b'.repeat(260000)),()=>current,()=>assert.fail('no write'));
  assert.equal(oversized.status,413);
});

test('a future setting key never reports a failed conditional write as successful', async () => {
  const stored = { updated_at: 12, payload: JSON.stringify({ value: 'cloud' }) };
  const failed = await storeSetting('future-option', { updatedAt: 14, value: 'local' }, () => stored, () => false);
  assert.equal(failed.status, 409);

  const stale = await storeSetting('future-option', { updatedAt: 12, value: 'local' }, () => stored, () => {
    throw new Error('a stale value must not write');
  });
  assert.equal(stale.status, 200);
  assert.equal(stale.refresh, true);
});

test('resetting visible replies from a fast clock preserves unseen messages and stores no reply text', () => {
  const key = 'chat-day-2026-12-01';
  const known = { id:'seen', date:80, question:'old question', answer:'old answer' };
  const legacy = { date:90, answer:'old export' };
  const independent = { id:'new', date:30, answer:'another device' };
  const reset = { updatedAt:20, value:resetChat({turns:[known,legacy]},20) };
  assert.deepEqual(reset.value.clearedAhead,[{id:'seen',date:80},{id:null,date:90}]);
  const delayed = { updatedAt:40, value:{turns:[known,legacy,independent],task:{sourceTurn:'seen'}} };
  for (const [a,b] of [[reset,delayed],[delayed,reset]]) {
    const merged = mergeSetting(key,a,b);
    assert.deepEqual(merged.value.turns,[independent]);
    assert.equal(merged.value.task,null);
    assert.equal(mergeSetting(key,delayed,merged),merged);
    assert.deepEqual(resetChat(merged.value,100),{turns:[],task:null,clearedAt:100});
  }
});

test('a new day chat ignores pre-reset turns but keeps an independent later message', () => {
  const key = 'chat-day-2026-12-01';
  const prior = { id:'before', date:10 };
  const reply = { id:'after', date:25 };
  const remote = { id:'remote', date:28 };
  const reset = { updatedAt:20, value:{ turns:[], clearedAt:20, task:null } };
  const renewed = { updatedAt:25, value:{ turns:[reply], clearedAt:20, task:null } };
  const delayed = { updatedAt:30, value:{ turns:[prior,remote], task:{ intent:'water_amount', sourceTurn:'before' } } };
  for (const [a,b] of [[renewed,delayed],[delayed,renewed]]) {
    const combined = mergeSetting(key,a,b);
    assert.deepEqual(combined.value.turns,[reply,remote]);
    assert.equal(combined.value.task,null);
    assert.equal(combined.value.clearedAt,20);
    assert.equal(mergeSetting(key,delayed,combined),combined);
  }
  assert.deepEqual(mergeSetting(key,reset,{updatedAt:17,value:{turns:[prior]}}).value,reset.value);
  assert.deepEqual(mergeSetting(key,reset,delayed).value.turns,[remote]);
});
