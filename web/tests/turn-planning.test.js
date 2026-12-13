import assert from 'node:assert/strict';
import test from 'node:test';
import { planLocalTurn } from '../src/planTurn.js';
import { quickLog } from '../shared/quick-log.js';
import { journalContext, resolveOperations } from '../shared/journal-context.js';
import { intake, summarize } from '../shared/nutrition.js';
import { revisePreview } from '../shared/conversation.js';

const day='2026-12-13', yesterday='2026-12-12';
const base={day,todayDay:day,view:'day',settings:{},lang:'zh'};
function saved(id,q,date,period) {
  const {items}=quickLog(q,base);
  return {id,day:date,created:new Date(date+'T11:00:00').getTime(),items,period};
}
const breakfast=saved('breakfast','两个鸡蛋和一杯拿铁',day,'morning');
const late=saved('night','一杯拿铁',yesterday,'evening');
const early=saved('early','一杯拿铁',yesterday,'morning');
const context={...base,rows:[breakfast],allRecords:[breakfast,early,late]};
const last={isActionLog:true,entryId:late.id};
const plan=(q,options={})=>planLocalTurn(q,{...context,...options});

test('a pending volume keeps its companion edits and original day even when similar foods are saved',()=>{
  for (const mix of [
    {index:1,items:quickLog('两个水煮蛋',base).items},
    {index:1,others:[{action:{type:'log',kind:'food',description:'两个水煮蛋'}}]},
    {index:1,others:[{action:{type:'log',kind:'food',description:'两个水煮蛋'},estimate:{
      items:[{kind:'food',name:'水煮蛋（2 个）',served:100,nutrition:{kcal:146},estimateTier:'verified'}],
      sources:[{url:'https://example.org/eggs',title:'Label'}],
    }}]},
  ]) {
    const task={intent:'water_amount',day:yesterday,period:'midday',mix};
    const edit=plan('Actually, only one egg was mine.',{task,last:{isActionLog:true,entryId:breakfast.id}});
    assert.equal(edit.correction,undefined);
    assert.equal(edit.answer?.task?.mix.items[0].consumed,50);
    assert.equal(edit.answer.task.day,yesterday);
    const next=plan('The glass was 400 ml, I left a quarter of it.',{task:edit.answer.task});
    assert.equal(next.proposal?.period,'midday');
    assert.equal(next.proposal.day,yesterday);
    assert.deepEqual(next.proposal.items.map(i=>[i.served,i.consumed]),[[50,50],[400,300]]);
    if (mix.others?.[0].estimate) {
      assert.equal(intake(next.proposal.items[0]).kcal,73);
      assert.deepEqual(next.proposal.items[0].sources,mix.others[0].estimate.sources);
    }
    assert.equal(breakfast.items[0].consumed,100);
  }
});

test('a retracted saved item is tied to the open meal or last receipt and never inferred from an arbitrary row',()=>{
  for(const q of ['其实我没喝拿铁','我没有喝这杯','把拿铁删掉','刚才那杯我没喝']) {
    assert.equal(plan(q).proposal,undefined,q);
    assert.equal(plan(q,{current:breakfast}).proposal?.type,'remove_item',q);
    const one=plan(q,{last}).proposal;
    assert.equal(one?.type,'delete_entry',q);
    assert.equal(one?.target.row.id,late.id,q);
  }
  for(const q of ['别删除拿铁','如果没喝拿铁','我没喝完拿铁','我没喝拿铁吗？','我没吃拿铁','我没喝拿铁还喝了美式','不要记录拿铁','昨天的拿铁不要了']) {
    const t=plan(q,{current:breakfast});
    assert.ok(!t.proposal&&!t.correction,q);
  }
  assert.equal(plan('刚才那杯我没喝',{last,allRecords:[breakfast]}).proposal,undefined);
  assert.equal(plan('删除刚才那条记录',{last:{...last,entryRevision:'different'}}).proposal,undefined);
});

test('an abbreviated correction after a product total stays within that day and asks about duplicates',()=>{
  const answer=plan('昨天的拿铁有多少卡？').answer;
  assert.equal(answer.dayRead.product,'拿铁');
  assert.deepEqual(plan('那杯改成半杯',{last:answer}).choices?.map(choice=>choice.target.row.id),[late.id,early.id]);
  const recent=plan('昨晚的拿铁有多少咖啡因？').answer;
  const change=plan('改成半杯',{last:recent}).correction;
  assert.deepEqual([change?.target.row.id,change?.items[0].consumed],[late.id,175]);
  const now=plan('今天的拿铁有多少卡？').answer;
  const eggs=plan('那鸡蛋呢？',{last:now}).answer;
  assert.match(eggs?.answer??'',/水煮蛋.*143 千卡/);
  assert.equal(plan('改成一个',{last:eggs}).correction?.items[0].consumed,50);
  assert.ok(!plan('改成半杯',{last:eggs}).correction);
  assert.ok(!plan('昨天的拿铁喝了多少克？').answer?.dayRead);
});

