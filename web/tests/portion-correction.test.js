import test from 'node:test';
import assert from 'node:assert/strict';
import { mixedCorrections, portionCorrections } from '../shared/portion-correction.js';
import { applyPortion, drinkPreset } from '../shared/journal-context.js';
import { intake } from '../shared/nutrition.js';
import { quickLog } from '../shared/quick-log.js';

const milk = {id:'milk',name:'牛奶',kind:'drink',served:250,consumed:250,nutrition:{kcal:160,protein:8}};
const rice = {id:'rice',name:'米饭（一碗）',kind:'food',served:150,consumed:150,nutrition:{kcal:180}};
const powder = {id:'powder',name:'原味增肌粉',kind:'supplement',sportsKind:'gainer',
  served:1,consumed:1,unit:'勺',gramsPerUnit:30,nutrition:{kcal:120,protein:9}};
const preview={type:'log',items:[rice,milk,powder]};
const match = question=>portionCorrections(question,{preview});

test('an explicit product correction changes one item in place and does not copy the old label',()=>{
  const day='2026-12-13';
  const saved={...quickLog('两个鸡蛋和一杯拿铁',{day,lang:'zh'}),id:'late',day:'2026-12-12',period:'evening'};
  const latte={...saved.items[1],served:450,consumed:225,label:{basis:'mL',values:{kcal:58}},sources:[{title:'old'}]};
  saved.items[1]=latte;
  const opts={lang:'zh',day,todayDay:day,allRecords:[saved],rows:[],recent:saved,recentId:saved.id,last:{isActionLog:true,entryId:saved.id}};
  for(const q of ['昨晚的拿铁换成美式','不是拿铁，是美式','我喝的是美式，不是拿铁','把拿铁改成美式咖啡']) {
    const change=portionCorrections(q,opts)[0];
    assert.equal(change?.target.row.id,saved.id,q);
    const item=change.items[0];
    assert.deepEqual([item.id,item.name,item.served,item.consumed],[latte.id,'美式咖啡',450,225],q);
    assert.equal(item.label,undefined);
    assert.equal(item.sources,undefined);
    assert.ok(intake(item).kcal<10);
  }
  const combo=mixedCorrections('昨晚鸡蛋换成一个苹果，拿铁改成200毫升牛奶',opts);
  assert.deepEqual(combo?.map(op=>op.items[0].name),['苹果','全脂牛奶']);
  assert.equal(combo[1].items[0].consumed,200);
  assert.equal(combo[1].items[0].id,latte.id);
  assert.equal(saved.items[1].label.values.kcal,58);
  for(const q of ['今天拿铁改成美式','把拿铁改成鸡蛋','把鸡蛋换成美式','把拿铁换成大杯新牌美式','我想把拿铁换成美式吗？',
    '把拿铁改成美式和牛奶','不要把拿铁改成美式','如果把拿铁改成美式','拿铁换成牛奶会怎样'])
    assert.deepEqual(portionCorrections(q,opts),[],q);
});

test('each part of a correction stays with the stated day and meal until the user changes scope',()=>{
  const day='2026-12-13';
  const a={id:'today',day,period:'morning',items:[milk,rice]};
  const b={id:'last',day:'2026-12-12',period:'evening',items:[milk,rice]};
  const c={id:'earlier',day:b.day,period:'morning',items:[milk,rice]};
  const context={day,todayDay:day,recent:a,recentId:a.id,last:{isActionLog:true,entryId:a.id},rows:[a],allRecords:[a,b,c]};
  for(const [q,ids] of [
    ['昨晚牛奶改成150毫升，米饭改成80克',['last','last']],
    ['把昨天晚上的牛奶改成150毫升和米饭改成80克',['last','last']],
    ['昨晚牛奶改成150毫升，今天米饭改成80克',['last','today']],
    ['昨晚牛奶改成150毫升，早上米饭改成80克',['last','earlier']],
    ['昨晚牛奶改成150毫升，今天牛奶改成200毫升',['last','today']],
  ]) assert.deepEqual(mixedCorrections(q,context)?.map(op=>op.target.row.id),ids,q);
  assert.equal(mixedCorrections('昨晚牛奶改成150毫升，牛奶改成200毫升',context),null);
  assert.equal(mixedCorrections('昨天中午牛奶改成150毫升，米饭改成100克',context),null);
  assert.equal(portionCorrections('晚餐的牛奶改成150毫升',context).length,0);
  assert.equal(portionCorrections('早餐牛奶改成150毫升',context)[0]?.target.row.id,a.id);
  assert.equal(portionCorrections('昨晚牛奶改成150毫升',{...context,preview:{...c,type:'log'}}).length,0);
});
test('match named servings inside a mixed proposal and use only compatible units',()=>{
  for (const [question,id,value] of [
    ['牛奶其实只用了150毫升','milk',150],['把牛奶改成半杯','milk',125],
    ['米饭我只吃了半碗','rice',75],['米饭改为100克','rice',100],
    ['请把增肌粉改成1.5勺','powder',1.5],['增肌粉改到40g','powder',40/30],
  ]) {
    const matches=match(question);
    assert.equal(matches.length,1,question);
    assert.equal(matches[0].before.id,id);
    assert.equal(matches[0].items[0].consumed,value,question);
  }
  for (const question of ['牛奶改成150克','牛奶改成三勺','增肌粉改成1袋','米饭改成一杯','米饭改为-100克','再喝150毫升牛奶',
      '我喝了150毫升牛奶','如果牛奶改成150毫升','牛奶改为150ml有多少热量？','牛奶改成150ml再来杯拿铁',
      '昨天牛奶改成100ml','牛奶改为0毫升','牛奶改为5800ml']) assert.equal(match(question).length,0,question);
  assert.equal(portionCorrections('Change the milk to 150 mL',{current:{items:[{...milk,name:'Milk'}]}})[0].items[0].consumed,150);
});

