import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { saveRecord, recordsFor, setLocal, getLocal } from '../src/local.js';
import { syncAccount, recordLocalSettingTime, mergeRecipes } from '../src/sync.js';
import { applyLabelUpdate, applyPortion, estimatedItem, journalContext, resolveAction, resolveOperations } from '../shared/journal-context.js';
import { servingNutrition, intake, summarize, readLabel, proposedChange } from '../shared/nutrition.js';
import { inferDrinkCategory } from '../shared/drink.js';
import { supplementTypes, detectSupplement, changeUnitWeight, supplementItem, recipesFor, readyRecipe, recipeFromItem, putRecipe, findRecipe, withReference } from '../shared/supplements.js';
import { localChange, taskFor, confirmationSteps, revisePreview, pendingDecision } from '../shared/conversation.js';
import { createMealAI, cleanEstimate } from '../server/deepseek.js';
import { publicQuery } from '../server/products.js';
import { quickLog } from '../shared/quick-log.js';
import { planLocalTurn } from '../src/planTurn.js';
import { taskAfterTurn, continuedLogDay } from '../shared/conversation.js';

const whey = { name: '甲牌乳清', grams: 30, values: { kcal: 120, protein: 24 } };
const settings = { sports: { powder: whey } };
const day = '2026-12-12';
const context = (opts = {}) => journalContext({ day, view: 'day', records: [], settings, ...opts });
const approx = (a,b) => assert.ok(Math.abs(a-b) < 1e-8, a + ' vs ' + b);
function simulated(classification, outputs = [], results = []) {
  const calls = [];
  const replies = [classification, ...outputs];
  const ai = createMealAI({ key: 'test', fetcher: async (url, req) => {
    const data = JSON.parse(req.body);
    calls.push(data);
    if (url.endsWith('/search')) return Response.json({ results });
    const output = replies.shift();
    assert.ok(output, 'unexpected call');
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
  } });
  const ask = (question, opts = {}, history = []) => ai.ask({ question, facts: context({ ...opts, question }).facts, history, scope: 'day', lang: 'zh' });
  return { calls, ask };
}

test('grams round-trip without rounding the scoop count, even below 0.05 scoop', () => {
  for (let grams = 1; grams <= 500; grams++) {
    const item = supplementItem('powder', null, 'zh', whey, { grams });
    approx(intake(item).kcal, grams * 4);
    approx(intake(item).protein, grams * 0.8);
    approx(intake(item).fluid, 0);
  }
});

test('a corrected scoop weight preserves the weighed dose, but an explicit scoop count replaces it',()=>{
  const label={basis:'g',values:{kcal:400,protein:72}};
  const item=supplementItem('powder',null,'zh',{...whey,label},{grams:45});
  const revised=changeUnitWeight(item,25);
  approx(revised.consumed,1.8);
  approx(intake(revised).protein,32.4);
  approx(intake(revised).kcal,180);
  const weighed=applyPortion(revised,{kind:'amount',value:30,unit:'g'});
  const smaller=changeUnitWeight(weighed,20);
  approx(smaller.consumed,1.5);
  approx(intake(smaller).kcal,120);
  const byScoop=applyPortion(smaller,{kind:'amount',value:2,unit:smaller.unit});
  const larger=changeUnitWeight(byScoop,40);
  assert.equal(larger.consumed,2);
  approx(intake(larger).kcal,320);
  const one=changeUnitWeight(supplementItem('powder',1,'zh',{...whey,label}),40);
  assert.equal(one.consumed,1);
  assert.equal(intake(one).kcal,160);
  const temporary=changeUnitWeight(revised,null);
  assert.equal(temporary.consumed,null);
  approx(changeUnitWeight(temporary,30).consumed,1.5);
});

test('unit-aware label patches and partial nutrient edits', () => {
  const item = supplementItem('powder', 1, 'zh', whey);
  const patch = applyLabelUpdate(item, { basis: 'g', values: { kcal: 380, protein: 70 }, consumed: 30 });
  assert.equal(patch.consumed, 1);
  assert.equal(intake(patch).kcal, 114);
  assert.equal(intake(applyLabelUpdate(patch, { basis: 'g', values: { protein: 76 } })).kcal,114);
  assert.equal(applyLabelUpdate(item, { basis: 'mL', values: { kcal: 1 } }), null);
  assert.equal(proposedChange('我吃了2袋', item), null);
  approx(intake(applyPortion(item, { kind: 'amount', unit: 'g', value: 40 })).kcal,160);
  const mixed = supplementItem('creatine', null, 'zh', { grams: 10, values: { creatine: 4, kcal: 24 } }, { grams: 10 });
  assert.equal(intake(mixed).kcal,24);
});

test('double a cup without losing caffeine, then apply a zero caffeine label', () => {
  const cup = { kind: 'drink', served: 400, consumed: 200, fixedCaffeine: 120, label: { basis: 'mL', values: { kcal: 30 } } };
  assert.equal(intake(applyPortion(cup, { kind: 'fraction', value: 2 })).caffeine,240);
  const next = applyLabelUpdate(cup, { basis: 'mL', values: { caffeine: 0 } });
  assert.equal(intake(next).caffeine,0);
  assert.equal(intake(next).kcal,60);
  assert.equal(pendingDecision({ consumed: null }), 'pending');
});

test('label basis, decimal commas, printed bounds, calories and saturated fat', () => {
  const label = readLabel('净含量100g\n每份30g\n能量120千卡\n蛋白质24克');
  assert.equal(label.confirmed, true);
  assert.equal(label.values.kcal,400);
  assert.equal(label.values.protein,80);
  assert.equal(readLabel('净含量100g\n每份\n能量100千卡').confirmed,false);
  assert.equal(readLabel('每100g\n蛋白质7,5g\n钠 <10mg').values.protein,7.5);
  assert.equal(readLabel('每100g\n钠 <10mg').values.sodium,undefined);
  const en = readLabel('Serving size 30 g\nCalories 120\nSaturated Fat 2g\nTotal Fat 6g');
  assert.equal(en.values.kcal,400);
  assert.equal(en.values.fat,20);
  assert.equal(readLabel('每份30g 每100g\n能量120千卡').confirmed,false);
});

