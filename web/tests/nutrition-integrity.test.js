import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanEstimate } from '../server/deepseek.js';
import { intake, readLabel, summarize } from '../shared/nutrition.js';
import { dailyAdvice } from '../shared/advice.js';
import { validEntry } from '../shared/entry-input.js';
import { labelFromInput } from '../shared/label-input.js';
import { applyLabelUpdate, estimatedItem, recentDaysSummary, journalContext } from '../shared/journal-context.js';
import { readyRecipe, supplementItem } from '../shared/supplements.js';
import { localChange } from '../shared/conversation.js';

const powder = (values, grams=30) => supplementItem('powder',1,'zh',
  { name:'示例乳清', grams, label:{basis:'g',values} });

test('pasted, typed, saved and patched labels reject impossible amounts on their own basis',()=>{
  for (const text of ['每100克，蛋白质120克，能量390千卡', '每份30克，蛋白质36克',
    '每100克，蛋白质80克，碳水30克', '每100毫升，碳水3克，糖20克',
    '每100克，能量5500千卡','每100克，蛋白质20克，蛋白质30克']) {
    assert.equal(readLabel(text).confirmed,false,text);
  }
  assert.equal(labelFromInput({basis:'g',servingSize:30,values:{protein:36}}),null);
  const invalid = powder({kcal:390,protein:120});
  assert.equal(validEntry(invalid),false);
  assert.equal(readyRecipe(invalid),false);
  const valid = powder({kcal:390,protein:78,carbs:10,fat:4});
  assert.ok(readyRecipe(valid));
  assert.equal(applyLabelUpdate(valid,{basis:'g',values:{carbs:40}}),null);
  assert.equal(localChange('每100克，蛋白质120克',valid,'supplement_preset'),null);
  assert.equal(intake(valid).protein,23.4);
});

test('a scoop is checked against its weight only if that weight is known',()=>{
  const serving = {name:'示例乳清',values:{kcal:120,protein:24}};
  const item = grams=>supplementItem('powder',1.5,'zh',{...serving,grams});
  assert.equal(readyRecipe(item(20)),false);
  assert.equal(validEntry(item(20)),false);
  assert.ok(readyRecipe(item(30)));
  assert.ok(readyRecipe(item(null)));
  assert.equal(intake(item(30)).protein,36);
  assert.ok(readLabel('每100克 能量884千卡 脂肪100克').confirmed);
  assert.ok(readLabel('每100毫升 能量0千卡 糖0克').confirmed);
});

test('a partial scoop label cannot turn one serving into a scoop by accident',()=>{
  const parsed=readLabel('每份30克，能量120千卡，蛋白质24克');
  assert.equal(parsed.values.protein,80);
  const item=powder(parsed.values,25);
  assert.equal(intake(item).protein,20);
  assert.equal(intake(item).kcal,100);
});

test('a valid value cannot hide a contradictory, negative or wrong-unit number on the same label',()=>{
  for (const input of [
    '每100克 热量200千卡 蛋白质-8克', '每100克 热量200克 脂肪3克',
    '每100毫升 能量200千焦 蛋白质30千卡', '每100克 能量500千焦 / 700千卡',
    '每份0克 蛋白质10克', '每100克，蛋白质100002克，脂肪0克',
  ]) {
    const label=readLabel(input);
    assert.ok(label.invalid,input);
    assert.equal(label.confirmed,false);
  }
  assert.equal(readLabel('每100克 能量500千焦 / 120千卡 脂肪0克').values.kcal,120);
  assert.equal(readLabel('每100克 蛋白质 — 碳水40克').values.protein,undefined);
});

test('labels distinguish total fat from saturated fat on the same line',()=>{
  for (const text of ['每100克 脂肪15克 饱和脂肪3克','Per 100 g Total Fat 15g Saturated Fat 3g',
    '每100克 反式脂肪0克 脂肪15克','Per 100 g Saturated Fat 3g Total Fat 15g']) {
    assert.equal(readLabel(text).values.fat,15,text);
  }
  assert.equal(readLabel('每100克 饱和脂肪3克').values.fat,undefined);
});

