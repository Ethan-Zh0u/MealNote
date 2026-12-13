import test from 'node:test';
import assert from 'node:assert/strict';
import { quickLog } from '../shared/quick-log.js';
import { intake, summarize } from '../shared/nutrition.js';
import { portionCorrections } from '../shared/portion-correction.js';
import { adjustDrink, editWholeValue, servingInput } from '../shared/entry-input.js';
import { applyPortion, drinkPreset } from '../shared/journal-context.js';

const base = { lang:'zh', day:'2026-12-10', todayDay:'2026-12-13' };
const read = (q, extra) => quickLog(q, { ...base, ...extra });

test('a container and a spoken leftover fraction preserve both capacity and actual fluid',()=>{
  const task=read('昨儿晚上两个鸡蛋和一杯水').task;
  for(const [q,full,drank] of [
    ['水的话，杯子是五百的，剩了大概三分之一。',500,333.3],
    ['这瓶是五百毫升，我大概喝了三分之二',500,333.3],
    ['杯子是300ml的，剩了25%',300,225],
    ['The glass was 400 ml, I left a quarter of it.',400,300],
    ['500 mL, only drank half',500,250],
    ['1 L, I drank 1/4 of it',1000,250],
  ]) {
    const log=read(q,{task});
    assert.equal(log?.day,'2026-12-12',q);
    assert.deepEqual(log.items.map(i=>[i.served,i.consumed]),[[100,100],[full,drank]],q);
  }
  for(const q of ['杯子是五百的','一瓶牛奶五百，剩了三分之一','500ml还剩五分之六','假如500，喝了一半','500，喝了2/0','我今天又喝了500ml']) {
    assert.ok(!read(q,{task})?.items?.some(i=>i.kind==='food'),q);
  }
});

test('changing milk scales one recipe across common sizes, odd volumes and the large-cup boundary',()=>{
  for(const ml of [120,250,333,350,400,500,549,550,600,750]) {
    const [egg,cup]=read('一个鸡蛋和一杯'+ml+'毫升拿铁').items;
    for(const factor of [.5,1,1.5,2,3]) {
      const adjusted=adjustDrink(applyPortion(cup,{kind:'fraction',value:factor}),{milk:'Oat milk'});
      const summary=summarize([{items:[egg,adjusted]}]);
      assert.equal(summary.fluid.value,ml*factor);
      assert.equal(summary.caffeine.value,intake(cup).caffeine*factor);
      assert.equal(intake(drinkPreset(adjusted)).caffeine,intake(cup).caffeine);
    }
  }
});

test('a measured espresso drink keeps shots per cup across recipe changes and substitutions',()=>{
  for (const q of ['一杯400毫升拿铁','一杯250毫升美式','500ml拿铁']) {
    const cup=read(q).items[0];
    assert.equal(intake(cup).caffeine,150,q);
    assert.equal(intake(adjustDrink(cup,{milk:'Oat milk'})).caffeine,150,q);
  }
  const latte=read('一杯400毫升拿铁').items[0];
  const half=applyPortion(latte,{kind:'fraction',value:.5});
  const swap=portionCorrections('拿铁换成美式',{preview:{type:'log',items:[half]},...base})[0].items[0];
  assert.deepEqual([swap.served,swap.consumed,intake(swap).caffeine],[400,200,75]);
  const large=read('一杯600毫升美式').items[0];
  assert.deepEqual([large.shots,intake(large).caffeine],[3,225]);
  const label={basis:'mL',values:{caffeine:39}};
  assert.equal(intake(adjustDrink({...latte,label},{milk:'Oat milk'})).caffeine,156);
});

test('recipe and manual fields retain the right basis for two cups, half a cup and a resized cup',()=>{
  const pair=read('两杯拿铁').items[0];
  const oat=adjustDrink(pair,{milk:'Oat milk'});
  assert.deepEqual([intake(oat).fluid,intake(oat).caffeine,intake(oat).kcal],[700,300,240]);
  const manual=editWholeValue(pair,'kcal',310);
  const changed=adjustDrink(manual,{sugarSetting:'Half sugar'});
  assert.deepEqual([intake(changed).kcal,intake(changed).caffeine],[310,300]);
  const cup=drinkPreset(changed);
  assert.deepEqual([intake(cup).kcal,intake(cup).caffeine],[155,150]);
  const half=applyPortion(changed,{kind:'fraction',value:.5});
  assert.deepEqual([intake(half).kcal,intake(half).caffeine],[77.5,75]);
  const resized=servingInput(oat,420,true);
  assert.deepEqual([resized.portionSize,resized.consumed,intake(resized).caffeine],[undefined,420,150]);
});

