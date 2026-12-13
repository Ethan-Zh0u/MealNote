import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { cleanEstimate, createMealAI } from '../server/deepseek.js';
import { applyPortion, estimatedItem, journalContext, resolveAction } from '../shared/journal-context.js';
import { amountUnit, intake, summarize } from '../shared/nutrition.js';
import { recordsFor, saveRecord } from '../src/local.js';

const day = '2026-12-09';
const order = '肯德基劲脆鸡腿堡 小鸡米花 蛋挞一个 中可一杯';

test('a broken-down dish never adds a second whole dish, but explicit sides survive',()=>{
  const whole={name:'牛肉面',kind:'food',served:550,nutrition:{kcal:650}};
  const noodles={name:'面条（半份）',kind:'food',served:100,nutrition:{kcal:130}};
  const beef={name:'牛肉',kind:'food',served:100,nutrition:{kcal:190}};
  const value={items:[whole,noodles,beef]};
  const estimate=note=>cleanEstimate(value,'food',undefined,false,{note});
  const components=estimate('牛肉面，吃一半面，牛肉全吃，不喝汤');
  assert.deepEqual(components.map(i=>i.name),['面条（半份）','牛肉']);
  assert.equal(components.reduce((sum,i)=>sum+i.nutrition.kcal,0),320);
  assert.equal(estimate('牛肉面，另加半份面和一份牛肉').length,3);
  assert.equal(estimate('').length,3);
  const side=cleanEstimate({items:[whole,beef]},'food',undefined,false,{note:'牛肉面和牛肉'});
  assert.equal(side.length,2);
});
const examples = [
  { name: '劲脆鸡腿堡', served: 220 },
  { name: '小鸡米花', served: 100 },
  { name: '蛋挞', served: 60 },
  { name: '中杯可乐', served: 400 },
];

function mockMeal(responses, search = () => Response.json({ results: [] })) {
  const queries = [];
  const ai = createMealAI({ key: 'test', fetcher: async (url, request) => {
    const body = JSON.parse(request.body);
    if (url.endsWith('/search')) {
      queries.push(body.query);
      return search(body.query);
    }
    const response = responses.shift();
    assert.ok(response, 'Unexpected model call');
    const data = typeof response === 'function' ? response(JSON.parse(body.messages[1].content[0].text)) : response;
    return Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });
  } });
  return { ai, queries };
}

test('a fast food order from the food view retains four estimates after saving, even when search returns no hits', async () => {
  const { ai, queries } = mockMeal([
    { route: 'log', kind: 'food', description: order, product: examples.map(item => '肯德基' + item.name) },
    { items: examples.map(item => ({ ...item, kind: 'food', product: true, sourceMatch: 'unverified',
      nutrition: { kcal: 9999 }, label: { basis: 'g', values: { kcal: 9999 } } })) },
  ]);
  const { facts, byId } = journalContext({ day, records: [], view: 'food' });
  const reply = await ai.ask({ question: order, facts, history: [], scope: 'day', lang: 'zh' });
  assert.equal(queries.length, 4);
  assert.equal(reply.action.kind, 'both');
  const preview = await resolveAction(reply, byId, () => assert.fail('already estimated'));
  assert.match(preview.uncertainties[0], /同类/);
  assert.deepEqual(preview.items.map(amountUnit), ['g', 'g', 'g', 'mL']);
  assert.deepEqual(preview.items.map(item => intake(item).kcal), [618, 271, 190, 170]);
  for (const item of preview.items) {
    assert.equal(item.estimateTier, 'category_estimate');
    assert.ok(item.fallbackLabel);
    assert.deepEqual(item.sources, []);
    assert.equal(item.label, undefined);
  }
  await saveRecord({ account: 'combo', id: 'log', day, items: preview.items });
  const saved = await recordsFor('combo');
  assert.deepEqual(saved[0].items, preview.items);
  const totals = summarize(saved);
  assert.deepEqual(totals.kcal, { value: 1249, known: 4, total: 4 });
  assert.equal(totals.fluid.value, 400);
  assert.equal(totals.protein.known, 4);
});

