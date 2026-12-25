import test from 'node:test';
import assert from 'node:assert/strict';
import { React, act, createRoot, Journal, LanguageProvider, Supplement, mount, host, day,
  button, click, say, type, conversation, until } from './fixtures/ui.js';
import { createMealAI } from '../server/deepseek.js';
import { recordsFor, saveRecord, localDay } from '../src/local.js';
import { intake } from '../shared/nutrition.js';

test('create by chat, adjust weight and package values, reopen the recipe, log 1.5 scoops',async t=>{
  const ai=createMealAI({key:'test',fetcher:async url=>url.endsWith('/search')? Response.json({results:[]})
    :Response.json({choices:[{message:{content:JSON.stringify({route:'preset',kind:'drink'})}}]})});
  const saved=[], logs=[];
  await conversation(t, body=>ai.ask({...body,lang:'zh'}),{
    onSaveSupplementPreset:async(kind,recipe)=>saved.push({...recipe,kind,id:'a'}),
    onLog:async items=>logs.push(...items),
  });
  await say('帮我做一个乙牌增肌粉的快捷标签');
  assert.ok(button('存为配方草稿'));
  await click('拍或粘贴营养表');
  const sheet = host.querySelector('dialog[open]');
  assert.ok(sheet.querySelector('input[type="file"]'));
  assert.ok(button('粘贴文字'));
  await act(async()=>sheet.querySelector('[data-panel-back]').click());
  assert.ok(!sheet.isConnected);
  await say('一勺50克');
  await say('每100克，能量380千卡，蛋白质24克，碳水65克');
  assert.match(host.textContent,/热量 190 千卡/);
  await click('只保存常用配方');
  assert.equal(logs.length,0);
  assert.equal(saved[0].kind,'gainer');
  assert.equal(saved[0].draft,false);
  const box = document.createElement('div');
  host.after(box);
  const root = createRoot(box);
  await act(async()=>root.render(React.createElement(LanguageProvider,{}, React.createElement(Supplement,{
    recipes:saved,preferredId:saved[0].id,kind:'gainer',config:{},save:async item=>logs.push(item),
  }))));
  const press = name=>act(async()=>[...box.querySelectorAll('button')].find(b=>b.textContent.trim()===name).click());
  await press('1.5 勺');
  await press('记录本次摄入');
  assert.equal(logs.length,1);
  assert.equal(intake(logs[0]).kcal,285);
  assert.equal(intake(logs[0]).fluid,0);
  await act(async()=>root.unmount());
  box.remove();
});

const row = {id:'a',day,created:1,name:'茶',pending:true,items:[{id:'d',name:'茶',kind:'drink',served:400,consumed:null,nutrition:{kcal:120}}]};
test('combined cup size and fraction update the same pending drink in one preview',async t=>{
  let calls=0;
  const saved=[];
  await conversation(t,()=>{calls++;return {answer:'unexpected'};},{
    initial:row,rows:[row],save:async()=>{},onConfirmPending:async next=>saved.push(next),
  });
  await say('350，不过只喝了一半');
  assert.equal(calls,0);
  assert.equal(saved.length,0);
  await say('确认保存');
  assert.deepEqual(saved.map(r=>[r.id,r.items[0].id,r.items[0].served,r.items[0].consumed]),[['a','d',350,175]]);
});

test('invalid packaging stays editable without a network fallback or a changed recipe',async t=>{
  const requests=[],saved=[];
  await conversation(t,({question})=>{
    requests.push(question);
    return {action:{type:'supplement_preset',kind:'powder',product:'测试蛋白粉'}};
  },{onSaveSupplementPreset:async(kind,recipe)=>saved.push(recipe)});
  await say('新建测试蛋白粉配方');
  await say('一勺30克');
  for (const text of ['每100克，蛋白质120克','每勺蛋白质35克','每100克 碳水60克 碳水20克']) {
    await say(text);
    assert.equal(requests.length,1,text);
    assert.equal(host.querySelector('.chat-composer textarea').value,text);
    assert.match(host.textContent,/核对.*营养/);
    assert.equal(saved.length,0);
  }
  await say('每100克 能量400千卡 蛋白质80克');
  await click('只保存常用配方');
  assert.equal(saved[0].label.values.protein,80);
  assert.equal(saved[0].grams,30);
});
test('confirm and save a pending drink without reintroducing pending status',async t=>{
  const saves=[],tags=[];
  await conversation(t,()=>({ operations:[{change:{kind:'fraction',id:'item-1',value:0.5}},
    {action:{type:'preset',kind:'drink',id:'item-1'}}] }),{
    initial:row,rows:[row],save:async entry=>saves.push(entry),
    onConfirmPending:async entry=>saves.push({...entry,pending:false}),onPreset:async tag=>tags.push(tag),
  });
  await say('帮我记半杯并存为常用');
  await say('实际喝了150毫升');
  await click('确认饮用量');
  await click('存为常用饮品');
  assert.equal(tags[0].served,400);
  assert.ok(saves.every(r=>!r.pending && r.items[0].consumed===150));
});