test('a package header must specify one reference amount and one unit', () => {
  const scoop = readLabel('Serving size 1 scoop (30 g)\nCalories 120\nProtein 24 g');
  assert.ok(scoop.confirmed);
  assert.equal(scoop.servingSize, 30);
  assert.equal(scoop.values.kcal, 400);
  assert.equal(readLabel('净含量100克 每份(30克) 能量120千卡').values.kcal, 400);
  for (const text of [
    '每100克 每100毫升 能量50千卡', '每份 100克 每100毫升 热量50千卡',
    'Serving size 1 scoop (30 g) Per 100 g\nProtein 24g',
    '每份 20g 每份 40g 蛋白质 6g', '净含量\n100g\n蛋白质 5g',
  ]) assert.equal(readLabel(text).confirmed, false, text);
});

test('a missing nutrient never borrows the next column, and printed kcal take priority over rounded kJ', () => {
  const label = readLabel('每100克\n能量 1600kJ / 380 kcal\n无糖 蛋白质 — 碳水化合物 65克\n钠≤12毫克 脂肪4克');
  assert.deepEqual(label.values, { kcal:380, carbs:65, fat:4 });
  assert.deepEqual(readLabel('Per 100 mL\nProtein N/A Fat 2g\nAdded sugars 1g\nSodium 40mg').values, {fat:2,sodium:40});
  assert.equal(readLabel('每100g 蛋白质 12g 乳糖 4g').values.sugar, undefined);
  assert.equal(readLabel('每100克，能量1000千焦，糖3.5克').values.sugar,3.5);
});

test('dry supplements do not inherit coffee, servings or hydration', async () => {
  for (const name of ['摩卡味蛋白粉','拿铁味增肌粉','乳清蛋白粉','Mass gainer']) {
    const [raw] = cleanEstimate({ items: [{ name }] }, 'drink', [], true);
    assert.equal(raw.kind,'supplement');
    assert.equal(raw.unit,'g');
    assert.equal(intake(estimatedItem(raw)).fluid,0);
    assert.equal(intake(estimatedItem(raw)).caffeine,null);
  }
  assert.equal(inferDrinkCategory('soda water'),'sparkling_water');
  assert.equal(inferDrinkCategory('幽兰拿铁'),'light_milk_tea');
  assert.equal(intake({kind:'drink',unit:'g',consumed:50}).fluid,0);
  const powder = withReference(supplementItem('gainer',1.5,'zh'));
  const milk = {kind:'drink',served:250,consumed:150,nutrition:{ kcal:150 }};
  await saveRecord({account:'shake',id:'shake',day,items:[powder,milk]});
  const total = summarize(await recordsFor('shake'));
  assert.equal(total.fluid.value,150);
  approx(total.kcal.value,385*0.75+90);
});

test('supplement preset overrides a drink classification and allows a later package label', async () => {
  const { ask, calls } = simulated({ route: 'preset', kind: 'drink' });
  const reply = await ask('帮我创建一个乙牌增肌粉的快捷标签，先不记');
  assert.equal(reply.action.type,'supplement_preset');
  assert.equal(reply.action.kind,'gainer');
  assert.equal(reply.action.product,'乙牌增肌粉');
  assert.equal(calls[1].query,'乙牌增肌粉 营养成分表 配料');
  const preview = await resolveAction(reply,new Map(),null,settings,'zh');
  assert.equal(readyRecipe(preview.items[0]),false);
  const weighed = localChange('一勺50克',preview.items[0],preview.type);
  const item = localChange('每100克，能量380千卡，蛋白质24克，碳水65克',weighed,preview.type);
  assert.equal(readyRecipe(item),true);
  const profile = putRecipe(settings,'gainer',recipeFromItem(item));
  const log = await resolveAction({action:{type:'supplement',kind:'gainer',count:1.5}},new Map(),null,profile,'zh');
  assert.equal(intake(log.items[0]).kcal,285);
  assert.equal(intake(log.items[0]).fluid,0);
});

test('active task survives unrelated turns and resolves a variant without logging', async () => {
  const task = taskFor({ type:'supplement_preset',items:[supplementItem('gainer',1,'zh',{name:'乙牌增肌粉'})] });
  const { ask } = simulated({route:'clarify'});
  const reply = await ask('巧克力味的',{task});
  assert.equal(reply.action.type,'supplement_preset');
  assert.equal(reply.action.product,'乙牌增肌粉 巧克力味');
});

test('reviewed package search and unsupported estimates remain distinct', async () => {
  const { ask } = simulated({ route:'supplement_preset',kind:'powder',product:'乙牌蛋白粉' },
    [{basis:'g',values:{kcal:400,protein:80},gramsPerUnit:30,ids:['web-source-1']},{accept:true}],
    [{url:'https://example.org/label',snippet:'乙牌蛋白粉 每勺 30g 每100g 400kcal 蛋白质80g'}]);
  const preview = await resolveAction(await ask('乙牌蛋白粉存为常用'),new Map(),null,settings,'zh');
  assert.equal(intake(preview.items[0]).kcal,120);
  assert.ok(preview.items[0].sources.length);
  const [bad] = cleanEstimate({items:[{name:'其他产品',served:50,nutrition:{kcal:9999},sourceMatch:'exact',sourceIds:['web-source-1']}]},'food',
    [{fact:{id:'web-source-1',text:'Test'},link:{url:'https://example.org'}}]);
  assert.equal(bad.sources.length,0);
  const { ask: drink } = simulated({route:'preset',kind:'drink',description:'轻饮'},[{items:[{name:'轻饮',served:500,label:{basis:'mL',values:{kcal:30}}}]}]);
  const result = await resolveAction(await drink('保存轻饮标签'),new Map());
  assert.equal(intake(result.items[0]).kcal,150);
});