test('direct re-estimation keeps each product citation separate and ordinary food unchanged', async () => {
  const { ai, queries } = mockMeal([
    { publicProduct: [{ brand: 'Sample', product: 'burger', note: 'private' }, 'Sample cola', 'Sample cola'] },
    ({ webFacts }) => {
      assert.deepEqual(webFacts.map(f => f.product), ['Sample burger', 'Sample cola']);
      return { items: [
        { ...examples[0], kind: 'food', product: true, sourceMatch: 'partial', sourceIds: ['web-source-1'], nutrition: { kcal: 520 } },
        { ...examples[1], kind: 'food', product: true, sourceMatch: 'unverified', sourceIds: ['web-source-1'] },
        { ...examples[3], kind: 'drink', product: true, sourceMatch: 'exact', sourceIds: ['web-source-2'], nutrition: { kcal: 0 } },
        { name: 'Rice', kind: 'food', served: 100, nutrition: { kcal: 129 } },
      ] };
    },
  ], query => {
    const burger = query.includes('burger');
    return Response.json({ results: [{ url: 'https://example.com/' + (burger ? 'burger' : 'cola'),
      summary: burger ? 'Burger 520 kcal' : 'Cola 0 kcal' }] });
  });
  const result = await ai.estimate({ kind: 'drink', source: 'text', note: 'burger, popcorn chicken, cola and rice. private' });
  assert.deepEqual(queries, ['Sample burger nutrition facts ingredients', 'Sample cola nutrition facts ingredients']);
  assert.deepEqual(result.items.map(i => i.estimateTier), ['verified_partial', 'category_estimate', 'verified', 'ai_estimate']);
  assert.deepEqual(result.items.map(i => i.sources.map(s => s.url)), [['https://example.com/burger'], [], ['https://example.com/cola'], []]);
  assert.deepEqual(result.items.map(i => i.nutrition.kcal), [520, 271, 0, 129]);
  assert.equal(result.items[0].nutrition.sodium, null);
});

test('unavailable search uses a named equivalent beyond the local catalog and applies each fraction once', async () => {
  const { ai } = mockMeal([
    { publicProduct: 'Example seafood pasta' },
    { items: [
      { name: 'Example seafood pasta', kind: 'food', product: true, sourceMatch: 'unverified', served: 280,
        servingFraction: 0.5, categoryEstimate: { name: 'Seafood pasta', kcal: 150, protein: 8, carbs: 20, fat: 4 } },
      { name: '中可', served: 400, consumed: 100 },
    ] },
  ], () => Response.json({}, { status: 503 }));
  const { items } = await ai.estimate({ source: 'text', kind: 'both', note: 'Half a portion of Example seafood pasta and a quarter of a cola' });
  const [pasta, cola] = items.map(item => estimatedItem(item));
  assert.equal(pasta.fallbackLabel, 'Seafood pasta');
  assert.equal(pasta.nutrition.kcal, 420);
  assert.equal(intake(pasta).kcal, 210);
  assert.equal(intake(pasta).protein, 11.2);
  assert.equal(intake(applyPortion(pasta, { kind: 'amount', value: 70, unit: 'g' })).kcal, 105);
  assert.equal(cola.kind, 'drink');
  assert.equal(intake(cola).fluid, 100);
  assert.equal(intake(cola).kcal, 42.5);
});

test('a few fries do not inherit the entire menu serving when food data describes a package',async()=>{
  const name='甲牌薯条（五六根）';
  const lookup={product:'甲牌薯条',matches:[{
    fact:{id:'one',product:'甲牌薯条',text:'甲牌薯条 75g 226 kcal'},link:{url:'https://example.org/fries',title:'甲牌薯条'},
  }]};
  const raw={name,kind:'food',served:75,consumed:null,product:true,sourceMatch:'partial',sourceIds:['one'],nutrition:{kcal:226}};
  for (const weight of [18,null,999]) {
    let request;
    const {ai}=mockMeal([{items:[raw]},data=>{request=data;return {items:[{id:0,grams:weight}]}}]);
    const result=await ai.estimate({source:'text',kind:'food',lang:'zh',note:'晚餐和朋友分了甲牌薯条，我只吃了五六根'},lookup);
    const item=estimatedItem(result.items[0]);
    assert.equal(item.served,75);
    assert.equal(item.consumed,weight===18?18:null);
    assert.equal(item.sources.length,1);
    assert.doesNotMatch(JSON.stringify(request),/朋友|晚餐|example\.org/);
    if (weight===18) {
      assert.equal(Math.round(intake(item).kcal),54);
      assert.match(result.uncertainties.join(''),/估算/);
    } else assert.equal(intake(item).kcal,null);
  }
  const {ai}=mockMeal([{items:[{...raw,consumed:20}]}]);
  const stated=await ai.estimate({source:'text',kind:'food',note:'薯条五六根，称过了20克'},lookup);
  assert.equal(estimatedItem(stated.items[0]).consumed,20);
});

