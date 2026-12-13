import test from 'node:test';
import assert from 'node:assert/strict';
import { act, host, mount, button, click, type, LabelEditor, Supplement, conversation, say } from './fixtures/ui.js';
import { intake } from '../shared/nutrition.js';
import { supplementItem, recipeFromItem, changeUnitWeight } from '../shared/supplements.js';

const numeric = () => [...host.querySelectorAll('input[type=number]')];
const byLabel = name => [...host.querySelectorAll('label')].find(label => label.textContent.startsWith(name))?.querySelector('input');
test('label editor shows the common fields first and preserves optional data and genuine zeros', async t => {
  let label;
  await mount(t, LabelEditor, { allowUpload:false, unit:'g', fixedBasis:true, onUse: next => { label = next; } });
  assert.equal(numeric().length, 2);
  await type(byLabel('热量'), '100');
  await click('更多营养项');
  await type(byLabel('脂肪'), '0');
  await click('更多营养项');
  assert.equal(numeric().length, 2);
  await click('使用标签');
  assert.deepEqual(label.values, { kcal:100, fat:0 });
});

test('a pasted per-serving label is converted once, and conflicting units or bases are not applied', async t => {
  let label;
  await mount(t, LabelEditor, { unit:'g', fixedBasis:true, onUse: next => { label = next; } });
  await click('粘贴文字');
  const box = host.querySelector('.label-editor textarea');
  await type(box, '净含量900克，每份30克，热量120千卡，蛋白质24克，脂肪2克');
  await click('使用标签');
  assert.equal(label.servingSize, 30);
  assert.equal(label.values.kcal, 400);
  assert.equal(label.values.protein, 80);
  await type(box, '每100毫升，能量80千卡');
  assert.ok(!button('使用标签') || button('使用标签').disabled);
  await type(box, '每份50克 每100克，能量380千卡');
  assert.ok(!button('使用标签') || button('使用标签').disabled);
});

for (const existingWeight of [false,true]) test('typing a scoop weight keeps the same input through a partial value ('+(existingWeight?'edit':'first entry')+')', async t=>{
  const saved=[];
  await conversation(t,()=>({ action:{ type:'supplement',kind:'powder',product:'乙牌蛋白粉',count:1 },
    supplementLabel:{name:'乙牌蛋白粉',grams:existingWeight?25:null,label:{basis:'g',values:{kcal:400,protein:80}}} }),
    {onLog:async items=>saved.push(...items)});
  await say('乙牌蛋白粉记一勺');
  if (existingWeight) await click('改营养值或每勺重量');
  const field=byLabel('每勺重量');
  assert.ok(field);
  await act(async()=>field.focus());
  for (const value of existingWeight?['','3','30']:['3','30']) {
    await type(field,value);
    assert.ok(field.isConnected && field.ownerDocument.activeElement===field,'lost focus at '+value);
  }
  await click('保存到日志');
  assert.equal(saved[0].gramsPerUnit,30);
  assert.equal(intake(saved[0]).kcal,120);
});

test('estimating just the scoop size leaves the verified label and unknown nutrient fields intact',async t=>{
  const saved=[];
  await conversation(t,()=>({action:{type:'supplement',kind:'powder',product:'测试乳清蛋白粉',count:1.5},
    supplementLabel:{name:'测试乳清蛋白粉',label:{basis:'g',values:{kcal:410,protein:80}}}}),
    {onLog:async items=>saved.push(...items)});
  await say('记一勺半测试乳清蛋白粉');
  assert.ok(!button('用同类估算补缺 (30 g/勺)'));
  await click('按 30 g/勺 估算重量');
  assert.match(host.querySelector('.proposal').textContent,/每勺重量为估算值/);
  await click('保存到日志');
  const [item]=saved;
  const another=supplementItem('powder',1,'zh',recipeFromItem(item));
  assert.equal(intake(item).kcal,184.5);
  assert.equal(intake(item).fat,null);
  assert.equal(another.estimatedWeight,true);
  const corrected=changeUnitWeight(another,35);
  assert.ok(!corrected.estimatedWeight);
  assert.equal(intake(corrected).kcal,143.5);
  assert.equal(corrected.source,'label');
});