test('multiple recipes retain legacy data, choice and history', async () => {
  const profile = putRecipe(settings,'powder',{name:'乙牌',grams:40,values:{kcal:180,protein:25}});
  assert.equal(recipesFor(profile,'powder').length,2);
  assert.equal(findRecipe(profile,'powder'),null);
  const { ask } = simulated({route:'supplement',kind:'powder',count:1});
  const pick = await ask('记一勺蛋白粉',{settings:profile});
  assert.equal(pick.action,undefined);
  assert.ok(pick.quickReplies.includes('乙牌'));
  const chosen = await simulated({route:'clarify'}).ask('乙牌',{settings:profile,task:pick.task});
  const item = (await resolveAction(chosen,new Map(),null,profile)).items[0];
  assert.equal(intake(item).kcal,180);
  const edited = putRecipe(profile,'powder',{...recipeFromItem(item),values:{kcal:200,protein:30}});
  assert.equal(findRecipe(edited,'powder','乙牌').values.kcal,200);
  assert.equal(intake(item).kcal,180);
  const after = putRecipe(edited,'powder',{id:'legacy-powder',deleted:true});
  assert.equal(recipesFor(after,'powder').length,1);
  const gram = withReference(supplementItem('powder',null,'zh',{}, {grams:35}));
  assert.equal(recipeFromItem(gram).label.values.kcal,400);
});

test('a nutrition question cannot turn into a log and a missing operation cannot silently vanish', async () => {
  const {ask} = simulated({route:'log',kind:'food',description:'增肌粉'},[{answer:'需要每勺克重',ids:[]},{accept:true}]);
  assert.equal((await ask('增肌粉每勺多少热量？')).action,undefined);
  const multi = simulated({route:'multi',operations:[{route:'water',ml:500},{route:'log',kind:'food',description:'香蕉'}]});
  assert.ok((await multi.ask('帮我记一杯水和一根香蕉')).answer);
  assert.deepEqual(await resolveOperations({operations:[{action:{type:'water',ml:200}},{change:{id:'invalid'}}]},new Map()),[]);
  assert.equal(revisePreview({items:[{id:1}]},{type:'remove_item',items:[{id:1}]}),null);
  const extreme = simulated({route:'clarify'});
  assert.equal((await extreme.ask('记25勺蛋白粉')).action,undefined);
});

test('an explicit non-intake can remove one reviewed line while another changes, never add a new one',async()=>{
  const preview={type:'log',items:quickLog('150克米饭和一杯拿铁',{day,lang:'zh'}).items};
  const rice={route:'record',change:{id:'item-1',kind:'amount',value:200,unit:'g',served:200}};
  const coffee={route:'remove_item',removeItem:{id:'item-2'}};
  const q='不过米饭这次多了五十克，咖啡没喝。';
  const safe={route:'multi',operations:[rice,coffee]};
  const responses=[{answer:'没有改动。',ids:[]},{accept:true}];
  const review={preview,pendingItems:preview.items};
  const changed=await simulated(safe,responses).ask(q,review);
  assert.equal(changed.operations?.[0].change.value,200);
  assert.equal(changed.operations[1].removeItem.id,'item-2');
  for(const [question,ops] of [
    [q,[rice,{route:'water',ml:200}]], [q,[rice,{route:'delete_entry',id:'item-2'}]],
    [q,[rice,{route:'remove_item',id:'item-3'}]],[q,[rice,{route:'remove_item',id:'item-1'}]],
    ['如果米饭这次多了五十克，咖啡没喝呢？',[rice,coffee]],
    ['先别记，米饭多了五十克，咖啡没喝',[rice,coffee]],
  ]) {
    const denied=await simulated({route:'multi',operations:ops},responses).ask(question,review);
    assert.equal(denied.operations,undefined,question);
    assert.equal(denied.change,undefined,question);
  }
});

test('a mistaken write classification cannot override a refusal, hypothetical or diary question',async()=>{
  const water={route:'water',ml:300};
  const food={route:'log',kind:'food',description:'两个鸡蛋'};
  const change={route:'record',change:{id:'item-1',kind:'amount',unit:'g',value:100}};
  const current={id:'egg',day,name:'鸡蛋',created:1,items:[{id:'e',name:'鸡蛋',kind:'food',served:50,consumed:50,nutrition:{kcal:70}}]};
  const draft={answer:'按你已确认的记录回答。',ids:[],quickReplies:['帮我记两颗鸡蛋','换一个话题'],
    suggestedLog:{kind:'food',description:'鸡蛋',label:'记录鸡蛋'}};
  for(const [q,route] of [
    ['我没喝这300毫升水',water],['我没有吃两个鸡蛋',food],['今天还没吃鸡蛋',food],
    ['先别把这两个鸡蛋记到今天',food],['这次不要记鸡蛋，我就问问',food],
    ['我刚才记过两个鸡蛋了吗？',food],['昨晚吃了什么，喝了什么？',food],
    ['只看看，别动我之前的记录',change],['不要改鸡蛋的量',change],['别删这顿饭',{route:'delete_entry',id:'item-1'}],
    ['吃两个鸡蛋合适吗？',food],['要是喝了300毫升水呢？',water],
    ['如果再吃一个鸡蛋，喝300毫升水呢？',{route:'multi',operations:[food,water]}],
    ["I didn't drink 300ml of water.",water],['Did I log two eggs yesterday?',food],
    ['Do not change the eggs',change],['Should I log two eggs?',food],
    ['就问问，两个鸡蛋呢',food],['我就随口问一下，两个蛋改成三个',change],
    ['打个比方，我吃了两个鸡蛋',food],['随便问问，去掉鸡蛋呢',{route:'remove_item',id:'item-1'}],
    ['Just curious, leave it in.',change],['I’m only asking about two eggs.',food],
    ['Just an example, I had two eggs.',food],
  ]) {
    const {ask}=simulated(structuredClone(route),[draft,{accept:true}]);
    const result=await ask(q,{current});
    assert.ok(result.answer,q);
    for(const key of ['action','change','operations','deleteEntry','removeItem','suggestedLog']) assert.equal(result[key],undefined,q+' '+key);
    assert.ok(!result.quickReplies?.some(v=>/帮我记/.test(v)),q);
  }
  const valid=await simulated(water).ask('能帮我记300毫升水吗？');
  assert.equal(valid.action?.ml,300);
});