test('an unrelated search result is not evidence even when returned by the right query',async()=>{
  const { ai }=mockMeal([
    {publicProduct:['甲牌汉堡','乙牌薯条']},
    {items:['甲牌汉堡','乙牌薯条'].map((name,index)=>({
      name,kind:'food',product:true,sourceMatch:'exact',served:100,nutrition:{kcal:270},
      sourceIds:['web-source-'+(index+1)],
    }))},
  ],()=>Response.json({results:[{url:'https://example.org/burger',title:'甲牌汉堡',snippet:'甲牌汉堡每100克270千卡'}]}));
  const {items}=await ai.estimate({kind:'both',source:'text',note:'甲牌汉堡和乙牌薯条'});
  assert.deepEqual(items.map(item=>item.estimateTier),['verified','category_estimate']);
  assert.equal(items[1].nutrition.kcal,312);
  assert.deepEqual(items[1].sources,[]);
});

test('a different cup size, temperature or milk cannot verify a translated coffee',()=>{
  for (const product of ['Large iced latte','Small hot latte','Small iced oat latte']) {
    const matches=[{fact:{id:'one',product,text:product+' 180 kcal'},link:{url:'https://example.org/latte'}}];
    const [item]=cleanEstimate({items:[{name:'小杯冰全脂奶拿铁',served:300,kind:'drink',product:true,
      sourceMatch:'exact',sourceIds:['one'],nutrition:{kcal:180}}]},'drink',matches);
    assert.deepEqual(item.sources,[],product);
    assert.equal(item.estimateTier,'category_estimate');
  }
});

test('drink options stay with their own serving, and a cola-flavored dish is still food', () => {
  const items = cleanEstimate({ items: [
    { name: '可乐鸡翅', kind: 'food', served: 100, nutrition: { kcal: 210 } },
    { name: '无糖可乐', kind: 'drink', served: 330 },
    { name: '中杯可乐', kind: 'drink' },
    { name: '冰美式', kind: 'drink', size: 'large' },
  ] }, 'food', [], false, { note: '可乐鸡翅、330mL无糖可乐、中杯可乐和大杯冰美式' });
  assert.deepEqual(items.map(i => i.kind), ['food', 'drink', 'drink', 'drink']);
  assert.deepEqual(items.map(i => i.served), [100, 330, 350, 450]);
  assert.deepEqual(items.slice(1).map(i => i.fallbackCategory), ['zero_cola', 'cola', 'americano']);
  assert.equal(items[1].nutrition.kcal, 0);
  assert.ok(items[2].nutrition.sugar > 0);
});

test('a missing equivalent triggers one retry for only unresolved foods without changing any portions or verified items', async () => {
  let retried;
  const { ai } = mockMeal([
    { publicProduct: 'Sample menu' },
    { items: [
      { name: 'Fries', kind: 'food', served: 130, sourceMatch: 'exact', sourceIds: ['web-source-1'], nutrition: { kcal: 410 } },
      { name: 'Sample wontons', kind: 'food', served: 250, consumed: 125, sourceMatch: 'unverified', nutrition: { kcal: 999 } },
      { name: 'Sample noodles', kind: 'food', served: 300, sourceMatch: 'unverified' },
    ] },
    data => {
      retried = data;
      return { items: [
        { id: 2, name: 'Egg noodles', kcal: 140, protein: 5, carbs: 25, fat: 2 },
        { id: 1, name: 'Pork wontons', served: 400, kcal: 200, protein: 10, carbs: 22, fat: 8 },
      ] };
    },
  ], () => Response.json({ results: [{ url: 'https://example.com/fries', summary: 'Fries 410 kcal' }] }));
  const { items } = await ai.estimate({ source: 'text', kind: 'food', note: 'Sample menu with private notes' });
  assert.deepEqual(retried, [{ id: 1, name: 'Sample wontons', served: 250 }, { id: 2, name: 'Sample noodles', served: 300 }]);
  assert.deepEqual(items.map(i => intake(estimatedItem(i)).kcal), [410, 250, 420]);
  assert.deepEqual(items.map(i => i.sources.length), [1, 0, 0]);
  assert.equal(items[1].fallbackLabel, 'Pork wontons');
});

test('a label wins over a generic recipe and an invalid or unidentified reference stays unknown', () => {
  const [labeled] = cleanEstimate({ items: [{ name: '薯片', served: 50, label: { basis: 'g', values: { kcal: 480 } } }] });
  assert.equal(intake(estimatedItem(labeled)).kcal, 240);
  assert.equal(labeled.fallbackLabel, undefined);
  const [unidentified] = cleanEstimate({ items: [{ name: 'Mystery special', served: 100, sourceMatch: 'unverified',
    categoryEstimate: { name: 'Unknown', kcal: 9999, protein: 12, fat: 35, carbs: 98 } }] }, 'food', []);
  assert.equal(unidentified.nutrition.kcal, null);
  assert.equal(unidentified.estimateTier, 'unverified');
});