test('cancel removes the card and changing a label alone leaves the drink pending',async t=>{
  const saves=[];
  await conversation(t,()=>({labelUpdate:{id:'item-1',basis:'mL',values:{kcal:50}}}),{
    initial:row,rows:[row],save:async r=>saves.push(r),
    onConfirmPending:()=>assert.fail('no quantity confirmed'),
  });
  await say('我喝了一半');
  assert.ok(button('确认饮用量'));
  await say('取消');
  assert.ok(!button('确认饮用量'));
  await say('把标签改成每100毫升50千卡');
  await click('更新待确认饮品');
  assert.equal(saves.at(-1).pending,true);
  assert.equal(saves.at(-1).items[0].consumed,null);
});

test('an incomplete shortcut requires a deliberate draft save and cannot become an empty usable recipe',async t=>{
  const saved=[];
  await conversation(t,()=>({action:{type:'supplement_preset',kind:'gainer',product:'乙牌增肌粉'},lookupStatus:'missing'}),{
    onSaveSupplementPreset:async(kind,recipe)=>saved.push(recipe),
    onLog:()=>assert.fail('shortcut must not log'),
  });
  await say('建一个乙牌增肌粉的常用配方');
  assert.ok(button('存为配方草稿'));
  assert.equal(host.querySelectorAll('.proposal button.primary').length,1);
  await say('确认');
  assert.equal(saved.length,0);
  await click('存为配方草稿');
  assert.equal(saved.length,1);
  assert.equal(saved[0].draft,true);
});

for (const byWeight of [false,true]) test('choosing a product variant updates the open intake without creating a shortcut ('+(byWeight?'grams':'scoops')+')',async t=>{
  const logs=[], requests=[];
  const candidate='乙牌增肌粉 椰香奶茶口味';
  await conversation(t,body=>{
    requests.push(body);
    return requests.length===1
      ? {action:{type:'supplement',kind:'gainer',product:'乙牌增肌粉',...(byWeight?{grams:40}:{count:1})},
        lookupStatus:'missing',candidates:[candidate,'乙牌增肌粉 咖啡味']}
      : {action:{type:'supplement_preset',kind:'gainer',product:candidate},
        supplementLabel:{name:candidate,grams:50,label:{basis:'g',values:{kcal:370,protein:25,carbs:65}}}};
  },{onLog:async(items,day,shortcut)=>logs.push({items,day,shortcut}),
    onSaveSupplementPreset:()=>assert.fail('original request was a log')});
  await say(byWeight?'记昨天吃的40克乙牌增肌粉':'记昨天喝的一勺乙牌增肌粉');
  assert.ok(!button('按常规增肌粉估算 (50 g/勺)'));
  assert.ok(button('其他口味或手动填写'));
  if (!byWeight) await click('1.5 勺');
  if (byWeight) await say('第一个'); else await click(candidate);
  await until(()=>button('保存到日志'));
  assert.ok(!button('拍或粘贴营养表'));
  await click('改营养值或每勺重量');
  assert.ok(button('拍或粘贴营养表'));
  assert.equal(requests.at(-1).question,candidate);
  const task=JSON.parse(requests.at(-1).facts.find(f=>f.id==='active-task').text);
  assert.deepEqual(task.candidates,[candidate,'乙牌增肌粉 咖啡味']);
  assert.equal(task.intent,'log');
  assert.equal(host.querySelector('.step-badge'),null);
  assert.equal(logs.length,0);
  await click('保存到日志');
  assert.equal(logs.length,1);
  assert.equal(logs[0].day,'2026-12-11');
  assert.equal(logs[0].items[0].name,candidate);
  assert.equal(intake(logs[0].items[0]).kcal,byWeight?148:277.5);
  assert.equal(logs[0].shortcut,undefined);
  assert.equal(host.querySelector('.proposal'),null);
});