test('everyday diary dates use the device calendar even when a different day is open',()=>{
  for (const [query,target] of [
    ['昨晚喝了250毫升水','2026-12-12'],['我今早喝了250毫升水','2026-12-13'],
    ['帮我补记昨天喝的250毫升水','2026-12-12'],['记到前天，250毫升水','2026-12-11'],
    ['2026-12-08 喝了250毫升水','2026-12-08'],['12月9日，250毫升水','2026-12-09'],
    ['I drank 250 ml of water yesterday','2026-12-12'],['Log 250 ml of water for 2026-12-03','2026-12-03'],
  ]) {
    const result=read(query);
    assert.equal(result?.day,target,query);
    assert.equal(result.items[0].consumed,250);
  }
  assert.equal(read('昨晚喝了250毫升水',{todayDay:'2024-03-01'}).day,'2024-02-29');
  assert.equal(read('昨天喝了250毫升水',{todayDay:'2026-01-01'}).day,'2025-12-31');
  for(const query of ['2026-12-14 250毫升水','2026-02-29 250毫升水','昨天250毫升水，今天500毫升水','如果昨晚喝了250毫升水']) {
    assert.notEqual(read(query)?.type,'log',query);
  }
});

test('a typical measured breakfast uses the same catalogue as manual logging and accepts a correction', () => {
  const result = read('今天早餐吃了两个水煮蛋和一根香蕉，喝了250毫升牛奶');
  assert.equal(result?.type, 'log');
  assert.deepEqual(result.items.map(i => [i.name, i.consumed]), [['水煮蛋',100],['香蕉',126],['全脂牛奶',250]]);
  assert.equal(result.items[2].estimateTier, 'category_estimate');
  assert.equal(summarize([result]).fluid.value,250);
  assert.equal(new Set(result.items.map(i => i.id)).size,3);
  assert.equal(intake(result.items[0]).kcal,143);
  const edits = portionCorrections('牛奶改成150毫升', { preview:result });
  assert.equal(edits[0]?.before.id, result.items[2].id);
  assert.equal(edits[0]?.items[0].consumed,150);
});

test('everyday meal wording shares exact products with the picker and keeps amounts explicit',()=>{
  const result=read('今天早上吃了两个鸡蛋，还喝了一杯牛奶');
  assert.deepEqual(result.items.map(item=>[item.name,item.consumed]),[['水煮蛋',100],['全脂牛奶',240]]);
  assert.equal(result.items[0].estimateTier,'category_estimate');
  assert.equal(read('I had two eggs and an apple',{lang:'en'}).items[0].consumed,100);
  assert.equal(read('我早饭吃了一个苹果').items[0].consumed,200);
  assert.equal(read('我刚喝完一杯拿铁').items[0].consumed,350);
  assert.equal(read('刚刚喝水300ml').items[0].consumed,300);
  for (const query of ['我早餐没吃两个鸡蛋','煎鸡蛋两个','我打算早饭喝一杯牛奶','昨天没喝水300ml','早上能吃两个鸡蛋吗']) {
    assert.equal(read(query),null,query);
  }
});