test('impossible non-branded estimates never reach daily totals, even without search',()=>{
  const [unknown,fries,labeled,empty]=cleanEstimate({items:[
    {name:'无品牌蛋糕',served:100,nutrition:{kcal:5500,protein:140}},
    {name:'薯条',served:100,nutrition:{kcal:5500}},
    {name:'燕麦',served:50,nutrition:{kcal:5000},label:{basis:'g',values:{kcal:360}}},
    {name:'样品',served:100,label:{basis:'g',values:{kcal:5500,protein:150}}},
  ]},'food');
  assert.equal(intake(estimatedItem(unknown)).kcal,null);
  assert.equal(intake(estimatedItem(unknown)).protein,null);
  assert.equal(fries.estimateTier,'category_estimate');
  assert.equal(intake(estimatedItem(fries)).kcal,312);
  assert.equal(intake(estimatedItem(labeled)).kcal,180);
  assert.equal(empty.label,undefined);
});

test('a missing product in mixed search results cannot borrow a verified source',()=>{
  const matches=[{fact:{id:'source-1',product:'甲牌汉堡',text:'甲牌汉堡 430 kcal'},
    link:{title:'甲牌汉堡',url:'https://example.org/burger'}}];
  const items=['甲牌汉堡','乙牌薯条'].map((name,i)=>({name,kind:'food',served:i?100:200,product:true,
    sourceMatch:'exact',sourceIds:['source-1'],nutrition:{kcal:i?220:430}}));
  const [burger,fries]=cleanEstimate({items},'both',matches);
  assert.equal(burger.estimateTier,'verified');
  assert.equal(fries.estimateTier,'category_estimate');
  assert.deepEqual(fries.sources,[]);
  assert.equal(fries.nutrition.kcal,312);
});

test('history tells the model which totals are partial, without counting an unconfirmed drink',()=>{
  const day='2026-12-12';
  const rows=[{id:'measured',day,kind:'food',name:'米饭',served:100,consumed:100,nutrition:{kcal:120,protein:7}},
    {id:'unknown',day,kind:'food',name:'样品',served:100,consumed:100,nutrition:{}},
    {id:'pending',day,kind:'drink',pending:true,served:250,consumed:250,nutrition:{kcal:600}}];
  const summary=recentDaysSummary(rows,day);
  assert.match(summary,/120 kcal.*1\/2/);
  assert.match(summary,/protein 7 g.*1\/2/);
  assert.doesNotMatch(summary,/600|720/);
  const {facts}=journalContext({records:rows,allRecords:rows,day,todayDay:day,current:rows[0],view:'meal'});
  assert.match(facts.find(f=>f.id==='day-including-current').text,/120 kcal.*1\/2/);
});

test('a dense seven-day summary preserves all dates and incomplete totals within the fact limit',()=>{
  const days=Array.from({length:7},(_,i)=>'2026-12-'+(10+i));
  const rows=days.flatMap(day=>[
    {day,kind:'drink',served:1250,consumed:1250,nutrition:{kcal:1250,protein:35,caffeine:142}},
    {day,kind:'drink',consumed:null,servingFraction:.5,nutrition:{}},
    {day,kind:'water',served:1800,consumed:1800},
  ]);
  const text=recentDaysSummary(rows,days.at(-1));
  assert.ok(text.length<=940);
  for(const key of days) assert.ok(text.includes(key),key);
  assert.equal((text.match(/1\/2/g)??[]).length,21);
  assert.equal((text.match(/2\/3/g)??[]).length,7);
  assert.equal((text.match(/1800/g)??[]).length,7);
});

test('unknown fluid volume cannot be treated as a measured zero or a missed goal',()=>{
  const rows=[{kind:'food',served:100,consumed:100,nutrition:{sodium:1800}}];
  const prompt=()=>dailyAdvice(summarize(rows),70,2000,'zh').join(' ');
  assert.doesNotMatch(prompt(),/目标的一半/);
  rows.push({kind:'water',served:300,consumed:300});
  assert.match(prompt(),/目标的一半/);
  rows.push({kind:'drink',served:null,consumed:null,servingFraction:.5,nutrition:{}});
  assert.doesNotMatch(prompt(),/目标的一半/);
});