test('unmatched variants offer a label, manual input or a deliberate estimate, preserving the amount', async t=>{
  const logs=[];
  await conversation(t,()=>({action:{type:'supplement',kind:'powder',product:'乙牌蛋白粉',count:1.5},
    lookupStatus:'missing',candidates:['乙牌蛋白粉 原味','乙牌蛋白粉 草莓味']}),{onLog:async items=>logs.push(items)});
  await say('记一勺半乙牌蛋白粉');
  await click('其他口味或手动填写');
  assert.ok(button('拍或粘贴营养表') && button('手填每勺营养'));
  await click('按常规蛋白粉估算 (30 g/勺)');
  assert.ok(!button('乙牌蛋白粉 原味'));
  await click('保存到日志');
  assert.equal(intake(logs[0][0]).kcal,180);
});

for (const estimate of [true,false]) test('a shake keeps its liquid and needs an explicit choice for missing powder values ('+(estimate?'estimate':'portion only')+')',async t=>{
  const logs=[];
  await conversation(t,()=>({combine:true,operations:[
    {action:{type:'water',ml:250}},
    {action:{type:'supplement',kind:'powder',product:'乙牌蛋白粉',count:1},lookupStatus:'missing'},
  ]}),{onLog:async items=>logs.push(items)});
  await say('帮我把乙牌蛋白粉和水合起来记一笔');
  assert.equal(host.querySelectorAll('.meal-row').length,2);
  assert.ok(host.querySelector('.meal-row[aria-expanded=true]')?.textContent.includes('乙牌蛋白粉'));
  assert.equal(button('保存到日志'),undefined);
  await say('确认保存');
  assert.equal(logs.length,0);
  if (estimate) {
    await click('1.5 勺');
    await click('按常规蛋白粉估算 (30 g/勺)');
    await click('保存到日志');
  } else {
    await click('只记用量');
    await click('仅记录已知信息');
  }
  assert.equal(logs.length,1);
  const [water, powder]=logs[0];
  assert.equal(intake(water).fluid,250);
  assert.equal(powder.consumed,estimate?1.5:1);
  if (estimate) assert.equal(intake(powder).kcal,180);
  else assert.ok(intake(powder).kcal==null);
});

test('a failed gel lookup keeps the portion-only path explicit and does not install a shortcut',async t=>{
  const logs=[];
  await conversation(t,()=>({action:{type:'supplement',kind:'gel',count:1,product:'灰色能量胶'},lookupStatus:'offline'}),{
    onLog:async(items,day,shortcut)=>logs.push({items,shortcut}),
    onSaveSupplementPreset:()=>assert.fail('not a recipe'),
  });
  await say('记录一袋灰色能量胶');
  assert.ok(!button('保存到日志'));
  assert.ok(!button('仅记录已知信息'));
  assert.ok(!host.querySelector('.proposal [type=checkbox]'));
  await click('只记用量');
  await click('仅记录已知信息');
  assert.equal(logs.length,1);
  assert.equal(logs[0].shortcut,undefined);
  assert.equal(logs[0].items[0].consumed,1);
  assert.equal(intake(logs[0].items[0]).kcal,null);
});

test('a retry sends the recipe and intake in one save, and never writes the shortcut separately', async t=>{
  const logs=[];
  let attempts=0;
  await conversation(t,()=>({action:{type:'supplement',kind:'powder',count:1}}),{
    onLog:async(items, target, recipe)=>{
      if (!attempts++) throw Error('try again');
      logs.push({ items, recipe });
    },
    onSaveSupplementPreset:()=>assert.fail('must not write the recipe outside the intake transaction'),
  });
  await say('记录一勺蛋白粉');
  await click('按常规蛋白粉估算 (30 g/勺)');
  await act(async()=>host.querySelector('input[type=checkbox]').click());
  await click('保存到日志');
  assert.match(host.textContent,/try again/);
  await click('1.5 勺');
  await click('保存到日志');
  assert.equal(attempts,2);
  assert.equal(logs.length,1);
  assert.equal(logs[0].items[0].consumed,1.5);
  assert.equal(logs[0].recipe.kind,'powder');
  assert.equal(logs[0].recipe.grams,30);
  assert.equal(logs[0].recipe.draft,false);
});