test('a shortcut-only request stays a shortcut even if the model also proposes consumption',async()=>{
  const plan={route:'multi',operations:[
    {route:'supplement',kind:'powder',count:1},
    {route:'supplement_preset',kind:'powder',product:whey.name},
  ]};
  const q='一勺甲牌乳清只建一个快捷标签，今天先不要记入日记';
  const result=await simulated(plan).ask(q);
  assert.equal(result.action?.type,'supplement_preset');
  assert.equal(result.action?.count,undefined);
  assert.equal(result.operations,undefined);
});

test('search boundaries and context selection', async () => {
  const {ask,calls} = simulated({route:'clarify',missing:'product'});
  await ask('帮我查一下样品拿铁，我体重70公斤');
  assert.doesNotMatch(calls[1].query,/70|体重/);
  assert.equal(publicQuery('My phone 1234567890'), '');
  const tags = Array.from({length:40},(_,n)=>({name:'饮品'+n}));
  const ctx = context({question:'帮我记饮品39',settings:{...settings,tags}});
  assert.equal(ctx.byId.get('preset-1').item.name,'饮品39');
  assert.match(ctx.facts.find(f=>f.id==='supplement-preset-powder').text,/120 kcal/);
  assert.ok(ctx.facts.length<=25);
});

test('offline chats are retried and recipes merge independently of profile settings',async()=>{
  const account='test-sync-recipe';
  const key='chat-day-'+day;
  await setLocal(account,key,{turns:[{question:'test'}]});
  await recordLocalSettingTime(account,key,120);
  const a={id:'a',kind:'powder',updatedAt:110,name:'a'};
  const b={id:'b',kind:'gainer',updatedAt:115,name:'b'};
  await setLocal(account,'settings',{supplements:[a]});
  const requests=[];
  await syncAccount(account,{apiFetch:async(path,options)=>{
    requests.push([path,options]);
    return {settings:{settings:{updatedAt:200,value:{waterGoal:2000}},'recipe-b':{updatedAt:115,value:b}}};
  }});
  const saved=await getLocal(account,'settings');
  assert.equal(saved.waterGoal,2000);
  assert.deepEqual(saved.supplements,[b,a]);
  assert.ok(requests.some(([path])=>path==='/settings/'+key));
  assert.ok(requests.some(([path])=>path==='/settings/recipe-a'));
  assert.equal(mergeRecipes([a],[{...a,deleted:true,updatedAt:130}])[0].deleted,true);
});

test('a retry after a recipe error does not log intake twice',async()=>{
  const once=confirmationSteps();
  let logs=0;
  await once('log',async()=>logs++);
  await assert.rejects(once('recipe',async()=>{throw Error('unavailable');}));
  await once('log',async()=>logs++);
  await once('recipe',async()=>{});
  assert.equal(logs,1);
});

test('each registered supplement supports the same recipe and intake contract in both languages',async()=>{
  for (const [kind,spec] of Object.entries(supplementTypes)) {
    for (const lang of ['en','zh']) {
      const [name,unit] = spec[lang];
      assert.equal(detectSupplement(name),kind);
      const values=Object.fromEntries(spec.required.map(key=>[key,5]));
      const base=supplementItem(kind,1,lang,{name,values});
      assert.equal(base.unit,unit);
      assert.ok(readyRecipe(base));
      const profile=putRecipe({},kind,recipeFromItem(base));
      const action={type:'supplement',kind,count:2};
      const result=await resolveAction({action},new Map(),null,profile,lang);
      for (const key of spec.required) assert.equal(intake(result.items[0])[key],10);
      assert.ok(!readyRecipe(supplementItem(kind,1,lang)));
    }
  }
});

test('changing a scoop weight scales only estimates and preserves one-unit serving across edits',()=>{
  const item=withReference(supplementItem('powder',1,'zh',{values:{protein:18}}));
  const next=changeUnitWeight(supplementItem('powder',1,'zh',recipeFromItem(item)),40);
  assert.equal(intake(next).protein,18);
  assert.equal(intake(next).kcal,160);
  const twice=applyPortion(next,{kind:'amount',unit:'勺',value:2});
  assert.equal(intake(twice).kcal,320);
  assert.equal(intake(applyPortion(twice,{kind:'fraction',value:0.5})).kcal,80);
  assert.deepEqual(servingNutrition({served:200,nutritionBasis:100,nutrition:{kcal:100,fat:null,protein:5}}),
    {kcal:200,fat:null,protein:10});
});

test('brand in the supplement view carries through shortcut creation and an explicit later amount',async()=>{
  const first=await simulated({route:'clarify'}).ask('我吃的是康比特',{view:'powder'});
  assert.equal(first.task.product,'康比特蛋白粉');
  const preset=await simulated({route:'preset',kind:'drink'}).ask('创建快捷标签',{task:first.task});
  assert.equal(preset.action.type,'supplement_preset');
  const task={intent:'recipe_saved',product:'甲牌乳清',kind:'powder'};
  const reply=await simulated({route:'clarify'}).ask('刚刚喝了一勺半',{task});
  assert.equal(reply.action.count,1.5);
  assert.equal(reply.action.product,task.product);
  const item=(await resolveAction(reply,new Map(),null,settings)).items[0];
  assert.equal(intake(item).kcal,180);
});