test('stated capacity and actual amount apply to the same cup once, including in a mixed meal',()=>{
  const preview={...breakfast,type:'log'};
  for(const q of ['拿铁是400毫升，喝了200毫升','拿铁一共400ml，还剩200ml','400，不过只喝了一半。','这杯一共400，喝了200']) {
    const edit=plan(q,{preview}).correction;
    assert.equal(edit?.before.id,breakfast.items[1].id,q);
    const item=edit.items[0];
    assert.deepEqual([item.served,item.consumed,intake(item).caffeine],[400,200,75],q);
  }
  for(const q of ['拿铁是400毫升，喝了500毫升','拿铁是400毫升，还剩500毫升','如果是400毫升，喝了一半','这杯400毫升，我喝了200毫升吗？']) {
    assert.ok(!plan(q,{preview}).correction,q);
  }
});

test('milk, sweetness and shots can target one recipe in a mixed meal without replacing the drink',()=>{
  let preview={...breakfast,type:'log'};
  for (const q of ['拿铁换成燕麦奶','这杯改成半糖','拿铁加一份浓缩','我只喝了半杯']) {
    const change=plan(q,{preview}).correction;
    assert.equal(change?.before.id,breakfast.items[1].id,q);
    preview=revisePreview(preview,change,q);
    assert.deepEqual(preview.items[0],breakfast.items[0]);
  }
  const item=preview.items[1];
  assert.deepEqual([item.name,item.milk,item.sugarSetting,item.shots,item.consumed,intake(item).caffeine],
    ['拿铁','Oat milk','Half sugar',3,175,112.5]);
  const change=plan('昨晚的拿铁是三份浓缩').correction;
  assert.equal(change?.target.row.id,late.id);
  assert.equal(intake(change.items[0]).caffeine,225);
  assert.equal(plan('用的是燕麦奶',{last}).correction?.target.row.id,late.id);
});

test('drink edits ask which coffee, and do not guess on a question, a label or an unrelated row',()=>{
  const preview=quickLog('一杯拿铁和一杯美式',base);
  assert.equal(plan('改成半糖',{preview}).choices?.length,2);
  const named=plan('拿铁用的是燕麦奶',{preview}).correction;
  assert.equal(named?.before.id,preview.items[0].id);
  for (const q of ['如果拿铁改成半糖','拿铁改成燕麦奶会怎样？','不要把拿铁改成半糖','改成半糖']) {
    assert.ok(!plan(q,q==='改成半糖' ? {} : {preview}).correction,q);
  }
  const labeled={...preview.items[0],label:{basis:'mL',values:{kcal:65}}};
  assert.ok(!plan('拿铁改成半糖',{preview:{...preview,items:[labeled]}}).correction);
});

test('an individual meal or period read cannot disclose unrelated diary facts to the answer model',()=>{
  const morning=saved('morning','一杯牛奶',yesterday,'morning');
  const allRecords=[breakfast,late,morning];
  const facts=(question,last)=>journalContext({...context,records:[breakfast],allRecords,question,last}).facts;
  const previous=plan('昨晚吃了什么？').answer;
  for (const direct of [facts('那餐的蛋白质主要来自什么？有多少？',previous),
    facts('昨晚的饮品提供了哪些营养？'),facts('刚才那杯里面有哪些营养？',last)]) {
    assert.doesNotMatch(JSON.stringify(direct),/全脂牛奶|水煮蛋|recent-7d|today-totals|day-totals/);
    assert.match(direct.find(f=>f.id==='focus-totals')?.text??'',/kcal: 140 /);
    assert.match(direct.find(f=>f.id==='journal-day').text,/2026-12-12/);
  }
  const dayQuestion=facts('昨晚的拿铁占全天热量的多少？');
  assert.ok(dayQuestion.some(f=>f.id==='day-totals'));
  assert.match(JSON.stringify(dayQuestion),/全脂牛奶/);
  const advice=facts('晚上应该怎么搭配晚餐？');
  assert.ok(advice.some(f=>f.id==='day-totals'));
});

