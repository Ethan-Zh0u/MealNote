import assert from 'node:assert/strict';
import test from 'node:test';
import { mealReply } from '../src/mealAnswer.js';
import { journalAnswer } from '../src/journalAnswer.js';
import { measuredItem } from '../shared/catalog-entry.js';

const rice={id:'r',kind:'food',name:'米饭',served:150,consumed:150,nutrition:{kcal:180,protein:4}};
const milk={id:'m',kind:'drink',name:'牛奶',served:250,consumed:125,nutrition:{kcal:160,protein:8}};
const day='2026-12-12';
const meal={id:'lunch',day,items:[rice,milk]};
const ask=(q,extra={})=>mealReply(q,{current:meal,lang:'zh',day,...extra});

test('portion questions select the named line, and later nutrients use the same item',()=>{
  for (const q of ['这餐还剩多少米饭？','米饭还剩多少？','还剩多少克米饭？','How much rice is left?']) {
    const line=q.startsWith('How')?{...rice,name:'rice',consumed:100}:{...rice,consumed:100};
    const answer=ask(q,{current:{...meal,items:[milk,line]}});
    assert.match(answer?.answer??'',/50 g/,q);
    assert.equal(answer.mealRead.itemId,rice.id);
  }
  for(const q of ['牛奶喝了多少','我实际喝了多少牛奶？','刚才那杯实际喝了多少？','这杯喝了多少毫升？']) {
    const portion=ask(q);
    assert.match(portion?.answer??'',/牛奶.*125 mL/,q);
    assert.match(ask('那蛋白质呢？',{previous:portion.mealRead}).answer,/牛奶.*4 g/);
  }
  assert.equal(ask('牛奶喝了多少',{current:{items:[milk,milk]}}),null);
  assert.equal(ask('米饭喝了多少'),null);
  assert.equal(ask('我喝了多少咖啡？'),null);
});

test('the whole serving and the amount actually consumed use separate, explicit bases',()=>{
  const item={...milk,served:400,consumed:100,nutrition:{kcal:160,caffeine:120}};
  for (const pending of [true,false]) {
    const options={current:{...meal,pending,items:[{...item,consumed:pending?null:100}]}};
    const whole=ask('这杯整杯有多少咖啡因？',options);
    assert.match(whole?.answer??'',/整杯.*120 mg/);
    if (pending) assert.match(whole.answer,/待确认|未确认/);
    assert.match(ask('那热量呢？',{...options,previous:whole.mealRead}).answer,/整杯.*160 千卡/);
    assert.match(ask('整杯多少毫升？',options).answer,/400 mL/);
    const actual=ask('那我实际喝了多少？',{...options,previous:whole.mealRead});
    assert.match(actual.answer,pending?/没确认|待确认/:/100 mL/);
    assert.match(ask('我喝了多少咖啡因？',{...options,previous:whole.mealRead}).answer,pending?/没确认|待确认/:/30 mg/);
    assert.match(ask('How much caffeine is in this whole drink?',{...options,lang:'en'}).answer,/120 mg/);
  }
});

test('a saved meal is the subject of a short follow-up, even with other entries that day',()=>{
  const rows=[meal,{id:'breakfast',day,items:[rice]}];
  const options={last:{isActionLog:true,entryId:meal.id},recent:meal,day,rows,lang:'zh'};
  assert.match(journalAnswer('热量呢？',options).answer,/这餐.*260 千卡/);
  assert.match(journalAnswer('今天的热量呢？',options).answer,/440 千卡/);
});

test('a disappeared drink or meal cannot turn a follow-up into an answer about a different entry',()=>{
  const last=ask('牛奶有多少热量？');
  const rest={...meal,items:[rice]};
  for(const recent of [undefined,rest]) {
    const options={last,recent,day,rows:[rest],lang:'zh'};
    assert.match(journalAnswer('那蛋白质呢？',options)?.answer??'',/找不到/);
    assert.match(journalAnswer('今天的蛋白质呢？',options).answer,/4 g/);
  }
});

test('a local follow-up can move between a whole meal, a named item and the drink',()=>{
  const total=ask('刚才那顿饭的热量和蛋白质呢？');
  assert.match(total.answer,/这餐.*260 千卡.*8 g/);
  const one=ask('那牛奶呢？',{previous:total.mealRead});
  assert.match(one.answer,/牛奶.*80 千卡.*4 g/);
  assert.match(ask('那蛋白质呢？',{previous:one.mealRead}).answer,/牛奶.*4 g/);
  assert.match(ask('这杯多少热量').answer,/牛奶.*80 千卡/);
  assert.match(ask('这顿多少蛋白质').answer,/8 g/);
  assert.match(ask('热量').answer,/260 千卡/);
  assert.match(ask('How many calories in this meal?',{lang:'en'}).answer,/260 kcal/);
  assert.match(ask('How much protein in this drink?',{lang:'en'}).answer,/4 g/);
});

test('while editing a single line, a question about the meal uses the projected total',()=>{
  const edit={type:'update', items:[{...milk,consumed:250}],target:{row:meal}};
  assert.match(ask('这餐总共多少热量？',{preview:edit}).answer,/预览.*340 千卡/);
  assert.match(ask('牛奶的热量呢？',{preview:edit}).answer,/牛奶预览.*160 千卡/);
  assert.match(ask('这顿多少热量？',{preview:{type:'append',items:[rice]}}).answer,/440 千卡/);
  assert.match(ask('这顿多少热量？',{preview:{type:'log',items:[rice]}}).answer,/180 千卡/);
  assert.equal(meal.items[1].consumed,125);
});

test('use the exact recent entry and never guess between two drinks or two names',()=>{
  const options={current:null,recent:meal};
  const first=ask('这餐有多少热量',{...options});
  assert.equal(first.mealRead.entryId,'lunch');
  assert.match(first.answer,/260 千卡/);
  assert.equal(ask('热量',options),null);
  assert.equal(ask('这杯有多少热量',{current:{items:[milk,{...milk,id:'m2'}]}}),null);
  assert.equal(ask('牛奶多少热量',{current:{items:[milk,{...milk,id:'m2'}]}}),null);
  assert.equal(ask('这顿热量是多少？',{current:null}),null);
  assert.match(ask('这餐有多少糖？').answer,/未知/);
  assert.match(ask('这顿多少蛋白质',{current:{items:[rice,{...milk,nutrition:{}}]}}).answer,/已知.*4 g/);
  const cup=measuredItem({product:'牛奶',unit:'ml',value:250},'zh');
  assert.match(ask('牛奶有多少热量？',{current:{items:[rice,cup]}}).answer,/全脂牛奶.*155 千卡/);
});

test('unqualified follow-ups retain the named item until another subject is explicit',()=>{
  const previous=ask('牛奶的热量？').mealRead;
  assert.match(ask('蛋白质多少？',{previous}).answer,/牛奶.*4 g/);
  assert.match(ask('这餐的蛋白质？',{previous}).answer,/这餐.*8 g/);
  assert.match(ask('米饭呢？',{previous}).answer,/米饭.*180 千卡/);
});

test('day queries, hypothetical questions, writes, products not in the meal and advice pass through',()=>{
  for(const q of ['今天的热量','今天我喝了多少','昨天这顿多少热量','如果牛奶喝一整杯会有多少蛋白质',
    '这餐蛋白质够不够','奶茶多少热量','再记一杯牛奶','把牛奶改成全杯','查一下这个品牌的牛奶',
    '这顿热量是多少，另外记一杯咖啡','How much protein should I have in this meal?']) {
    assert.equal(ask(q),null,q);
  }
});
