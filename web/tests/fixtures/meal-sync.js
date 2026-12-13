import assert from 'node:assert/strict';
import { stampMeal } from '../../shared/record-sync.js';

export async function checkConcurrentMeal(request) {
  const path='/records/shared-breakfast';
  const meal={id:'shared-breakfast',day:'2026-12-07',revision:'before',updatedAt:125,
    name:'Egg, Milk',items:[{name:'Egg',id:'egg',kind:'food',consumed:100},
      {name:'Milk',id:'milk',kind:'drink',consumed:250}]};
  const edit=(id,n)=>stampMeal(meal,{...meal,revision:'change-'+id,updatedAt:300,
    items:meal.items.map(item=>item.id===id?{...item,consumed:n}:item)});
  const get=async()=> (await (await request('/sync')).json()).records.find(row=>row.id===meal.id);
  const put=record=>request(path,{method:'PUT',body:{record,updatedAt:record.updatedAt}});
  for(const day of ['2026-02-29','2026-04-31','2026-13-01']) {
    assert.equal((await put({...meal,day})).status,400,day);
  }
  assert.equal(await get(),undefined);
  const changes=[edit('egg',50),edit('milk',100)];
  const responses=await Promise.all(changes.map(put));
  assert.deepEqual(responses.map(r=>r.status),[200,200]);
  const accepted=await get();
  assert.deepEqual(accepted.items.map(i=>i.consumed),[50,100]);
  assert.ok(accepted.updatedAt>300);
  for (const change of changes) {
    const retry=await (await put(change)).json();
    assert.equal(retry.updatedAt,accepted.updatedAt);
    assert.equal(retry.refresh,true);
  }
  assert.deepEqual(await get(),accepted);
  await request(path,{method:'DELETE',body:{deletedAt:500}});
  await put({...changes[0],updatedAt:550});
  assert.equal(await get(),undefined);
}