test('promoting an estimate uses the original user portions instead of halving an estimated answer twice',async()=>{
  const question='我晚上嗦了碗牛肉面，汤我一口都没喝，就吃了一半的面，牛肉都吃了。先帮我估一下，不用记。';
  const history=[{question,answer:'半份熟面约 100–130 g，牛肉 60–80 g'}];
  const food={route:'log',kind:'both',description:'牛肉面半份（约100–130g熟面，牛肉60–80g，汤未喝）'};
  const drink={route:'log',kind:'drink',description:'无糖可乐 半瓶（约250 mL）'};
  const beverage={items:[{name:'无糖可乐',kind:'drink',served:500,consumed:250,nutrition:{kcal:0}}]};
  const result=await simulated({route:'multi',operations:[food,drink]},[beverage])
    .ask('那就照这个记一下，另外还有半瓶无糖可乐。',{},history);
  assert.equal(result.combine,true);
  assert.match(result.operations[0].action.description,/牛肉面.*没喝.*一半的面.*牛肉都吃了/);
  assert.doesNotMatch(result.operations[0].action.description,/130|可乐|不用记/);
  assert.equal(result.operations[1].estimate.items[0].consumed,250);
  const fresh=await simulated(food).ask('另外帮我记份午饭',{},history);
  assert.equal(fresh.action.description,food.description);
});

test('two model operations for a mixed meal form one review unless they belong to separate meals',async()=>{
  const response={route:'multi',operations:[
    {route:'log',kind:'food',description:'牛肉面'},{route:'log',kind:'drink',description:'半瓶无糖可乐'},
  ]};
  for(const [q,combine] of [
    ['那就照这个记一下，另外还有半瓶无糖可乐。',true],
    ['午餐牛肉面，配了半瓶无糖可乐',true],
    ['中午吃牛肉面，晚上喝半瓶无糖可乐',false],
    ['牛肉面和半瓶无糖可乐分两笔记',false],
    ['昨天吃牛肉面，今天喝了半瓶无糖可乐',false],
  ]) {
    const beverage={items:[{name:'无糖可乐',kind:'drink',served:500,consumed:250,nutrition:{kcal:0}}]};
    const result=await simulated(response,[beverage]).ask(q);
    assert.equal(Boolean(result.combine),combine,q);
    assert.equal(result.operations.length,2);
  }
});

test('a shake misrouted as one beverage still gets a separate scoop-based powder and a single liquid',async()=>{
  const q='今儿练完吃了两根香蕉，用一盒250ml纯牛奶冲了一勺半乳清，包装说每勺30克，里面蛋白质24克。帮我记上。';
  const food={route:'log',kind:'food',description:'两根香蕉'};
  const mixed={route:'log',kind:'drink',description:'一盒250mL纯牛奶冲一勺半乳清蛋白粉（每勺30克，蛋白质24克/勺）',product:'乳清蛋白粉'};
  const milk={name:'纯牛奶',kind:'drink',served:250,nutrition:{kcal:150,protein:8}};
  const fruit={name:'香蕉（2 根）',kind:'food',served:240,nutrition:{kcal:214,protein:2.6}};
  for(const ops of [[food,mixed],[food,{...mixed,kind:'both'}],[food,{route:'supplement',kind:'powder',count:1.5},{route:'log',kind:'drink',description:'250mL纯牛奶'}]]) {
    const reply=await simulated({route:'multi',operations:ops},[{items:[milk]}]).ask(q,{settings:{}});
    assert.equal(reply.combine,true);
    const result=await resolveOperations(reply,new Map(),async()=>({items:[fruit]}),{},'zh');
    assert.equal(result.length,1);
    assert.equal(result[0].items.length,3);
    const item=kind=>result[0].items.find(i=>i.kind===kind);
    assert.equal(item('drink').consumed,250);
    assert.equal(item('supplement').consumed,1.5);
    assert.equal(item('supplement').gramsPerUnit,30);
    assert.equal(intake(item('supplement')).protein,36);
  }
});

test('a skipped meal does not negate a separately described intake or provide its time',async()=>{
  const question='今天中午不是吃了两份饭哈，是一碗饭加上一份番茄炒蛋。早饭没吃。';
  const response={route:'clarify',missing:'item',clarifyQuestion:'要记这顿吗？'};
  const reply=await simulated(response).ask(question);
  assert.match(reply.action?.description??'',/一碗饭.*一份番茄炒蛋/);
  assert.doesNotMatch(reply.action.description,/两份饭|早饭/);
  assert.equal(reply.action.type,'log');
  const negative=await simulated(response).ask('今天中午没吃，早饭也没吃');
  assert.equal(negative.action,undefined);
});

test('a normal meal with a reported fraction can be estimated without a second request for its full weight',async()=>{
  const response={route:'clarify',missing:'portion',clarifyQuestion:'原本多重？'};
  const q='昨晚吃了份宫保鸡丁配米饭，没吃完，剩大概一半';
  assert.equal((await simulated(response).ask(q)).action?.description,q);
  for (const text of ['如果吃了半份宫保鸡丁呢？','吃了个东西，大概一半','昨晚吃了份宫保鸡丁，不知道吃了多少',
    '昨天吃了份宫保鸡丁，剩大概一半。先别记','吃了半份可能是米饭，也可能是面条']) {
    const result=await simulated(response,[{answer:'需要确认',ids:[]},{accept:true}]).ask(text);
    assert.ok(!result.action,text);
  }
});

