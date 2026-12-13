import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { writeEntry, mergeSyncState, syncAccount } from '../src/sync.js';
import { recordsFor, saveRecord } from '../src/local.js';
import { revisedRecord } from '../shared/journal-context.js';
import { summarize } from '../shared/nutrition.js';
import { stampMeal, mergeMeal } from '../shared/record-sync.js';

const base = {
  day:'2026-12-12', id:'breakfast', name:'鸡蛋、牛奶', revision:'original', kind:'both',
  created:100, updatedAt:100, note:'before',items:[
    {id:'egg',name:'鸡蛋',kind:'food',served:100,consumed:100,nutrition:{kcal:160}},
    {id:'milk',name:'牛奶',kind:'drink',served:250,consumed:250,nutrition:{kcal:150}},
  ],
};
async function edit(index,amount,patch={},row=base) {
  const account=crypto.randomUUID();
  await saveRecord({...row,account});
  const next=revisedRecord(row,{...row.items[index],consumed:amount});
  return writeEntry(account,{...next,...patch},row);
}
const merge = (a,b)=>mergeSyncState({account:a.account,localRecords:[a],remote:{records:[b]}});

test('independent portions, note and meal time converge in every arrival order and stay stable on retry',()=>{
  const meal={...base,items:[...base.items,{id:'water',name:'白水',kind:'water',served:500,consumed:500}]};
  const orders=values=>values.length ? values.flatMap((value,i)=>
    orders(values.filter((_,j)=>j!==i)).map(rest=>[value,...rest])) : [[]];
  const patches=meal.items.map((_,index)=>({items:meal.items.map((item,i)=>
    i===index ? {...item,consumed:item.consumed/2} : item)}));
  patches.push({note:'after'},{period:'midday'});
  for(const tied of [false,true]) {
    const edits=patches.map((patch,i)=>stampMeal(meal,{
      ...meal,...patch,revision:'edit-'+i,updatedAt:tied ? 200 : 200+i,
    }));
    for (const order of orders(edits)) {
      const merged=order.reduce((saved,edit)=>mergeMeal(edit,saved));
      assert.deepEqual(merged.items.map(item=>item.consumed),[50,125,250]);
      assert.equal(merged.note,'after');
      assert.equal(merged.period,'midday');
      const totals=summarize([merged]);
      assert.deepEqual([totals.fluid.value,totals.kcal.value],[375,155]);
      for (const edit of edits) assert.equal(mergeMeal(edit,merged).revision,merged.revision);
    }
  }
});

test('two confirmations of one prompt cannot replace a later edit to the accepted meal',()=>{
  const id='ask-'+crypto.randomUUID();
  const first=stampMeal(null,{...base,id,revision:'first'});
  const edited=stampMeal(first,{...first,revision:'corrected',updatedAt:230,
    items:first.items.map(i=>i.id==='milk'?{...i,consumed:120}:i)});
  const copy=stampMeal(null,{...base,id,revision:'another-first-save',updatedAt:300,
    items:base.items.map(i=>({...i,id:crypto.randomUUID()}))});
  assert.equal(mergeMeal(copy,edited),edited);
  const plan=merge(copy,edited);
  assert.equal(plan.recordsToSave[0].revision,'corrected');
  assert.equal(plan.recordsToUpload.length,0);
  assert.deepEqual(plan.mergedRecords[0].items.map(i=>i.consumed),[100,120]);
  assert.equal(merge(edited,first).recordsToUpload[0].revision,'corrected');
});

test('two devices edit different items of the same legacy breakfast and keep the original record ID',async()=>{
  const a=await edit(0,50,{note:'after'});
  const b=await edit(1,100);
  const plan=merge(a,b);
  const [meal]=plan.mergedRecords;
  assert.deepEqual(meal.items.map(item=>item.consumed),[50,100]);
  assert.equal(meal.id,base.id);
  assert.equal(meal.note,'after');
  assert.equal(meal.portionHistory.length,2);
  assert.equal(summarize([meal]).kcal.value,140);
  assert.deepEqual(plan.recordsToSave,[meal]);
  assert.deepEqual(plan.recordsToUpload,[meal]);
  assert.ok(meal.updatedAt>Math.max(a.updatedAt,b.updatedAt));
  assert.notEqual(meal.revision,a.revision);
  assert.notEqual(meal.revision,b.revision);
  assert.deepEqual(merge(b,a).mergedRecords[0].items,meal.items);
  for (const device of [a,b,meal]) {
    assert.deepEqual(merge(device,meal).recordsToUpload,[]);
    assert.equal(merge(device,meal).mergedRecords[0].revision,meal.revision);
  }
});

test('a second offline edit and a simultaneous append keep every item and the custom name',async()=>{
  const a=await edit(0,75,{name:'周六早餐'});
  const later=await edit(0,50,{},a);
  const b=await edit(1,100,{items:[base.items[0],{...base.items[1],consumed:100},
    {...base.items[0],id:'extra',name:'面包'}],name:'鸡蛋、牛奶、面包'});
  const saved=merge(later,b).mergedRecords[0];
  assert.deepEqual(saved.items.map(i=>i.consumed),[50,100,100]);
  assert.equal(saved.name,'周六早餐');
});

test('a removed line cannot be revived by a later unrelated change',async()=>{
  const a=await edit(0,0,{items:[base.items[1]],name:'牛奶',kind:'drink'});
  const b=await edit(1,100);
  const saved=merge(b,a).mergedRecords[0];
  assert.deepEqual(saved.items.map(i=>[i.id,i.consumed]),[['milk',100]]);
  assert.equal(saved.name,'牛奶');
  assert.equal(saved.kind,'drink');
  assert.deepEqual(merge(b,saved).recordsToUpload,[]);
});