test('a model cannot collapse a request for separate days onto the currently displayed day',async t=>{
  await conversation(t,()=>({action:{type:'water',ml:750}}),{onLog:()=>assert.fail('must split dates')});
  await say('昨天徒步时喝了250毫升水，今天跑步又喝了500毫升水');
  assert.ok(!button('保存到日志'));
  assert.match(host.textContent,/按日期分开记/);
});

test('unambiguous dates are split locally so a model cannot merge the two water volumes',async t=>{
  const logs=[];
  await conversation(t,()=>assert.fail('no model needed'),{onLog:async(items,target)=>logs.push([target,items[0].consumed])});
  await say('昨天喝了250毫升水，今天又喝了500毫升水');
  assert.equal(logs.length,0);
  await say('保存');
  assert.deepEqual(logs,[['2026-12-11',250]]);
  await say('保存');
  assert.deepEqual(logs,[['2026-12-11',250],[day,500]]);
});

test('a draft deletion cannot delete the stored meal', async t=>{
  const saved=[];
  await conversation(t,()=>({deleteEntry:{id:'item-1'}}),{
    draft:true, initial:{...row,pending:false}, save:async next=>saved.push(next),
    back:()=>{}, onDeleteEntry:()=>assert.fail('must not delete stored entry'),
  });
  await say('清空草稿');
  await click('清空草稿项目');
  assert.deepEqual(saved[0].removedItemIds,['d']);
});

test('saved supplement goes to the homepage once and recipe-only saves stay off the timeline',async t=>{
  const account=crypto.randomUUID();
  await mount(t,Journal,{account,offline:true});
  await click('更多');
  await click('记补剂');
  await click('增肌粉');
  await click('按常规增肌粉估算 (50 g/勺)');
  await click('只保存常用配方');
  assert.equal((await recordsFor(account)).length,0);
  await click('返回');
  await act(async () => host.querySelector('.recipe-choice').click());
  assert.ok(!button('删除配方'));
  assert.ok(!button('只保存常用配方'));
  await click('编辑配方');
  assert.ok(button('删除配方'));
  assert.ok(!button('记录本次摄入'));
  await click('取消');
  await click('1.5 勺');
  await click('记录本次摄入');
  const entries=await recordsFor(account);
  assert.equal(entries.length,1);
  assert.equal(intake(entries[0].items[0]).kcal,288.75);
  assert.match(host.querySelector('.entry-text').textContent,/增肌粉1.5 勺/);
  assert.match(host.querySelector('.entry-value').textContent,/288.8 千卡/);
});

for (const [kind,unit,question] of [['food','g','我吃了100克'],['drink','mL','我喝了100毫升'],['supplement','勺','我喝了2勺']]) {
  test('editing '+kind+' keeps the original id and updates homepage calories',async t=>{
    const account=crypto.randomUUID();
    const served=kind==='supplement'?1:200;
    const item={id:'original',kind,name:'样品',served,consumed:served,unit,nutrition:{kcal:120},
      ...(kind==='supplement'?{sportsKind:'powder',gramsPerUnit:30}:{})};
    await saveRecord({account,id:'meal',created:Date.now(),day:localDay(),name:item.name,kind,items:[item]});
    await mount(t,Journal,{account,offline:true});
    await act(async()=>host.querySelector('.entry').click());
    await act(async()=>host.querySelector('.chat-composer button').click());
    await say(question);
    await click('确认修改');
    await click('关闭');
    await click('返回');
    const records=await recordsFor(account);
    assert.deepEqual(records.map(r=>r.id),['meal']);
    assert.deepEqual(records[0].items.map(i=>i.id),['original']);
    assert.equal(host.querySelector('.entry-value').textContent,(kind==='supplement'?'240':'60')+' 千卡');
  });
}

test('one mixed preview edits each amount in place and shows the new total before a single log', async t=>{
  const logs=[];
  await conversation(t,()=>({action:{type:'log',kind:'both',description:'午餐'}, estimate:{items:[
    {kind:'food',name:'米饭',served:150,nutrition:{kcal:180,protein:4}},
    {kind:'drink',name:'牛奶',served:250,nutrition:{kcal:160,protein:8}},
  ]}}),{onLog:async items=>logs.push(items)});
  await say('记录米饭和牛奶');
  assert.match(host.querySelector('.proposal').textContent,/340 千卡/);
  await click('调整 牛奶');
  await click('半杯');
  assert.match(host.querySelector('.proposal').textContent,/260 千卡/);
  await click('保存到日志');
  assert.equal(logs.length,1);
  assert.deepEqual(logs[0].map(i=>[i.name,i.consumed]),[['米饭',150],['牛奶',125]]);
  assert.match(host.querySelector('.saved-reply').textContent,/260 千卡/);
});