test('inline label facts belong to the right powder and unit, not another food or a saved recipe',async()=>{
  const op={route:'supplement',kind:'powder',count:1.5};
  const input='今儿练完吃了两根香蕉，用一盒250ml纯牛奶冲了一勺半乳清，包装说每勺30克，里面蛋白质24克。帮我记上。';
  const reply=await simulated(op).ask(input,{settings:{}});
  const log=await resolveAction(reply,new Map(),null,{},'zh');
  assert.equal(log.items[0].gramsPerUnit,30);
  assert.equal(log.items[0].consumed,1.5);
  assert.equal(intake(log.items[0]).protein,36);
  assert.equal(intake(log.items[0]).kcal,null);
  const next=await simulated(op).ask('用了一勺半乳清，包装上写着每勺32克，蛋白质26克，热量125千卡。');
  const copy=await resolveAction(next,new Map(),null,settings,'zh');
  assert.equal(intake(copy.items[0]).protein,39);
  assert.equal(intake(copy.items[0]).kcal,187.5);
  assert.equal(whey.grams,30);
  assert.equal(whey.values.protein,24);
  for(const suffix of ['每份30克，蛋白质24克','一盒牛奶蛋白质8克','每勺30克，蛋白质50克',
    '每勺30克，牛奶蛋白质8克','每勺30克，麦片含蛋白质10克','每勺30克，每100克蛋白质80克']) {
    const answer=await simulated(op).ask('记一勺半乳清，'+suffix,{settings:{}});
    const draft=await resolveAction(answer,new Map(),null,{},'zh');
    assert.ok(!draft||intake(draft.items[0]).protein==null,suffix);
  }
});

test('a shake with water combines two quantities, and missing powder amounts cannot borrow from rice',async()=>{
  const reply=await simulated({route:'multi',operations:[
    {route:'supplement',kind:'powder',count:1},{route:'water',ml:250},
  ]}).ask('记录一勺蛋白粉用250毫升水冲泡');
  const list=await resolveOperations(reply,new Map(),null,settings,'zh');
  assert.equal(list.length,1);
  assert.deepEqual(list[0].items.map(item=>item.kind),['supplement','water']);
  const totals=summarize(list);
  assert.equal(totals.fluid.value,250);
  assert.equal(totals.kcal.value,120);
  const incomplete=await simulated({route:'multi',operations:[
    {route:'log',kind:'food',description:'一份米饭'},{route:'supplement',kind:'powder',count:1},
  ]}).ask('帮我记一份米饭和蛋白粉');
  assert.equal(incomplete.operations,undefined);
  assert.ok(incomplete.answer);
});

test('unmeasured English glass never gets a guessed volume in a model-proposed lunch',async()=>{
  const q='Can you log two boiled eggs and a glass of water for lunch yesterday?';
  const reply=await simulated({route:'multi',operations:[
    {route:'log',kind:'food',description:'两个水煮蛋'},{route:'water',ml:250},
  ]}).ask(q);
  const task=taskAfterTurn(null,reply,q,day,day);
  assert.equal(task?.intent,'water_amount');
  assert.deepEqual([task.day,task.period],['2026-12-11','midday']);
  assert.ok(!reply.operations);
});

test('a routed meal needing only water volume resumes without guessing, reordering, or losing other food',async()=>{
  const q='昨晚吃了一份青椒牛肉和一杯水，帮我记下来';
  const first=await simulated({route:'multi',operations:[
    {route:'log',kind:'food',description:'一份青椒牛肉'},{route:'water',ml:250},
  ]}).ask(q);
  assert.equal(first.task?.intent,'water_amount');
  assert.match(first.answer,/青椒牛肉/);
  assert.equal(first.operations,undefined);
  const task=taskAfterTurn(null,first,q,day,day);
  const active=context({task}).facts.find(f=>f.id==='active-task');
  assert.doesNotMatch(active.text,/青椒牛肉|others/);
  const turn=planLocalTurn('330',{day,todayDay:day,lang:'zh',settings,task,rows:[],view:'day'});
  assert.equal(continuedLogDay('330',task,turn.choice,day,day),'2026-12-11');
  const estimate=async(kind,note)=>{
    assert.match(note,/青椒牛肉/);
    return {items:[{kind,name:'青椒牛肉',served:200,consumed:200,nutrition:{kcal:300}}]};
  };
  const steps=await resolveOperations(turn.choice,new Map(),estimate,settings,'zh',task);
  assert.equal(steps.length,1);
  assert.deepEqual(steps[0].items.map(i=>[i.name,i.consumed]),[['青椒牛肉',200],['白水',330]]);
  const unsafe=structuredClone(task);
  unsafe.mix.others[0].action={type:'replace',id:'item-1',description:'鸡肉'};
  assert.deepEqual(await resolveOperations(turn.choice,new Map(),estimate,settings,'zh',unsafe),[]);
});

test('fallback preserves a verified caffeine amount, refuses a swapped citation and keeps true zero',async()=>{
  const matches=['冰拿铁','可乐'].map((product,i)=>({fact:{product,id:'source-'+i},link:{url:'https://example.org/'+i}}));
  const [latte,cola]=cleanEstimate({items:[
    {name:'冰拿铁',kind:'drink',served:300,sourceMatch:'partial',sourceIds:['source-0'],nutrition:{caffeine:123}},
    {name:'可乐',kind:'drink',served:300,sourceMatch:'exact',sourceIds:['source-0'],nutrition:{kcal:700}}
  ]},'both',matches);
  assert.equal(latte.nutrition.caffeine,123);
  assert.ok(latte.nutrition.kcal>0);
  assert.equal(latte.estimateTier,'category_estimate');
  assert.equal(latte.sources.length,1);
  assert.equal(cola.sources.length,0);
  assert.notEqual(cola.nutrition.kcal,700);
  assert.equal(readyRecipe({kind:'drink',name:'zero',consumed:500,served:500,nutrition:{kcal:0}}),true);
  assert.equal(readyRecipe({kind:'drink',name:'empty',consumed:500,served:500,nutrition:{}}),false);
  const [dry]=cleanEstimate({items:[{name:'拿铁味增肌粉',unit:'mL',served:500}]},'drink');
  assert.notEqual(dry.served,500);
  assert.equal(await resolveAction({action:{type:'preset'},estimate:{items:[dry]}},new Map()),null);
});

