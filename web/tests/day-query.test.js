import test from 'node:test';
import assert from 'node:assert/strict';
import { answerDayQuestion, dayReply } from '../src/dayAnswer.js';
import { summarize } from '../shared/nutrition.js';
import { journalAnswer } from '../src/journalAnswer.js';
import { journalContext } from '../shared/journal-context.js';

const day = '2026-11-30';
const todayDay = '2026-12-01';
const water = { kind:'water', name:'白水', served:350, consumed:350, nutrition:{kcal:0, protein:0} };
const rice = { kind:'food', name:'米饭', served:150, consumed:150, nutrition:{kcal:180,protein:4} };
const milk = { kind:'drink', name:'牛奶', served:250, consumed:125, nutrition:{kcal:160,protein:8} };
const coffee = { kind:'drink', name:'美式咖啡', served:300, consumed:300, nutrition:{kcal:5,caffeine:96} };
const rows = [
  {day, items:[rice,milk]},
  {day, items:[water]},
  {day, items:[coffee],pending:true},
  {day:todayDay,items:[coffee]},
];
const ask = (question, options={}) => answerDayQuestion(question, {day,todayDay,records:rows,settings:{waterGoal:1800},lang:'zh',...options});

const compare=(q,last,options={})=>journalAnswer(q,{day:'2026-11-20',todayDay,rows:[],allRecords:rows,lang:'zh',last,...options});

test('dated product questions sum confirmed lines only, carry the product and allow returning to the day',()=>{
  const latte={id:'l1',name:'拿铁',kind:'drink',served:350,consumed:175,nutrition:{kcal:140,caffeine:150}};
  const allRecords=[{id:'breakfast',day,period:'morning',items:[rice,latte]},
    {id:'tea',day,period:'afternoon',items:[{...latte,id:'l2',consumed:350}]},
    {id:'pending',day,pending:true,items:[latte]}, {id:'now',day:todayDay,items:[latte]}];
  const read=(q,last)=>compare(q,last,{allRecords});
  const first=read('昨天的拿铁多少卡？');
  assert.match(first?.answer??'',/2026-11-30.*拿铁.*210 千卡/);
  const second=read('那咖啡因呢？',first);
  assert.match(second?.answer??'',/拿铁.*225 mg/);
  assert.match(read('那今天呢？',second)?.answer??'',/2026-12-01.*拿铁.*75 mg/);
  assert.match(read('那全天呢？',first)?.answer??'',/2026-11-30.*390 千卡/);
  assert.match(read('昨天下午拿铁的热量呢？')?.answer??'',/下午.*拿铁.*140 千卡/);
  assert.match(read('昨天喝了多少拿铁？')?.answer??'',/拿铁.*525 mL/);
  assert.match(read('昨天米饭吃了多少克？')?.answer??'',/米饭.*150 g/);
  const {facts,byId}=journalContext({day:todayDay,todayDay,records:[],allRecords,last:second,question:'这两杯里面有哪些营养？'});
  assert.doesNotMatch(JSON.stringify(facts),/米饭|recent-7d|today-totals/);
  assert.equal(byId.size,2);
  assert.equal(byId.get('item-1').row.items[0].name,'米饭');
});

test('drink goal short forms use the setting and named reads do not swallow questions or instructions',()=>{
  assert.match(ask('今天还差多少水？'),/1,500 mL/);
  assert.match(ask('我今天还要喝多少水才能达到目标？'),/1,500 mL/);
  assert.match(ask('昨天的牛奶多少卡？'),/牛奶.*80 千卡/);
  for (const text of ['如果昨天的牛奶喝了两杯呢','昨天的牛奶能不能再加糖','昨天的牛奶含多少钙','昨天的牛奶改成半杯','昨天的牛奶有多少蛋白质？再帮我记一杯'])
    assert.equal(ask(text),null,text);
});
test('two-day comparisons use device dates, retain the comparison for short replies and exclude pending records',()=>{
  const first=compare('今天比昨天多喝了多少水？');
  assert.match(first?.answer??'',/2026-12-01.*300 mL.*2026-11-30.*475 mL.*少.*175 mL/);
  assert.match(compare('那热量呢？',first)?.answer??'',/5 千卡.*260 千卡.*少.*255 千卡/);
  assert.match(compare('昨天和今天的饮水量差多少？')?.answer??'',/少.*175 mL/);
  assert.match(compare('今天的热量比昨天多多少？')?.answer??'',/少.*255 千卡/);
  assert.match(compare('今天和昨天比，哪天的热量更高？')?.answer??'',/少.*255 千卡/);
  assert.match(compare('今天热量多少？',first).answer,/5 千卡/);
  assert.doesNotMatch(compare('今天热量多少？',first).answer,/260 千卡/);
  assert.match(compare('Compare calories today and yesterday',null,{lang:'en'}).answer,/255 kcal less/);
});