test('spoken corrections can identify a single cup without turning the rest of a meal into a new log',()=>{
  const preview={...breakfast,type:'log'};
  for (const q of ['刚才不是拿铁，是美式','那杯换成美式','刚才那杯不是拿铁，是美式','说错了，是美式']) {
    const change=plan(q,{preview}).correction;
    assert.equal(change?.before.id,breakfast.items[1].id,q);
    assert.equal(change.items[0].name,'美式咖啡');
  }
  for (const [q,amount] of [['我没有喝完，只喝了100毫升',100],['实际只喝了八成',280],
    ['我只喝了两成',70],['我刚才说错了，是二百毫升',200],['其实就喝了一百毫升',100]]) {
    const change=plan(q,{preview}).correction;
    assert.equal(change?.items[0].consumed,amount,q);
    assert.equal(change.before.id,breakfast.items[1].id);
  }
  for (const q of ['我没喝这杯','这杯没喝','那杯拿铁别记了','拿铁不要了','把拿铁删除','不要记录拿铁']) {
    assert.deepEqual(plan(q,{preview}).proposal?.items.map(i=>i.id),[breakfast.items[0].id],q);
    assert.equal(plan(q).discard,undefined);
  }
  for (const q of ['我没喝完','这杯没喝完','如果只喝了八成','别删拿铁','鸡蛋我没喝','说错了，是美式吗？','牛奶不要了']) {
    const result=plan(q,{preview});
    assert.ok(!result.proposal && !result.discard && !result.correction,q);
  }
  const several={...quickLog('一杯牛奶和一杯拿铁',base)};
  assert.equal(plan('那杯换成美式',{preview:several}).choices?.length,2);
  assert.equal(plan('这杯没喝',{preview:several}).proposal,undefined);
});

test('a historical question gives the model matching facts and correction targets, away from the visible day',()=>{
  const query=question=>journalContext({...context,records:context.rows,question});
  const {facts,byId}=query('昨晚吃了什么，喝了什么？');
  assert.match(facts.find(f=>f.id==='journal-day').text,/2026-12-12.*evening/);
  assert.deepEqual([...byId.values()].map(t=>t.row.id),['night']);
  assert.doesNotMatch(facts.filter(f=>/^day-foods|^item-/.test(f.id)).map(f=>f.text).join(''),/水煮蛋/);
  assert.equal(query('昨天吃了什么？').byId.size,2);
  assert.equal(query('前天吃了什么？').byId.size,0);
  assert.equal(query('我想吃点什么').byId.size,2);
  const prev=plan('昨晚吃了什么，喝了什么？').answer;
  assert.match(prev.answer,/2026-12-12.*拿铁/);
  assert.equal(plan('拿铁只喝了一半',{last:prev}).correction?.target.row.id,late.id);
  assert.equal(plan('早上的拿铁改成半杯',{last:prev}).correction?.target.row.id,early.id);
});

test('a named follow-up targets the backdated drink, unless a different day or period was specified',()=>{
  for(const [q,id] of [['拿铁只喝了一半','night'],['刚才的拿铁改成半杯','night'],
    ['今天的拿铁改成半杯','breakfast'],['昨晚的拿铁改成半杯','night'],
    ['把昨天早上的拿铁改成半杯','early'],['昨天晚上那杯拿铁改成半杯','night']]) {
    const op=plan(q,{last}).correction;
    assert.equal(op?.target.row.id,id,q);
    assert.equal(op.items[0].consumed,175,q);
  }
  const options=plan('昨天的拿铁改成半杯').choices;
  assert.deepEqual(options?.map(op=>op.target.row.id).sort(),['early','night']);
  assert.equal(plan('昨晚的拿铁改成半杯',{current:breakfast}).correction,undefined);
});

test('a follow-up cannot redirect to another day when the referenced entry has disappeared',()=>{
  const afterDelete={last,allRecords:[breakfast]};
  assert.equal(plan('拿铁只喝了一半',afterDelete).correction,undefined);
  assert.match(plan('拿铁只喝了一半',afterDelete).answer?.answer??'',/找不到/);
  assert.match(plan('改成半杯',afterDelete).answer?.answer??'',/找不到/);
  assert.match(plan('那杯咖啡因还有多少？',afterDelete).answer?.answer??'',/找不到/);
  assert.match(plan('那热量呢？',afterDelete).answer?.answer??'',/找不到/);
  assert.equal(plan('刚才的拿铁改成半杯',afterDelete).correction,undefined);
  assert.equal(plan('今天的拿铁改成半杯',afterDelete).correction?.target.row.id,breakfast.id);
});