test('a blank new shortcut does not reuse the only existing brand, and a brand can follow later',async()=>{
  const result=await resolveAction({action:{type:'supplement_preset',kind:'powder'}},new Map(),null,settings,'zh');
  assert.equal(result.items[0].recipeId,undefined);
  assert.equal(readyRecipe(result.items[0]),false);
  const reply=await simulated({route:'clarify'}).ask('牌子是乙牌',{task:taskFor(result)});
  assert.equal(reply.action.product,'乙牌蛋白粉');
  assert.equal(reply.action.type,'supplement_preset');
});

test('package instructions cannot manufacture intake or replace the actual scoop count',async()=>{
  const onlyLabel=await simulated({route:'supplement',kind:'powder',grams:30}).ask('蛋白粉每勺30克');
  assert.equal(onlyLabel.action,undefined);
  const reply=await simulated({route:'supplement',kind:'powder',count:2,grams:30}).ask('蛋白粉每勺30克，我喝了两勺');
  assert.equal(reply.action.count,2);
  assert.equal(reply.action.grams,undefined);
  assert.equal(intake((await resolveAction(reply,new Map(),null,settings)).items[0]).kcal,240);
});

test('a brand, formula, flavor and scoop weight survive separate turns even if classified as a portion edit', async () => {
  const first = await simulated({route:'clarify'}).ask('康比特', {view:'gainer'});
  assert.equal(first.task?.product, '康比特增肌粉');
  const preset = await simulated({route:'supplement_preset', kind:'gainer', product:'增肌粉'})
    .ask('想做个增肌粉快捷标签',{view:'gainer',task:first.task});
  assert.equal(preset.action.product, '康比特增肌粉');
  const task = taskFor(await resolveAction(preset,new Map(),null,{},'zh'));
  const {ask,calls} = simulated({route:'record',change:{id:'item-1',kind:'amount',value:50,unit:'g'}});
  const next = await ask('巧克力味，一勺50克',{view:'gainer', task});
  assert.equal(next.action?.type,'supplement_preset');
  assert.equal(next.action.product, '康比特增肌粉 巧克力味');
  assert.equal(calls[1].query, '康比特增肌粉 巧克力味 营养成分表 配料');
  const [item] = (await resolveAction(next,new Map(),null,{},'zh')).items;
  assert.equal(item.gramsPerUnit,50);
  assert.equal(item.consumed,1);
});

test('a more specific formula keeps the brand and a flavor correction replaces the earlier one',async()=>{
  const task={intent:'supplement_preset',kind:'powder',product:'康比特蛋白粉'};
  const {ask,calls}=simulated({route:'supplement_preset',kind:'powder',product:'乳清蛋白粉',continueTask:true});
  const next=await ask('我吃的是乳清蛋白粉，巧克力味的',{task});
  assert.equal(next.action.product,'康比特乳清蛋白粉 巧克力味');
  assert.equal(calls[1].query,'康比特乳清蛋白粉 巧克力味 营养成分表 配料');
  const changed=await simulated({route:'clarify'}).ask('改成香草味',{task:{...task,product:next.action.product}});
  assert.equal(changed.action.product,'康比特乳清蛋白粉 香草味');
});

test('supplement lookup declines other brands and mismatched flavors, even after model approval', async()=>{
  for(const text of ['乙牌乳清蛋白粉 巧克力味 每100g 400kcal 蛋白质80g','甲牌乳清蛋白粉 香草味 每100g 400kcal 蛋白质80g']){
    const {ask}=simulated({route:'supplement_preset',kind:'powder',product:'甲牌乳清蛋白粉 巧克力味'},
      [{basis:'g',values:{kcal:400,protein:80},gramsPerUnit:30,ids:['web-source-1']},{accept:true}],
      [{url:'https://example.org/label',snippet:text}]);
    const reply=await ask('创建甲牌乳清蛋白粉 巧克力味的标签');
    assert.equal(reply.supplementLabel,undefined);
  }
});

test('a missing energy estimate does not override a partial label', ()=>{
  const item=supplementItem('gainer',1,'zh',{label:{basis:'g',values:{protein:25,carbs:65.7}}});
  const updated=withReference(item);
  assert.equal(updated.gramsPerUnit,50);
  assert.equal(intake(updated).protein,12.5);
  assert.equal(intake(updated).kcal,192.5);
  assert.ok(readyRecipe(updated));
  const manual=localChange('每勺热量195千卡，蛋白质13克，碳水32克',updated,'supplement_preset');
  assert.equal(intake(manual).kcal,195);
  assert.equal(intake(manual).protein,13);
  assert.equal(intake(manual).carbs,32);
});