test('missing records and partially known nutrients never generate a confident daily difference',()=>{
  const unknown={...coffee,nutrition:{}};
  const incomplete=compare('今天和昨天的热量差多少？',null,{allRecords:[...rows,{day:todayDay,items:[unknown]}]});
  assert.match(incomplete?.answer??'',/已知.*5 千卡.*260 千卡.*无法比较/);
  assert.doesNotMatch(incomplete.answer,/255 千卡/);
  const absent=compare('今天的热量比昨天多吗？',null,{allRecords:[rows[0]]});
  assert.match(absent?.answer??'',/没有记录.*无法比较/);
  assert.doesNotMatch(absent.answer,/今天.*多了|今天.*少了/);
});

test('recent-day totals and means show coverage and do not count missing days as zero',()=>{
  const first=compare('最近七天平均每天喝了多少水？');
  assert.match(first?.answer??'',/2026-11-25.*2026-12-01.*2.*天.*387.5 mL/s);
  assert.match(compare('那热量呢？',first)?.answer??'',/132.5 千卡/);
  assert.match(compare('近7天的总热量和蛋白质')?.answer??'',/265 千卡.*8 g/s);
  assert.match(compare('Average calories over the last 7 days',null,{lang:'en'}).answer,/132.5 kcal/);
  const partial=compare('过去7天平均每天喝了多少水？',null,{allRecords:[...rows,{day:todayDay,items:[{...milk,
    served:null,consumed:null,servingFraction:.5}]}]});
  assert.match(partial?.answer??'',/1 天.*475 mL.*不完整|不完整.*1 天.*475 mL/);
  for (const q of ['最近七天平均应该喝多少水？','今天和昨天热量差多少，帮我再记一个鸡蛋','如果今天比昨天多喝一杯水',
    '昨天和今天吃了什么？','今天和今天的热量','过去36500天的蛋白质','近七天减脂应该吃多少蛋白质','这周能不能多吃点？'])
    assert.equal(compare(q),null,q);
});

test('a diary list and its follow-ups stay on the requested day, period and confirmed intake',()=>{
  const records=[{...rows[0],period:'evening'},{...rows[1],period:'morning'},{...rows[2],period:'evening'},
    {...rows[3],period:'morning'}];
  const read=(q,prior)=>dayReply(q,{day:todayDay,todayDay,records,lang:'zh',previous:prior?.dayRead});
  for(const line of ['昨晚吃了什么，喝了什么？','我昨天晚上吃喝了什么？','昨天晚餐记了什么？',
    '11月30日晚上吃了什么？','2026-11-30晚饭有什么？','What did I have for dinner yesterday?']) {
    const dinner=read(line);
    assert.match(dinner?.answer??'',/2026-11-30.*晚上.*米饭.*150 g.*牛奶.*125 mL/s,line);
    assert.doesNotMatch(dinner.answer,/白水|美式/);
    const energy=read('那热量呢？',dinner);
    assert.match(energy.answer,/2026-11-30.*晚上.*260 千卡/);
    assert.match(read('早上呢？',energy).answer,/2026-11-30.*早上.*0 千卡/);
    assert.match(read('那天的饮水量呢？',energy).answer,/2026-11-30.*475 mL/);
    assert.match(read('今天呢？',dinner).answer,/2026-12-01.*美式咖啡/s);
  }
  const drinks=read('昨天喝了什么？');
  assert.match(drinks.answer,/牛奶/);
  assert.match(drinks.answer,/白水/);
  assert.doesNotMatch(drinks.answer,/米饭|美式/);
  assert.match(read('一共多少热量？',drinks).answer,/80 千卡/);
  assert.match(read('昨晚喝了多少水？').answer,/125 mL/);
  assert.match(read('昨天早餐喝了多少水？').answer,/350 mL/);
  assert.match(read('昨晚喝了什么？').answer,/牛奶/);
  assert.match(read('昨天午饭吃了什么？').answer,/中午.*没有/);
  assert.match(read('今天记了哪些？').answer,/美式/);
  assert.match(read('What did I drink last night?').answer,/牛奶/);
  assert.match(read('12月1日的咖啡因多少？').answer,/96 mg/);
  for (const q of ['昨天晚饭应该吃什么','今天吃什么好？','昨天和今天吃了什么？','明天吃什么','今天吃了什么？再记个苹果',
    '今天吃了多少鸡蛋？','早上和晚上分别吃了什么','What should I eat for lunch?','2026-02-30吃了什么？']) {
    assert.equal(read(q),null,q);
  }
});