test('a scoop can be defined using two numbers without a scale', async t => {
  const saved = [];
  await mount(t, Supplement, { recipes:[], kind:'powder', config:{}, remember:async item=>saved.push(item) });
  await click('手填每勺营养');
  await type(byLabel('热量'), '135');
  await type(byLabel('蛋白质'), '26');
  assert.ok(numeric().length <= 4);
  await click('只保存常用配方');
  assert.equal(saved[0].grams, null);
  const item = supplementItem('powder', 1.5, 'zh', saved[0]);
  assert.equal(intake(item).kcal, 202.5);
  assert.equal(intake(item).protein, 39);
});

test('photo, paste and manual label entries keep separate drafts when changing tabs', async t => {
  let label;
  await mount(t, LabelEditor, { fixedBasis:true, onUse:value=>{ label=value; } });
  await click('手填');
  await click('每份');
  await type(byLabel('每份大小'),'40');
  await type(byLabel('热量'),'150');
  await click('粘贴文字');
  assert.ok(!button('使用标签'));
  await type(host.querySelector('textarea'),'净含量100克，蛋白质12克');
  assert.ok(!button('使用标签'));
  await click('手填');
  assert.equal(byLabel('热量').value,'150');
  await click('拍标签');
  assert.ok(!button('使用标签'));
  await click('粘贴文字');
  await type(host.querySelector('textarea'),'每100克，热量380千卡');
  await click('手填');
  await click('使用标签');
  assert.equal(label.text,'');
  assert.equal(label.values.kcal,375);
  await click('粘贴文字');
  await click('使用标签');
  assert.equal(label.values.kcal,380);
});

test('an explicit reference fills a partial label without changing the package protein or its source', async t => {
  const saved = [];
  const recipe = { name:'甲牌增肌粉',id:'a', kind:'gainer', grams:40, label:{ basis:'g', values:{protein:25,carbs:64} },
    sources:[{title:'商品页',url:'https://example.org/label'}] };
  await mount(t, Supplement, { recipes:[recipe], preferredId:recipe.id, kind:'gainer', config:{}, remember:async item=>saved.push(item) });
  await click('用同类估算补缺');
  await click('只保存常用配方');
  assert.equal(saved[0].label.values.protein, 25);
  assert.equal(saved[0].sources[0].title, '商品页');
  const item = supplementItem('gainer',1,'zh',saved[0]);
  assert.equal(intake(item).kcal,154);
  assert.equal(intake(item).protein,10);
});

test('Ask AI asks how many scoops make a serving before using per-serving values', async t => {
  const calls = [], saved = [];
  await conversation(t, body=>{
    calls.push(body.question);
    return { action: { type:'supplement_preset',kind:'gainer', product:'甲牌增肌粉' } };
  }, { onSaveSupplementPreset:async (kind, recipe)=>saved.push(recipe) });
  await say('建甲牌增肌粉标签');
  await say('每份含蛋白质13g，热量195kcal，碳水32g');
  assert.equal(calls.length, 1);
  assert.ok(!button('只保存常用配方'));
  await click('1 份是 2 勺');
  await click('只保存常用配方');
  assert.equal(saved[0].values.protein, 6.5);
  assert.equal(saved[0].values.kcal, 97.5);
  assert.equal(saved[0].values.carbs, 16);
});


test('a new empty product offers ways to fill it, not an accidental blank preset or a primary log',async t=>{
  await mount(t,Supplement,{recipes:[],kind:'powder',config:{}});
  assert.ok(!button('+ 新建配方'));
  assert.ok(!button('存为配方草稿'));
  assert.ok(!button('仅记录已知信息'));
  await click('按常规蛋白粉估算 (30 g/勺)');
  assert.ok(button('只保存常用配方'));
  assert.ok(button('记录本次摄入'));
});

test('the quantity is not part of the saved shortcut',async t=>{
  const saved=[];
  await mount(t,Supplement,{recipes:[],kind:'powder',config:{},remember:async r=>saved.push(r)});
  await click('按常规蛋白粉估算 (30 g/勺)');
  await click('其他');
  await type(byLabel('实际用量'), '');
  assert.ok(!button('记录本次摄入') || button('记录本次摄入').disabled);
  await click('只保存常用配方');
  assert.equal(saved[0].draft,false);
  assert.equal(saved[0].values.kcal,120);
});