test('a package label without an intake cannot be logged as one whole cup by AI', async t=>{
  const logs=[];
  await conversation(t,()=>({action:{type:'log',kind:'drink',description:'牛奶'},estimate:{items:[
    {name:'牛奶',kind:'drink',served:null,consumed:null,label:{basis:'mL',values:{kcal:60,protein:3}}},
  ]}}),{onLog:async items=>logs.push(items)});
  await say('记录牛奶');
  assert.ok(button('保存到日志').disabled);
  await type(host.querySelector('.proposal .amount-line input'),'200');
  await click('保存到日志');
  assert.equal(logs.length,1);
  assert.equal(intake(logs[0][0]).kcal,120);
});

test('cancelling retires drink fallback actions, and older suggested logs do not pile up',async t=>{
  await conversation(t,({question})=>question.includes('星河')
    ? {answer:'没有可靠数据。',notFoundDrink:{name:'星河饮品',kind:'drink'}}
    : {answer:'参考做法',suggestedLog:{description:'燕麦',label:'燕麦'}},
  {onOpenCapture:()=>assert.fail('should not open camera')});
  await say('帮我记一杯星河饮品');
  assert.ok(button('手动填写'));
  await say('取消');
  assert.ok(!button('手动填写'));
  assert.match(host.textContent,/没有可靠数据/);
  await say('做个什么早餐比较方便？');
  await say('有没有简单一点的？');
  assert.equal(host.querySelectorAll('.template-chip').length,1);
});

test('the facts for a fractional serving in a skill are readable and retain the label basis',async t=>{
  const record={id:'local',name:'自制拿铁',day,created:Date.now(),items:[
    {id:'cup',kind:'drink',name:'自制拿铁',served:350,consumed:87.5,label:{basis:'mL',values:{kcal:60}},source:'label'},
  ]};
  await conversation(t,()=>assert.fail('opening the context cannot run the skill'),{initial:record,rows:[record],
    skill:{id:'mine',name:'测试技能',purpose:'检查营养',fields:[],instruction:'读标签'}});
  await click('本次会发送的餐食记录');
  const facts=host.querySelector('.disclosure-panel').textContent;
  assert.match(facts,/87\.5 mL/);
  assert.match(facts,/52\.5 千卡/);
  assert.match(facts,/每 100 mL/);
  assert.doesNotMatch(facts,/current|consumed|served|Missing fields/);
});

test('Chinese evidence distinguishes the rest of the day from the complete day with a partial cup',async t=>{
  const drink={id:'coffee',day,created:Date.now(),name:'拿铁',kind:'drink',
    items:[{id:'cup',kind:'drink',name:'拿铁',served:350,consumed:87.5,nutrition:{kcal:210,caffeine:90}}]};
  const other={id:'other',day,name:'面包',created:1,items:[{kind:'food',name:'面包',consumed:50,served:50,nutrition:{kcal:120,sugar:4}}]};
  await conversation(t,()=>({answer:'根据你选的这餐。',ids:['day-totals','day-including-current']}),
    {initial:drink,rows:[other,drink],allRecords:[other,drink],save:async row=>row});
  await say('怎么搭配下午茶？');
  await click('记录依据');
  const text=host.querySelector('.disclosure-panel').textContent;
  assert.match(text,/当日其他记录.*120 千卡.*糖 4 g/);
  assert.match(text,/含本餐.*172\.5 千卡.*咖啡因 22\.5 mg.*87\.5 mL/);
  assert.doesNotMatch(text,/entries|caffeine|fluid|kcal/);
});

test('an unknown evidence ID does not hide the answer or invent support for it', async t=>{
  await conversation(t,()=>({answer:'保留这条回答。',ids:['unavailable']}));
  await say('这个菜通常怎么制作？');
  assert.match(host.textContent,/保留这条回答/);
  assert.ok(!button('记录依据'));
});