test('a flavor-specific listing needs an explicit choice before importing its nutrition', async () => {
  const result = { url:'https://example.org/label',title:'乙牌增肌粉 450g 椰香奶茶口味',
    snippet:'产品口味：椰香奶茶味，乙牌增肌粉每100g，能量370千卡，蛋白质25g，碳水65.7g' };
  const build = () => simulated({ route:'supplement_preset',kind:'gainer',product:'乙牌增肌粉' },
    [{basis:'g',values:{kcal:370,protein:25,carbs:65.7},ids:['web-source-1']},{accept:true}], [result]);
  const first = await build().ask('帮我创建快捷标签，乙牌增肌粉');
  assert.equal(first.supplementLabel, undefined);
  assert.deepEqual(first.candidates, ['乙牌增肌粉 椰香奶茶口味']);
  const preview = {type:'log',items:[supplementItem('gainer',1,'zh',{name:'乙牌增肌粉'})],
    candidates:first.candidates,question:'记一勺乙牌增肌粉'};
  const task=taskFor(preview);
  const selected=await simulated({route:'clarify'},[{basis:'g',values:{kcal:370,protein:25,carbs:65.7},ids:['web-source-1']},{accept:true}],[result])
    .ask(first.candidates[0],{task,pendingItems:preview.items});
  assert.equal(selected.supplementLabel?.label?.values.kcal,370);
  assert.equal(selected.action.product,first.candidates[0]);
  const verified = await build().ask('创建乙牌增肌粉 椰香奶茶口味的标签');
  assert.equal(verified.supplementLabel.label.values.kcal, 370);
});

test('a per-serving webpage cannot imply one scoop or a different product type', async () => {
  for (const snippet of ['乙牌蛋白粉 每份60克，热量220千卡，蛋白质45g', '乙牌增肌粉 每勺60克，热量220千卡，蛋白质45g']) {
    const { ask } = simulated({route:'supplement_preset',kind:'powder'},
      [{basis:'unit',values:{kcal:220,protein:45},gramsPerUnit:60,ids:['web-source-1']},{accept:true}],
      [{url:'https://example.org/label',snippet}]);
    const answer = await ask('帮我创建乙牌蛋白粉的标签');
    assert.equal(answer.supplementLabel, undefined);
  }
});

test('a scoop weight must be tied to the unit in a cited excerpt',async()=>{
  for (const [text,expected] of [['净含量300克，每勺提供25克蛋白质',null],['1 scoop (300 g)',300],
    ['每勺30克，另有300克包装',null],['净含量300克，每11勺300克',null]]) {
    const snippet='乙牌蛋白粉 '+text+'，每100克，热量380千卡，蛋白质80克';
    const {ask}=simulated({route:'supplement_preset',kind:'powder'},
      [{basis:'g',values:{kcal:380,protein:80},gramsPerUnit:300,ids:['web-source-1']},{accept:true}],
      [{url:'https://example.org/label',snippet}]);
    const reply=await ask('帮我创建乙牌蛋白粉的标签');
    assert.equal(reply.supplementLabel?.grams,expected,text);
  }
});


test('a merchant title for a different brand overrides a stray matching snippet', async () => {
  const { ask } = simulated({route:'supplement_preset',kind:'gainer'},
    [{basis:'g',values:{protein:25,carbs:65},ids:['web-source-1']},{accept:true}],
    [{url:'https://example.org/label',title:'另一品牌 乳清蛋白 增肌粉450g',
      snippet:'相关产品 乙牌增肌粉 450g 每100g蛋白质25g碳水65g'}]);
  const answer=await ask('帮我创建快捷标签，乙牌增肌粉');
  assert.equal(answer.supplementLabel, undefined);
});


test('public procurement specifications are not a package or product page',async()=>{
  const {ask}=simulated({route:'supplement_preset',kind:'gainer'},
    [{basis:'g',values:{protein:25,carbs:65},ids:['web-source-1']},{accept:true}],
    [{url:'https://example.org/label',title:'学校营养品采购竞价公告',snippet:'乙牌增肌粉 每100g蛋白质25g碳水65g'}]);
  assert.equal((await ask('帮我建乙牌增肌粉的标签')).supplementLabel,undefined);
});


test('an escaped follow-up cannot cut a product or variant list in the middle of the task JSON',()=>{
  const task={intent:'supplement_preset',kind:'powder',product:'甲牌乳清',
    candidates:['A','B','C'].map(id=>id+'抹茶味'.repeat(32)),request:'"'.repeat(300)};
  const text=context({task}).facts.find(f=>f.id==='active-task').text;
  assert.ok(text.length<=940);
  assert.deepEqual(JSON.parse(text),{
    intent:task.intent,kind:task.kind,product:task.product,candidates:task.candidates,
  });
});

test('choosing a protein recipe keeps every component of the mixed drink and excludes them from follow-up facts',async()=>{
  const profile=putRecipe(settings,'powder',{name:'乙牌乳清',grams:35,values:{kcal:140,protein:28}});
  const question='一勺半蛋白粉加250毫升纯牛奶冲的，帮我记一下';
  const {ask}=simulated({route:'multi',operations:[
    {route:'supplement',kind:'powder',count:1.5},
    {route:'log',kind:'drink',description:'纯牛奶250毫升'},
  ]},[{items:[{name:'纯牛奶',kind:'drink',served:250,consumed:250,unit:'mL',nutrition:{kcal:150,protein:8}}]}]);
  const pick=await ask(question,{settings:profile});
  assert.equal(pick.task?.intent,'choose_recipe');
  const choice='乙牌乳清';
  const ctx=context({question:choice,task:pick.task,settings:profile});
  assert.doesNotMatch(ctx.facts.find(f=>f.id==='active-task').text,/纯牛奶/);
  const resolved=await simulated({route:'clarify'}).ask(choice,{task:pick.task,settings:profile});
  const list=await resolveOperations(resolved,ctx.byId,null,profile,'zh',pick.task);
  assert.equal(list.length,1);
  assert.deepEqual(list[0].items.map(i=>[i.name,i.consumed]),[['乙牌乳清',1.5],['纯牛奶',250]]);
  assert.equal(summarize(list).fluid.value,250);
  assert.equal(summarize(list).kcal.value,360);
  const unrelated=await resolveOperations({action:{type:'water',ml:200}},ctx.byId,null,profile,'zh',pick.task);
  assert.equal(unrelated[0].items.length,1);
});