test('removing an unconsumed dish only changes the active meal preview',()=>{
  const preview=quickLog('两个鸡蛋和一杯拿铁',base);
  for(const q of ['没吃鸡蛋','我没有吃鸡蛋','鸡蛋我一口都没吃','这次没吃鸡蛋','鸡蛋就不记了']) {
    const change=plan(q,{preview});
    assert.deepEqual(change.proposal?.items.map(i=>i.name),['拿铁'],q);
    assert.equal(plan(q).proposal,undefined);
  }
  for(const q of ['如果没吃鸡蛋','我没吃鸡蛋吗？','鸡蛋我没有吃完','这次没吃鸡蛋但是喝了两杯拿铁']) {
    assert.equal(plan(q,{preview}).proposal,undefined,q);
  }
});

test('the model count operation works for a reference egg even when the name has no printed count',async()=>{
  const {byId}=journalContext({...base,view:'meal',records:[breakfast],current:breakfast});
  const [step]=await resolveOperations({change:{id:'item-1',kind:'count',value:1}},byId);
  assert.equal(step?.type,'update');
  assert.equal(step.items[0].id,breakfast.items[0].id);
  assert.equal(step.items[0].consumed,50);
  assert.equal(intake(step.items[0]).kcal,71.5);
  const arbitrary={...breakfast.items[0],name:'自制蛋糕',gramsPerPortion:undefined,portionSize:undefined,presetId:undefined};
  assert.deepEqual(await resolveOperations({change:{id:'item-1',kind:'count',value:2}},
    new Map([['item-1',{item:arbitrary,origin:'current'}]])),[]);
});

test('corrections retain units, distinguish the prior count from the new count and never append',()=>{
  const preview={...breakfast,type:'log'};
  for(const q of ['鸡蛋不是两个，是一个。','其实鸡蛋只吃了一个','鸡蛋其实就吃了一个','不是两个鸡蛋，是一个','鸡蛋改成一枚','不是两个，是一个']) {
    const op=plan(q,{preview}).correction;
    assert.equal(op?.before.id,breakfast.items[0].id,q);
    assert.equal(op.items[0].consumed,50,q);
    assert.equal(op.target.origin,'proposal');
  }
  for(const q of ['不是两个鸡蛋，是一个苹果','如果把鸡蛋改成一个','鸡蛋不是两个，是100毫升','不是一个，是半瓶药']) {
    assert.equal(plan(q,{preview}).correction,undefined,q);
  }
});

test('two corrections in separate turns share one review of the original meal',()=>{
  const change=plan('拿铁改成半杯').correction;
  const update=plan('鸡蛋改成一个',{preview:change}).correction;
  assert.equal(update?.before.id,breakfast.items[0].id);
  const revised=revisePreview(change,update,'鸡蛋改成一个');
  assert.equal(revised.target.row.id,breakfast.id);
  assert.deepEqual(revised.items.map(i=>i.consumed),[175,50]);
  assert.deepEqual(revised.beforeItems.map(i=>i.consumed),[350,100]);
  assert.equal(summarize([revised]).kcal.value,141.5);
});

test('a short correction after a named query can target a single matching drink inside a mixed meal',()=>{
  const first=saved('pair','一杯拿铁和一杯牛奶',day,'afternoon');
  const answer=plan('牛奶的热量呢？',{current:first}).answer;
  const follow=plan('改成半杯',{current:first,last:answer});
  assert.equal(follow.correction?.before.id,first.items[1].id);
  assert.equal(follow.correction?.items[0].consumed,120);
  assert.equal(plan('改成半杯',{current:first}).choices.length,2);
  assert.equal(plan('拿铁改成半杯',{current:first,last:answer}).correction.before.id,first.items[0].id);
});

test('declining edits takes precedence over a pasted supplement label',()=>{
  const preview={type:'supplement_preset',items:[{id:'g',name:'增肌粉',kind:'supplement',sportsKind:'gainer',
    unit:'勺',served:1,consumed:1,gramsPerUnit:20,nutrition:{kcal:80}}]};
  for (const q of ['每勺30克，先不要改','每勺30克，不用改','每100克蛋白质12克，帮我看看，不要改',
    '标签上写着每100克蛋白质12克，别动数据','每100克蛋白质12克，只想了解','如果每勺30克呢？']) {
    assert.equal(plan(q,{preview}).proposal,undefined,q);
  }
  assert.equal(plan('每勺30克',{preview}).proposal?.items[0].gramsPerUnit,30);
});