test('empty chat offers log template without contacting the model until the user finishes typing',async t=>{
  await conversation(t,()=>assert.fail('no call while preparing a log'));
  await click('记一餐');
  assert.match(host.querySelector('.chat-composer textarea').value,/帮我记/);
  await until(() => host.querySelector('.chat-composer textarea') === document.activeElement, 'Template should focus the composer');
});

test('water questions use the named date offline and exclude pending cups', async t => {
  const todayDay = '2026-12-13';
  const rows = [{ day, items:[{ kind:'water', name:'白水', served:350, consumed:350 }] }, row];
  const today = { day:todayDay, items:[{ name:'牛奶', kind:'drink', served:250, consumed:125, nutrition:{ kcal:160 } }] };
  let calls = 0;
  await conversation(t, () => { calls++; }, { rows, allRecords:[...rows,today], todayDay,
    config:{}, view:'water', settings:{waterGoal:1800} });
  await click('那天喝了多少水？');
  await say('今天喝了多少水？');
  await say('昨天一共喝了多少白水？');
  await say('离饮水目标还差多少？');
  const replies = [...host.querySelectorAll('.ai-message')].map(el => el.textContent);
  assert.match(replies[0], /2026-12-12.*350 mL/);
  assert.match(replies[1], /今天.*125 mL/);
  assert.match(replies[2], /2026-12-12.*350 mL/);
  assert.match(replies[3], /2026-12-12.*1,450 mL/);
  assert.equal(calls, 0);
});

test('checking a daily total does not submit or discard a pending proposal', async t => {
  const logs = [];
  let calls = 0;
  const rows = [{day, items:[{name:'吐司', kind:'food', served:50, consumed:50, nutrition:{kcal:120}}]}];
  await conversation(t, () => { calls++; return { action:{type:'supplement',kind:'powder',count:1} }; },
    {rows, onLog:async items=>logs.push(items)});
  await say('帮我记一勺蛋白粉');
  await say('今天热量多少？');
  assert.match(host.querySelector('.ai-message').textContent,/120 千卡/);
  assert.ok(host.querySelector('.proposal'));
  assert.equal(calls, 1);
  assert.equal(logs.length, 0);
});

test('the same drink twice prompts for the specific entry before a correction', async t=>{
  const milk = {id:'milk', name:'牛奶',kind:'drink',served:250,consumed:250,nutrition:{kcal:160}};
  const rows = [1,2].map(i=>({day,id:'entry'+i,name:milk.name,created:Date.now()+3600000*i,items:[{...milk,id:'milk'+i,consumed:100*i}]}));
  const edits=[];
  await conversation(t,()=>assert.fail('no model needed'),{ config:{}, rows, onEdit:async(row,item)=>edits.push([row.id,item.id,item.consumed]) });
  await say('牛奶改成150毫升');
  const choices=host.querySelectorAll('.portion-choices .row');
  assert.equal(choices.length,2);
  assert.ok(!button('确认修改'));
  await act(async()=>choices[1].click());
  assert.ok(button('确认修改'));
  assert.equal(edits.length,0);
  await click('确认修改');
  assert.deepEqual(edits,[['entry2','milk2',150]]);
});

test('a retained cloud conflict can be restored through Ask AI after checking the existing record',async t=>{
  const { stampMeal, mergeMeal }=await import('../shared/record-sync.js');
  const original={...row,revision:'base',updatedAt:20,pending:false,items:[{...row.items[0],consumed:400}]};
  const changed=n=>stampMeal(original,{...original,revision:'v'+n,updatedAt:n,
    items:[{...original.items[0],consumed:n}]});
  const merged=mergeMeal(changed(150),changed(200));
  const edits=[];
  await conversation(t,()=>assert.fail('offline restore'),{config:{},rows:[merged],
    onEdit:async(before,item)=>edits.push([before.id,before.items[0].consumed,item.id,item.consumed])});
  await say('恢复茶的另一版');
  assert.match(host.querySelector('.proposal')?.textContent??'',/150 mL/);
  assert.deepEqual(edits,[]);
  await say('取消');
  assert.deepEqual(edits,[]);
  await say('恢复茶的另一版');
  await click('确认修改');
  assert.deepEqual(edits,[['a',200,'d',150]]);
  await say('恢复鸡蛋的另一版');
  assert.match(host.textContent,/没有.*另一版/);
  assert.equal(edits.length,1);
});