test('spoken measures, omitted ones and adjacent verbs still require a complete match for every item',()=>{
  for (const [line,amounts] of [
    ['早上吃了两个鸡蛋喝了一杯牛奶',[100,240]],
    ['刚喝了350ml的水',[350]], ['我刚喝了250毫升温水',[250]],
    ['昨晚吃了个鸡蛋',[50]], ['吃了根香蕉又喝了250ml的纯牛奶',[126,250]],
    ['喝了300毫升白开水，吃了个苹果',[300,200]],
    ['再帮我记一杯拿铁',[350]], ['喝了一瓶矿泉水（550毫升）',[550]],
    ['我喝了一杯拿铁 280 mL',[280]], ['一瓶水500ml',[500]],
    ['喝了一瓶500ml的水',[500]],['喝了一杯300毫升的拿铁',[300]],['吃了一枚鸡蛋',[50]],
  ]) assert.deepEqual(read(line)?.items?.map(item=>item.consumed),amounts,line);
  const cup=read('我喝了一杯拿铁 280 mL');
  assert.equal(portionCorrections('拿铁改成半杯',{preview:cup})[0].items[0].consumed,140);
  for (const line of ['一瓶500ml的水喝了一半','喝了两瓶水500ml','喝了个牛奶','没吃鸡蛋喝了一杯牛奶','早上吃了两个鸡蛋喝了杯未知饮品',
    '买了一瓶水500ml','喝了一瓶牛奶每100毫升50千卡','早上吃了个煎蛋','喝了半瓶水500ml','一瓶水300ml还剩200ml']) {
    assert.notEqual(read(line)?.type,'log',line);
  }
});

test('a mixed meal resolves all foods and saved drinks together or leaves the entire request to AI', () => {
  const settings={tags:[{id:'c', name:'冰美式', kind:'drink', served:450, consumed:450, nutrition:{kcal:12,caffeine:120}}]};
  const query=read('帮我记100克米饭、半杯冰美式',{settings});
  assert.equal(query?.items.length,2);
  assert.equal(intake(query.items[0]).kcal,129);
  assert.equal(intake(query.items[1]).caffeine,60);
  assert.equal(intake(query.items[1]).fluid,225);
  assert.equal(read('帮我记100克米饭、半杯冰美式和一份鸡肉焗饭',{settings}),null);
  assert.equal(read('一杯冰美式和一个水煮蛋',{settings:{tags:[...settings.tags,{...settings.tags[0],id:'b'}]}}),null);
  assert.equal(read('喝了300毫升水和1勺蛋白粉'),null);
});

test('recognize exact food measurements in either language, not unknown brands or serving units',()=>{
  assert.equal(read('log two boiled eggs and 200 ml of whole milk',{lang:'en'})?.items[0].consumed,100);
  assert.equal(read('一片全麦面包')?.items[0].consumed,36);
  assert.equal(read('白米饭150g')?.items[0].consumed,150);
  for (const q of ['如果我吃一个水煮蛋','吃了一个水煮蛋吗','一个水煮蛋多少卡','没吃水煮蛋','不要记录一片全麦面包',
    '一根水煮蛋','100ml苹果','一瓶牛奶','一碗米饭','零个苹果','100g米饭或者150g米饭','明天吃一个水煮蛋',
    '250ml燕麦牛奶','半杯原味酸奶','100g米饭，昨天喝了100毫升水','每100克米饭','1,000g苹果',
    'log 300 mL of almond milk', 'did I eat 2 apples?', 'ate 3 oranges']) {
    assert.equal(read(q),null,q);
  }
});

test('a measured shake keeps liquid and powder separate, including the saved recipe and drinking water',()=>{
  const recipe={id:'p',name:'甲牌乳清蛋白粉',kind:'powder',grams:30,values:{kcal:120,protein:24}};
  const settings={supplements:[recipe]};
  for(const [q,liquid,dose] of [
    ['我喝了一勺蛋白粉兑250毫升水',250,1],
    ['用250毫升牛奶冲了一勺蛋白粉',250,1],
    ['昨晚一勺半蛋白粉用300ml水冲的',300,1.5],
    ['喝了30克乳清蛋白粉加250ml牛奶',250,1],
    ['两勺蛋白粉加一杯纯牛奶',240,2],
    ['1 scoop protein powder mixed with 250 mL of water',250,1],
  ]) {
    const result=read(q,{settings});
    assert.equal(result?.items?.length,2,q);
    const powder=result.items.find(i=>i.kind==='supplement');
    assert.equal(powder.recipeId,'p',q);
    assert.equal(powder.consumed,dose,q);
    assert.equal(intake(powder).protein,dose*24,q);
    assert.equal(summarize([result]).fluid.value,liquid,q);
  }
  for(const q of ['一勺蛋白粉兑250毫升水，没喝','一勺蛋白粉兑250毫升水只喝了一半',
    '一勺蛋白粉和250毫升牛奶哪个更好','一勺乙牌蛋白粉兑250毫升水','如果用250毫升牛奶冲一勺蛋白粉']) {
    assert.equal(read(q,{settings}),null,q);
  }
});