test('legacy times select the period locally, explicit meal periods win over the input clock',()=>{
  const records=[{...rows[0],created:new Date(day+'T19:40:00').getTime()},
    {...rows[1],created:new Date(day+'T20:00:00').getTime(),period:'morning'}];
  assert.match(ask('昨晚喝了多少水？',{records}),/125 mL/);
  assert.match(ask('昨天早上喝了多少水？',{records}),/350 mL/);
  assert.match(ask('昨天中午的热量是多少',{records}),/中午.*没有/);
  const lunch = [{...rows[0],name:'午餐',created:new Date(day+'T20:00:00').getTime()}];
  assert.match(ask('昨天午餐的热量是多少',{records:lunch}),/中午.*260 千卡/);
});

test('that day refers to the queried date while today and the selected date remain explicit',()=>{
  const opts={day:todayDay,previous:{target:day,keys:['kcal']}};
  for(const q of ['那蛋白质呢？','那天的蛋白质呢？','那天吃了多少蛋白质？','那一天的蛋白质呢？','How much protein did I eat that day?']) {
    assert.match(ask(q,opts),/2026-11-30.*8 g/,q);
  }
  assert.match(ask('当天的热量',opts),/2026-12-01.*5 千卡/);
  assert.match(ask('今天的呢？',opts),/2026-12-01.*5 千卡/);
  assert.match(ask('那天热量多少？'),/2026-11-30.*260 千卡/);
  assert.equal(ask('那天和今天的蛋白质差多少？',opts), null);
});

test('plain water does not change unknown meal nutrients into a known zero', () => {
  const blank = { ...milk, nutrition:{} };
  const fullWater = { ...water, nutrition:{ sugar:0, protein:0, kcal:0 } };
  const total = summarize([{ items:[blank,fullWater] }]);
  assert.deepEqual(total.protein, {known:0, total:1, value:null});
  assert.deepEqual(total.fluid, {known:2, total:2, value:475});
  assert.equal(summarize([{items:[fullWater]}]).kcal.value, 0);
  assert.deepEqual(summarize([{ items:[{ ...milk, nutrition:{sugar:0} },fullWater] }]).sugar,
    {known:1, total:1, value:0});
});

test('today, yesterday and unqualified day queries do not change with the open diary date',()=>{
  assert.match(ask('今天的咖啡因一共多少？'),/96 mg/);
  assert.match(ask('我昨天总共摄入了多少蛋白质？'),/8 g/);
  assert.match(ask('当天热量是多少？'), /260 千卡/);
  assert.match(ask('热量和蛋白质呢？'), /260 千卡.*8 g/);
  assert.match(ask('今天摄入了多少卡路里'),/5 千卡/);
  assert.match(ask('How much protein did I eat yesterday?',{lang:'en'}),/8 g/);
  assert.match(ask('How much caffeine did I log today?',{lang:'en'}),/96 mg/);
  assert.match(ask('前天吃了多少蛋白质？'),/2026-11-29.*没有/);
  assert.equal(ask('蛋白质',{focused:true}),null);
  assert.match(ask('今天摄入了多少咖啡因？',{focused:true}),/96 mg/);
});