test('unnamed corrections require a selected entry, a proposal or a recent saved turn',()=>{
  const rows=[{id:'a',items:[milk]},{id:'b',items:[milk]},{id:'p',pending:true,items:[milk]}];
  assert.deepEqual(portionCorrections('我只喝了半杯',{rows}),[]);
  assert.equal(portionCorrections('我只喝了半杯',{rows,recentId:'a'})[0].target.row.id,'a');
  assert.equal(portionCorrections('牛奶改成100mL',{rows}).length,2);
  assert.deepEqual(portionCorrections('牛奶改成100mL',{preview:{type:'preset',items:[milk]},rows}),[]);
});

test('a cup keeps its reference after a two-cup correction and a later half cup',()=>{
  const double=applyPortion(milk,{kind:'fraction',value:2});
  assert.equal(intake(double).kcal,320);
  assert.equal(double.portionSize,250);
  assert.equal(drinkPreset(double).served,250);
  const half=applyPortion(double,{kind:'fraction',value:.5});
  assert.equal(half.consumed,125);
  assert.equal(intake(half).kcal,80);
  const byVolume=applyPortion(milk,{kind:'amount',value:450,unit:'mL'});
  assert.equal(applyPortion(byVolume,{kind:'fraction',value:1}).consumed,250);
});

test('natural leftovers, ratios and finishing a named item use the original portion',()=>{
  for(const [q,id,amount] of [
    ['牛奶还剩100毫升','milk',150],['米饭剩下50克','rice',100],
    ['我只吃了三分之一','rice',50],['米饭只吃了2/3','rice',100],
    ['牛奶我喝了25%','milk',62.5],['牛奶其实就喝了四分之三','milk',187.5],
    ['拿掉的米饭改成一半',null],['牛奶没喝完',null],
    ['米饭只吃了120%',null],['米饭吃了0/0',null],['米饭还剩200克',null],
    ['牛奶还剩100克',null],['如果牛奶喝了25%',null],['剩余蛋白粉100克',null],
  ]) {
    const changes=match(q);
    if (!id) {assert.equal(changes.length,0,q);continue;}
    assert.equal(changes.length,1,q);
    assert.deepEqual([changes[0].before.id,changes[0].items[0].consumed],[id,amount],q);
  }
  const two=applyPortion(milk,{kind:'fraction',value:2});
  const single={preview:{type:'log',items:[two]}};
  const less=portionCorrections('牛奶还剩100毫升',single)[0].items[0];
  assert.deepEqual([less.served,less.consumed,less.portionSize,intake(less).kcal],[500,400,250,256]);
  for(const q of ['牛奶全喝完了','那杯喝完了','剩下的也喝完了']) {
    const result=portionCorrections(q,{current:{items:[less]}})[0];
    assert.equal(result?.items[0].consumed,500,q);
  }
});

test('a count in an estimated item name can be corrected alongside a catalogue item',()=>{
  const item={id:'e',name:'鸡蛋（2 个）',kind:'food',served:100,consumed:100,nutrition:{kcal:144}};
  const options={preview:{type:'log',items:[item,milk]}};
  const next=portionCorrections('鸡蛋其实只吃了一个',options)[0]?.items[0];
  assert.deepEqual([next?.name,next?.consumed,intake(next??item).kcal],['鸡蛋（1 个）',50,72]);
  assert.equal(portionCorrections('鸡蛋只吃了一片',options).length,0);
});

test('half of a two-cup order differs from half a cup, even after reopening it',()=>{
  const double=applyPortion(milk,{kind:'fraction',value:2});
  const recent={id:'latte',day:'2026-12-10',items:[double]};
  const today={id:'other',day:'2026-12-11',items:[milk]};
  const context={rows:[today],recentId:recent.id,recent};
  for (const q of ['我只喝了一半','刚才的牛奶改为一半','I only drank half']) {
    const [edit]=portionCorrections(q,context);
    assert.equal(edit.items[0].consumed,250,q);
    assert.equal(edit.items[0].portionSize,250);
    assert.equal(edit.day,recent.day);
    assert.equal(intake(edit.items[0]).kcal,160);
  }
  assert.equal(portionCorrections('我只喝了半杯',context)[0].items[0].consumed,125);
  assert.equal(portionCorrections('牛奶改成100毫升',context)[0].target.row.id,today.id);
  assert.equal(portionCorrections('刚才的牛奶改成100毫升',context)[0].target.row.id,recent.id);
  assert.deepEqual(portionCorrections('I only ate half',context),[]);
  assert.deepEqual(portionCorrections('I only drank half?',context),[]);
});