test('the losing portion of simultaneous edits is available for recovery but never counted twice',async()=>{
  const a=await edit(0,50);
  const b=await edit(0,75);
  const saved=merge(a,b).mergedRecords[0];
  assert.equal(saved.items.length,2);
  const winner=saved.items[0].consumed;
  assert.equal(saved.itemSync.lines.egg.alternative.consumed,125-winner);
  assert.equal(summarize([saved]).kcal.value,150+winner*1.6);
  assert.equal(merge(a,saved).recordsToUpload.length,0);
  const corrected=await edit(0,30,{},saved);
  assert.equal(corrected.itemSync.lines.egg.alternative,undefined);
  assert.deepEqual(merge(corrected,saved).mergedRecords[0].items,corrected.items);
});

test('a replay after a server-side deletion cannot recreate a versioned meal',async()=>{
  const local=await edit(0,50);
  const plan=mergeSyncState({account:local.account,localRecords:[local],
    remote:{deleted:[{id:local.id,deletedAt:local.updatedAt-1}]}});
  assert.deepEqual(plan.recordsToUpload,[]);
  assert.deepEqual(plan.recordIdsToDelete,[local.id]);
});

test('a later offline change to milk cannot reverse or discard an accepted conflict on the egg',()=>{
  const change=(row,index,n,key,at)=>stampMeal(row,{...row,revision:key,updatedAt:at,
    items:row.items.map((item,i)=>i===index?{...item,consumed:n}:item)});
  const left=change(base,0,50,'left',200);
  const right=change(base,0,75,'right',200);
  const accepted=merge(left,right).mergedRecords[0];
  assert.equal(accepted.items[0].consumed,75);
  for (const original of [left,right]) {
    const offline=change(original,1,100,'milk-'+original.revision,300);
    const latest=merge(offline,accepted).mergedRecords[0];
    assert.deepEqual(latest.items.map(i=>i.consumed),[75,100]);
    assert.equal(latest.itemSync.lines.egg.alternative?.consumed,50);
    assert.deepEqual(merge(offline,latest).recordsToUpload,[]);
    assert.deepEqual(merge(accepted,latest).recordsToUpload,[]);
    const corrected=change(latest,0,40,'corrected',400);
    assert.equal(merge(corrected,accepted).mergedRecords[0].itemSync.lines.egg.alternative,undefined);
  }
});

test('after the first merge both devices download one meal and no further uploads are needed',async()=>{
  const a=await edit(0,50);
  const b=await edit(1,100);
  let server=b;
  let uploads=0;
  const apiFetch=async(path,options)=>{
    if(path==='/sync')return {records:[JSON.parse(JSON.stringify(server))]};
    uploads++;
    server=options.body.record;
    return {ok:true,updatedAt:server.updatedAt};
  };
  for (const {account} of [a,b,a,b]) {
    await syncAccount(account,{apiFetch});
    const records=await recordsFor(account);
    assert.equal(records.length,1);
    assert.equal(records[0].account,account);
    assert.deepEqual(records[0].items.map(i=>i.consumed),[50,100]);
  }
  assert.equal(uploads,1);
});

test('an upload raced by a second device refreshes the accepted result before reporting success',async()=>{
  const a=await edit(0,50);
  const b=await edit(1,100);
  let server,reads=0,writes=0;
  const apiFetch=async(path,options)=>{
    if(path==='/sync') {
      reads++;
      return {records:server?[server]:[]};
    }
    writes++;
    server=merge(options.body.record,b).mergedRecords[0];
    return {ok:true,updatedAt:server.updatedAt,refresh:true};
  };
  const {records}=await syncAccount(a.account,{apiFetch});
  assert.deepEqual(records[0].items.map(i=>i.consumed),[50,100]);
  assert.equal(records[0].revision,server.revision);
  assert.equal(reads,2);
  assert.equal(writes,1);
});

test('a repeated conflict is bounded and never reported as a successful sync',async()=>{
  const a=await edit(0,50);
  let retries=0;
  const apiFetch=async path=>{
    if (path==='/sync') return { records:[] };
    retries++;
    return {ok:true,refresh:true};
  };
  await assert.rejects(syncAccount(a.account,{apiFetch}));
  assert.equal(retries,2);
  assert.deepEqual(await recordsFor(a.account),[a]);
});

test('full local photos survive a portion merge unless the other device changed the pictures',()=>{
  const photos=[{data:'local-original'}];
  const a={...base,photos};
  const b={...base,photos:[{data:'thumbnail'}]};
  const change=(row,n,patch)=>stampMeal(row,{...row,revision:'rev-'+n,updatedAt:200+n,
    items:row.items.map((item,i)=>i===n?{...item,consumed:50}:item),...patch});
  const local=change(a,0);
  const remote=change(b,1);
  assert.deepEqual(merge(local,remote).mergedRecords[0].photos,photos);
  assert.deepEqual(merge(stampMeal(null,a),remote).mergedRecords[0].photos,photos);
  assert.deepEqual(merge(local,change(b,1,{photos:[]})).mergedRecords[0].photos,[]);
});

test('a confirmed deletion supersedes legacy offline data, a rejected older delete is retired',async()=>{
  const accepted=mergeSyncState({account:'qa',localRecords:[base],remote:{deleted:[{id:base.id,deletedAt:90}]}});
  assert.deepEqual(accepted.recordIdsToDelete,[base.id]);
  assert.equal(accepted.recordsToUpload.length,0);
  const remote=await edit(0,50);
  const rejected=mergeSyncState({account:'qa',localDeleted:{[base.id]:99},remote:{records:[remote]}});
  assert.deepEqual(rejected.deletesToUpload,[]);
  assert.deepEqual(rejected.nextDeleted,{});
  assert.equal(rejected.recordsToSave[0].revision,remote.revision);
});