test('a short water request asks only for the missing volume',()=>{
  assert.equal(read('喝了水')?.task?.intent,'water_amount');
  assert.equal(read('记水')?.task?.intent,'water_amount');
  assert.equal(read('Log water')?.task?.intent,'water_amount');
  assert.equal(read('喝水了吗'),null);
});

test('one missing water volume keeps the understood meal, order and date until answered',()=>{
  const ask=read('午饭吃了两个鸡蛋，还喝了一杯水，帮我记一下。');
  assert.equal(ask?.task?.intent,'water_amount');
  assert.match(ask.answer,/水煮蛋/);
  assert.equal(ask.items,undefined);
  for(const q of ['330','大约330毫升','我喝了330毫升水']) {
    const result=read(q,{task:ask.task});
    assert.deepEqual(result.items.map(item=>item.consumed),[100,330]);
    assert.equal(result.day,base.day);
  }
  const first=read('昨天喝了一瓶水和250毫升牛奶，吃了个苹果');
  const repeated=read('一瓶水',{task:first.task});
  const result=read('0.5升',{task:repeated.task});
  assert.deepEqual(result.items.map(item=>item.consumed),[500,250,200]);
  assert.equal(result.day,'2026-12-12');
  for(const q of ['我又喝了330毫升水','今天喝了330毫升水','喝了330毫升牛奶']) {
    assert.deepEqual(read(q,{task:first.task}).items.map(i=>i.consumed),[330],q);
  }
  assert.deepEqual(read('水不用记了',{task:first.task}).items.map(i=>i.consumed),[250,200]);
  assert.equal(read('苹果和一杯水'),null);
  assert.equal(read('一个苹果和一杯水和一瓶水'),null);
  assert.equal(read('昨天喝一杯水，今天吃一个苹果'),null);
});

test('plain café orders share the manual cup and respect saved recipes without inventing brand matches',()=>{
  const latte = read('我刚刚喝了一杯拿铁');
  assert.equal(latte.items[0].served,350);
  assert.equal(latte.items[0].estimateTier,'category_estimate');
  assert.equal(intake(latte.items[0]).kcal,140);
  const half = read('今天早餐半杯冰美式和一个水煮蛋');
  assert.equal(half.day,base.todayDay);
  assert.equal(summarize([half]).caffeine.value,75);
  assert.equal(summarize([half]).fluid.value,175);
  assert.equal(read('喝了杯拿铁').items[0].consumed,350);
  assert.equal(read('一杯牛奶').items[0].consumed,240);
  assert.equal(read('I had half a cup of latte',{lang:'en'}).items[0].consumed,175);
  const two = read('两杯拿铁');
  assert.equal(summarize([two]).caffeine.value,300);
  const change = portionCorrections('拿铁改成半杯',{preview:two});
  assert.equal(intake(change[0].items[0]).caffeine,75);
  const tags = [{id:'usual',name:'拿铁',kind:'drink',served:450,consumed:450,nutrition:{kcal:170}}];
  assert.equal(read('一杯拿铁',{settings:{tags}}).items[0].served,450);
  for (const text of ['一杯甲牌拿铁','一大杯拿铁','一瓶拿铁','1瓶牛奶','如果喝杯拿铁','一杯拿铁有多少热量','一杯拿铁和一盒不知道多大的牛奶']) {
    assert.equal(read(text),null,text);
  }
});

test('a short answer in millilitres needs a water context and keeps the original date',()=>{
  const task=read('昨天喝水').task;
  assert.equal(task.intent,'water_amount');
  const response=read('大概330',{task});
  assert.equal(response.items[0].consumed,330);
  assert.equal(response.day,'2026-12-12');
  assert.equal(read('大概330'),null);
  assert.equal(read('喝了500 ml'),null);
  assert.equal(read('大约一杯牛奶',{task})?.items[0].kind,'drink');
});