test('water counts drinks separately, excludes pending and reports remaining goal only on request',()=>{
  assert.match(ask('我昨天一共喝了多少水？'),/475 mL.*350 mL.*125 mL/);
  assert.match(ask('今天喝了多少水'),/300 mL.*0 mL.*300 mL/);
  assert.match(ask('昨天喝了多少白水'),/白水 350 mL/);
  assert.match(ask('离饮水目标还差多少？'),/1,325 mL/);
  assert.match(ask('离饮水目标还差多少？',{settings:{}}),/未设置|还没设置/);
  assert.match(ask('How much water did I drink today?',{lang:'en'}),/300 mL/);
});

test('fluid goal checks use recorded fluids, explain gaps, and never save a new goal',()=>{
  const settings={waterGoal:2000};
  const answer=ask('昨天喝了多少液体？离 1800 毫升目标还差多少？',{settings});
  assert.match(answer??'',/475 mL.*350 mL.*125 mL.*1,325 mL/s);
  assert.equal(settings.waterGoal,2000);
  assert.match(ask('今天喝了多少水，还差多少到目标？',{settings}),/300 mL.*1,700 mL/);
  assert.match(ask('昨天水喝够了吗？',{settings}),/1,525 mL/);
  assert.match(ask('今天饮水目标达到了吗',{settings:{waterGoal:200}}),/达到/);
  const unknown={...milk,consumed:null,served:null,servingFraction:1};
  const partial=ask('昨天喝了多少液体？离饮水目标还差多少？',{records:[{day,items:[water,unknown]}]});
  assert.match(partial,/350 mL.*未知/);
  assert.doesNotMatch(partial,/1,450/);
  assert.equal(ask('把饮水目标改成2000毫升，今天喝了多少水？'),null);
});

test('pending drinks are discoverable but excluded from confirmed totals and food lists',()=>{
  const pending=ask('昨天还有哪些待确认的饮品？');
  assert.match(pending??'',/美式咖啡.*未计入/);
  assert.doesNotMatch(pending,/牛奶/);
  assert.doesNotMatch(ask('昨天喝了什么？'),/美式咖啡/);
  assert.match(ask('今天还有待确认的饮品吗？'),/没有/);
});

test('unmeasured drinks cannot be mistaken for zero because of a food or dry supplement',()=>{
  const unknown={...milk,served:null,consumed:null,servingFraction:.5};
  const items=[rice,unknown];
  const total = summarize([{items}]);
  assert.equal(total.fluid.value,null);
  assert.match(ask('昨天喝了多少水？',{records:[{day,items}]}),/水量未知|没有.*水量|没有.*容量/);
  assert.match(ask('饮水量',{records:[{day,items:[...items,water]}]}),/350 mL.*未知/);
  assert.match(ask('昨天吃了多少蛋白质？',{records:[{day,items:[rice,{...milk,nutrition:{}}]}]}),/4 g.*未知|已知.*4 g/);
  assert.match(ask('碳水',{records:[{day,items:[rice]}]}),/未知/);
});

test('advice, product questions, conditionals, comparisons and writes stay with the action router',()=>{
  for (const q of ['今天喝多少水合适？','今天喝了多少水比较好','蛋白质够了吗','如果再喝一杯还有多少热量',
    '帮我记 350 mL 白水','记录白水','我喝水','帮我记录肌酸','今天还要补多少蛋白质','这杯奶茶热量多少','这餐的热量','今天和昨天热量差多少',
    'How much water should I drink today?','Calories in coffee','今天喝的咖啡是多少毫升','I logged caffeine today',
    '今天摄入了2000千卡','今天一共多少蛋白质？再帮我记一杯拿铁']) {
    assert.equal(ask(q),null,q);
  }
});