test('a conversational water answer belongs to the open meal only while it is a reply',()=>{
  const task=read('昨天一个鸡蛋和一杯水').task;
  for (const [q,ml] of [['大概三百毫升',300],['500ml左右',500],['三百三十',330],['半升吧',500],
      ['差不多两百五十毫升水',250],['我实际喝了200毫升',200],['250 ml of it',250],['一千零五十毫升',1050]]) {
    const review=read(q,{task});
    assert.deepEqual(review?.items?.map(i=>i.consumed),[50,ml],q);
    assert.equal(review.day,'2026-12-12');
  }
  for (const q of ['我又喝了330','昨天330ml','今天加300ml','再记500ml','三百五','两三百毫升','可能300或500毫升','300毫升吗？']) {
    assert.equal(read(q,{task})?.type,undefined,q);
  }
  for (const q of ['这瓶500毫升，只喝了一半','500，剩了250','整杯是五百毫升，我喝了二百五十毫升','一瓶500ml只喝了半瓶']) {
    const review=read(q,{task});
    assert.deepEqual(review?.items?.map(i=>[i.served,i.consumed]),[[50,50],[500,250]],q);
    assert.equal(summarize([review]).fluid.value,250);
  }
  for (const q of ['这瓶500毫升','500剩了700','500，喝了600','一瓶500ml牛奶喝了一半','500和300','500一半也没喝']) {
    assert.equal(read(q,{task})?.type,undefined,q);
  }
});

test('a new named meal can interrupt a recipe prompt without taking its date or powder',()=>{
  for (const intent of ['choose_recipe','identify']) {
    const task={intent,kind:'powder',count:1,product:'甲牌乳清',day:'2026-12-12'};
    for (const q of ['今天喝了350毫升牛奶','今天记一个鸡蛋','今天喝了三百毫升白水']) {
      assert.equal(read(q,{task})?.day,base.todayDay,q);
    }
    assert.equal(read('一勺',{task}),null);
    assert.equal(read('这个',{task}),null);
  }
});

test('explicit gram and mL measures share Chinese numerals between logging and editing',()=>{
  const review=read('一百五十克米饭和两百毫升牛奶');
  assert.deepEqual(review?.items.map(i=>i.consumed),[150,200]);
  assert.equal(portionCorrections('米饭改成九十五克',{preview:review})[0].items[0].consumed,95);
  assert.equal(portionCorrections('牛奶还剩五十毫升',{preview:review})[0].items[0].consumed,150);
  for(const q of ['一两百克米饭','一百二克米饭','十几克米饭','三百二百毫升水','三百到五百毫升水'])
    assert.equal(read(q)?.type,undefined,q);
});

test('a measured portion uses the stated size for leftovers and keeps the catalogue nutrition basis',()=>{
  const preview=read('100克米饭和200毫升牛奶');
  const change=q=>portionCorrections(q,{preview})[0].items[0];
  assert.equal(change('米饭改成一半').consumed,50);
  assert.equal(change('牛奶只喝了一半').consumed,100);
  assert.equal(change('牛奶还剩50毫升').consumed,150);
  assert.equal(change('米饭还剩30克').consumed,70);
  assert.equal(intake(change('米饭改成一半')).kcal,intake(preview.items[0]).kcal/2);
  assert.equal(intake(change('牛奶只喝了一半')).kcal,intake(preview.items[1]).kcal/2);
});

test('naming water again keeps the date of the open question, not the visible diary',()=>{
  const task=read('帮我补记昨天一杯白水').task;
  for (const q of ['330','330ml','330毫升白水','我喝了330毫升水','大约0.33升水','330 ml of water']) {
    const reply=read(q,{task});
    assert.equal(reply.day,task.day,q);
    assert.equal(reply.items[0].consumed,330,q);
  }
  assert.equal(read('一瓶水',{task}).task.day,task.day);
  assert.equal(read('今天喝了330毫升水',{task}).day,base.todayDay);
  assert.equal(read('我又喝了330毫升水',{task}).day,base.day);
  assert.equal(read('我喝了330毫升牛奶',{task}).day,base.day);
  assert.equal(read('330毫升水',{task:{...task,day:'2027-01-01'}})?.type,undefined);
});
