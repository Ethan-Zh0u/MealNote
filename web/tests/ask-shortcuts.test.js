import test from 'node:test';
import assert from 'node:assert/strict';
import { conversation, day, host, say, click, button, act, until } from './fixtures/ui.js';
import { intake } from '../shared/nutrition.js';
import { getLocal } from '../src/local.js';

const recipe={id:'a',kind:'powder',name:'甲牌原味蛋白粉',grams:30,values:{kcal:120,protein:24}};
const tag={id:'coffee',kind:'drink',name:'冰美式',served:400,consumed:400,nutrition:{kcal:8,caffeine:140}};
async function offline(t, options={}) {
  const logs=[];
  await conversation(t,()=>assert.fail('no AI needed'),{ config:{}, offline:true, settings:{supplements:[recipe],tags:[tag]},
    onLog:async(items,target)=>logs.push({items,target}), ...options });
  return logs;
}

test('a measured water request previews a plain water entry offline and asks for one confirmation',async t=>{
  const logs=await offline(t);
  await say('我刚喝了300毫升水');
  assert.ok(button('保存到日志'));
  assert.match(host.querySelector('.proposal').textContent,/300 mL/);
  assert.equal(logs.length,0);
  await say('确认');
  assert.equal(logs.length,1);
  assert.equal(logs[0].items[0].kind,'water');
  assert.equal(intake(logs[0].items[0]).fluid,300);
});

test('the offline journal offers examples that can be answered without a configured model',async t=>{
  const logs=await offline(t);
  assert.ok(!button('如果今晚练力量呢？'));
  await click('今天吃了多少蛋白质？');
  assert.ok(!host.querySelector('[role=alert]'));
  await until(()=>host.querySelector('.reply-body'));
  assert.equal(logs.length,0);
});

test('a coffee correction in the same chat changes the cup estimate once and uses the requested date',async t=>{
  const logs=await offline(t,{day:'2026-12-10',todayDay:day});
  await say('昨天喝了两杯拿铁');
  assert.match(host.querySelector('.proposal')?.textContent??'',/700 mL/);
  await say('拿铁改成半杯');
  assert.match(host.querySelector('.proposal').textContent,/175 mL/);
  await say('确认保存');
  assert.equal(logs.length,1);
  assert.equal(logs[0].target,'2026-12-11');
  assert.equal(intake(logs[0].items[0]).kcal,70);
});

test('a backdated latte keeps the cup, portion, time of day and updated milk through a caffeine question',async t=>{
  const logs=[];
  await offline(t,{onLog:async(items,target,shortcut,period)=>logs.push({items,target,period})});
  await say('帮我记昨天晚上喝了一杯拿铁。');
  await say('350，不过只喝了一半。');
  assert.match(host.querySelector('.proposal')?.textContent??'',/175 mL/);
  await say('有多少咖啡因？');
  assert.match([...host.querySelectorAll('.reply-body')].at(-1)?.textContent??'',/75 mg/);
  await say('哦对了，是燕麦奶的。');
  assert.ok(!host.querySelector('[role=alert]'));
  assert.equal(logs.length,0);
  await say('保存。');
  assert.equal(logs.length,1);
  assert.equal(logs[0].items.length,1);
  const item=logs[0].items[0];
  assert.deepEqual([item.served,item.consumed,item.milk,intake(item).caffeine],[350,175,'Oat milk',75]);
  assert.notEqual(intake(item).kcal,70);
  assert.deepEqual([logs[0].target,logs[0].period],['2026-12-11','evening']);
});

test('a mixed breakfast can be refined over several turns without replacing the other food',async t=>{
  const logs=await offline(t);
  await say('两个鸡蛋和两杯拿铁');
  await say('哦对了，是燕麦奶的。');
  await say('拿铁是三份浓缩');
  await say('拿铁有多少咖啡因？');
  assert.match([...host.querySelectorAll('.reply-body')].at(-1)?.textContent??'',/450 mg/);
  assert.equal(logs.length,0);
  await say('确认');
  assert.equal(logs.length,1);
  const [eggs,latte]=logs[0].items;
  assert.deepEqual([eggs.consumed,latte.milk,latte.shots,latte.consumed,intake(latte).caffeine],
    [100,'Oat milk',3,700,450]);
});

test('spoken backfill keeps the meal through a detour, a leftover fraction and an ownership correction',async t=>{
  const logs=[],calls=[];
  await conversation(t,body=>{
    calls.push(body.question);
    if(body.question.includes('热量')) return {answer:'两个鸡蛋约 143 千卡。',contextual:true,ids:[]};
    if(body.question.includes('五百')) return {action:{type:'water',ml:333}};
    return {answer:'水喝了多少？',task:{intent:'water_amount',mix:{index:1,others:[
      {action:{type:'log',kind:'food',description:'两个鸡蛋'},estimate:{items:[{
        kind:'food',name:'水煮蛋（2 个）',served:100,consumed:100,nutrition:{kcal:143},
      }]}}
    ]}},ids:[],contextual:true};
  },{onLog:async(items,target,shortcut,period)=>logs.push({items,target,period})});
  await say('帮我补一下，昨儿晚上吃了俩鸡蛋，外加一杯水。');
  await say('那会儿的鸡蛋热量大概多少？');
  await say('水的话，杯子是五百的，剩了大概三分之一。');
  const card=()=>host.querySelector('.proposal')?.textContent??'';
  assert.match(card(),/水煮蛋.*白水.*333.*mL.*2026-12-11.*晚上/);
  await say('等下，蛋有一个是我室友吃的，我就吃了一个。');
  assert.match(card(),/水煮蛋.*50 g/);
  assert.equal(logs.length,0);
  await say('就按这个记吧');
  assert.equal(logs.length,1);
  assert.deepEqual([logs[0].target,logs[0].period],['2026-12-11','evening']);
  assert.deepEqual(logs[0].items.map(i=>[i.served,i.consumed]),[[50,50],[500,333.3]]);
  assert.ok(!calls.includes('就按这个记吧'));
});

test('a pending dinner wins over a similar saved breakfast during a read, correction and pause',async t=>{
  const account=crypto.randomUUID();
  const chat=()=>getLocal(account,'chat-day-'+day);
  const breakfast={id:'today',name:'早餐',day,period:'morning',items:[
    {id:'todayEgg',name:'水煮蛋',kind:'food',served:50,consumed:50,nutrition:{kcal:75}},
  ]};
  const calls=[],logs=[];
  await conversation(t,body=>{
    calls.push(body.question);
    return {answer:'水喝了多少？',task:{intent:'water_amount',mix:{index:1,others:[
      {action:{type:'log',kind:'food',description:'两个鸡蛋'}},
    ]}},ids:[],contextual:true};
  },{account,rows:[breakfast],allRecords:[breakfast],onLog:async(items,target,shortcut,period,sourceTurn)=>logs.push({items,target,period,sourceTurn})});
  const question='帮我补一下，昨儿晚上吃了俩鸡蛋，外加一杯水。';
  await say(question);
  const sourceTurn=(await chat()).task.sourceTurn;
  await say('那会儿的鸡蛋热量大概多少？');
  assert.match(host.textContent,/2026-12-11.*143 千卡.*水/s);
  assert.equal((await chat()).task.sourceTurn,sourceTurn);
  await say('其实我只吃了一个鸡蛋。');
  assert.equal((await chat()).task.sourceTurn,sourceTurn);
  await say('那杯水是四百的，最后剩了四分之一。');
  await say('我再想想，先别记。');
  await say('这顿现在都有啥？');
  assert.equal(logs.length,0);
  assert.match(host.querySelector('.proposal')?.textContent??'',/水煮蛋.*50 g.*白水.*300 mL.*2026-12-11.*晚上/);
  await say('就按这个记吧');
  assert.deepEqual(calls,[question]);
  assert.equal(logs.length,1);
  assert.deepEqual([logs[0].target,logs[0].period],['2026-12-11','evening']);
  assert.deepEqual(logs[0].items.map(i=>[i.served,i.consumed]),[[50,50],[400,300]]);
  assert.equal(breakfast.items[0].nutrition.kcal,75);
  assert.equal(logs[0].sourceTurn,sourceTurn);
  assert.ok((await chat()).turns.find(t=>t.id===sourceTurn).completed);
});

test('holding a pending water question leaves the other items intact without creating a duplicate request',async t=>{
  const logs=await offline(t);
  await say('昨天午饭吃了两个鸡蛋，还喝了一杯水，帮我记一下。');
  await say('先别保存');
  assert.match(host.textContent,/保留.*水/);
  await say('确认');
  assert.match(host.querySelector('[role=alert]')?.textContent??'',/水.*毫升/);
  assert.equal(logs.length,0);
  await say('水不记了');
  assert.match(host.querySelector('.proposal')?.textContent??'',/水煮蛋.*100 g/);
  await say('就这么记吧');
  assert.equal(logs.length,1);
  assert.deepEqual(logs[0].items.map(i=>i.name),['水煮蛋']);
});

test('an unknown glass of water asks for the size and accepts a short reply',async t=>{
  const logs=await offline(t);
  await say('喝了一杯白水');
  assert.ok(button('250 mL'));
  assert.equal(button('保存到日志'),undefined);
  await click('250 mL');
  await until(()=>button('保存到日志'));
  await click('保存到日志');
  assert.equal(intake(logs[0].items[0]).fluid,250);
  assert.equal(logs.length,1);
});

test('an unfinished drink requires its actual volume, survives a question, and never logs the default cup',async t=>{
  const logs=await offline(t);
  await say('两个鸡蛋和一杯拿铁');
  await say('我没喝完');
  assert.match([...host.querySelectorAll('.reply-body')].at(-1)?.textContent??'',/拿铁.*毫升/);
  assert.ok(button('保存到日志').disabled);
  await say('保存');
  assert.equal(logs.length,0);
  await say('今天的热量呢？');
  await say('大概一百五十');
  assert.match(host.querySelector('.proposal').textContent,/150 mL/);
  await say('保存');
  assert.deepEqual(logs.map(l=>l.items.map(i=>[i.name,i.served,i.consumed])),[
    [['水煮蛋',100,100],['拿铁',350,150]],
  ]);
});

test('an unfinished drink is selected before confirmation and stays the amount target through a detour',async t=>{
  const logs=await offline(t);
  await say('一杯拿铁和一杯美式');
  await say('我没喝完');
  assert.ok(host.querySelector('.portion-choices'));
  await say('保存');
  assert.equal(logs.length,0);
  await say('第一杯');
  assert.ok(button('保存到日志').disabled);
  await say('美式有多少咖啡因？');
  await say('大概一百五十');
  await say('保存');
  assert.deepEqual(logs[0]?.items.map(i=>[i.name,i.consumed]),[['拿铁',150],['美式咖啡',350]]);
});

test('a short answer about unfinished water keeps the original bottle and the rest of breakfast',async t=>{
  const logs=await offline(t);
  await say('一个鸡蛋和500毫升水');
  await say('水没喝完');
  await say('我喝了200毫升');
  await say('保存');
  assert.deepEqual(logs[0]?.items.map(i=>[i.served,i.consumed]),[[50,50],[500,200]]);
});

test('a partial serving on a named line can be answered by what was left, without modifying its neighbor',async t=>{
  const logs=await offline(t);
  await say('一杯牛奶和一杯拿铁');
  await say('拿铁我没喝完');
  await say('还剩100毫升');
  await say('保存');
  assert.deepEqual(logs[0]?.items.map(i=>[i.name,i.consumed]),[['全脂牛奶',240],['拿铁',250]]);
});

test('one water clarification has a stable entry key while a fresh identical request has a different one',async t=>{
  const account=crypto.randomUUID(),key='chat-day-'+day;
  const confirmed=[];
  await offline(t,{account,onLog:async(items,date,shortcut,period,sourceTurn)=>confirmed.push(sourceTurn)});
  for(let i=0; i<2; i++) {
    await say('昨天一杯水');
    const active=await getLocal(account,key);
    const prompt=active.turns.at(-1);
    assert.equal(active.task.sourceTurn,prompt.id);
    await say('那今天的蛋白质呢？');
    await say('330');
    await say('确认');
    const done=await getLocal(account,key);
    assert.equal(done.task,null);
    const match=done.turns.find(t=>t.id===prompt.id);
    assert.ok(match.completed);
    assert.deepEqual(match.quickReplies,[]);
    assert.equal(confirmed[i],prompt.id);
  }
  assert.notEqual(confirmed[0],confirmed[1]);
});

test('a factual interruption does not lose the rest of a backdated lunch awaiting water volume',async t=>{
  const logs=[];
  await offline(t,{onLog:async(items,target,shortcut,period)=>logs.push({items,target,period})});
  await say('昨天午饭吃了两个鸡蛋，还喝了一杯水，帮我记一下。');
  assert.ok(button('250 mL'));
  assert.ok(!host.querySelector('.proposal'));
  await say('今天的热量呢？');
  await say('330');
  const text=host.querySelector('.proposal')?.textContent;
  assert.match(text??'',/水煮蛋/);
  assert.match(text??'',/330 mL/);
  assert.equal(logs.length,0);
  await say('鸡蛋不是两个，是一个。');
  await say('确认');
  assert.equal(logs.length,1);
  assert.deepEqual(logs[0].items.map(i=>i.consumed),[50,330]);
  assert.deepEqual([logs[0].target,logs[0].period],['2026-12-11','midday']);
});

test('listing a past dinner then asking about calories or correcting the portion stays on that dinner',async t=>{
  const item={...tag,id:'drink',name:'拿铁',nutrition:{kcal:160},served:400,consumed:400};
  const today={id:'t',day,items:[{...item,id:'today',consumed:350}],period:'morning'};
  const evening={id:'eve',day:'2026-12-11',items:[item],period:'evening'};
  const updates=[];
  const logs=await offline(t,{rows:[today],allRecords:[today,evening],onEdit:async(...args)=>updates.push(args)});
  await say('昨晚吃了什么，喝了什么？');
  assert.match(host.querySelector('.reply-body')?.textContent??'',/2026-12-11.*拿铁 400 mL/);
  await say('那热量呢？');
  assert.match([...host.querySelectorAll('.reply-body')].at(-1)?.textContent??'',/2026-12-11.*160 千卡/);
  await say('拿铁只喝了一半');
  assert.match(host.querySelector('.proposal')?.textContent??'',/200 mL/);
  assert.equal(updates.length,0);
  await say('确认');
  assert.equal(logs.length,0);
  assert.equal(updates.length,1);
  assert.equal(updates[0][0].id,evening.id);
  assert.equal(updates[0][1].consumed,200);
});

test('abandoning a volume review clears the prior water prompt as well', async t=>{
  const logs = await offline(t);
  await say('喝了水');
  await click('250 mL');
  await click('放弃');
  await until(() => !host.querySelector('.proposal'));
  assert.ok(!button('250 mL'));
  await say('300');
  assert.ok(!button('保存到日志'));
  assert.equal(logs.length,0);
});

test('an offline mixed breakfast can be expanded and corrected by name without losing the request', async t=>{
  const logs = await offline(t);
  const request = '早餐吃了两个水煮蛋和一根香蕉，喝了250毫升牛奶';
  await say(request);
  await say('牛奶改成150毫升');
  await say('我只吃了一个水煮蛋');
  await say('去掉香蕉');
  await say('再加一片全麦面包');
  assert.equal(host.querySelectorAll('.proposal').length,1);
  assert.equal(host.querySelectorAll('.meal-line').length,3);
  assert.match(host.querySelector('.user-message').textContent,/早餐吃了.*牛奶.*再加一片全麦面包/);
  assert.equal(logs.length,0);
  await say('确认保存');
  assert.deepEqual(logs[0].items.map(i=>[i.name,i.consumed]),[['水煮蛋',50],['全脂牛奶',150],['全麦面包',36]]);
  assert.equal(host.querySelector('.user-message small').textContent,request);
  await say('确认保存');
  assert.equal(logs.length,1);
  assert.match(host.querySelector('[role=alert]').textContent,/没有待确认/);
});

test('add a glass to an open meal, block an incomplete save and use only the missing amount',async t=>{
  const logs=await offline(t);
  await say('昨晚吃了一个苹果，喝了半杯拿铁');
  await say('我还喝了一杯水');
  assert.match(host.querySelector('.proposal').textContent,/白水/);
  assert.ok(button('保存到日志').disabled);
  await say('确认');
  assert.equal(logs.length,0);
  await say('那热量呢？');
  await say('喝了330毫升');
  assert.ok(!button('保存到日志').disabled);
  assert.equal(host.querySelectorAll('.proposal').length,1);
  await say('再来一枚鸡蛋');
  await say('保存');
  assert.equal(logs.length,1);
  assert.deepEqual(logs[0].items.map(i=>i.consumed),[200,175,330,50]);
  assert.equal(logs[0].target,'2026-12-11');
});

test('an offline addition from details is appended exactly once to the selected saved entry',async t=>{
  const initial={id:'meal',name:'面包',day,items:[{id:'bread',name:'面包',kind:'food',served:40,consumed:40,nutrition:{kcal:100}}]};
  const writes=[];
  const logs=await offline(t,{initial,save:async next=>writes.push(next)});
  await say('我又吃了个苹果');
  assert.match(host.querySelector('.proposal')?.textContent??'',/苹果/);
  await say('还喝了一瓶500ml的矿泉水');
  assert.equal(writes.length,0);
  await say('确认');
  assert.equal(logs.length,0);
  assert.equal(writes.length,1);
  assert.equal(writes[0].id,initial.id);
  assert.deepEqual(writes[0].items.map(i=>i.consumed),[40,200,500]);
  assert.equal(writes[0].items[0].id,'bread');
});

test('a single item removed from a preview never touches the day’s entries', async t => {
  const logs = await offline(t,{ onDeleteEntry:()=>assert.fail('cannot touch a saved record') });
  await say('记一杯冰美式');
  await say('冰美式没喝');
  assert.ok(!host.querySelector('.proposal'));
  assert.equal(logs.length,0);
});

test('a known scoop or measured amount uses its saved recipe without asking for package facts again',async t=>{
  const logs=await offline(t);
  await say('喝了一勺半蛋白粉');
  assert.match(host.querySelector('.proposal')?.textContent??'',/甲牌原味蛋白粉/);
  await click('保存到日志');
  assert.equal(intake(logs[0].items[0]).kcal,180);
  await say('帮我记40克甲牌原味蛋白粉');
  await click('保存到日志');
  assert.equal(intake(logs[1].items[0]).kcal,160);
});

test('an offline scoop without a recipe has no nutrition until a reference or label is accepted',async t=>{
  const logs=await offline(t,{settings:{}});
  await say('记录一勺蛋白粉');
  assert.ok(button('按常规蛋白粉估算 (30 g/勺)'));
  assert.ok(button('只记用量'));
  assert.ok(!button('保存到日志'));
  assert.ok(!button('仅记录已知信息'));
  await say('确认保存');
  assert.equal(logs.length,0);
  assert.match(host.querySelector('[role=alert]').textContent,/用量/);
  await click('按常规蛋白粉估算 (30 g/勺)');
  assert.ok(!host.querySelector('[role=alert]'));
  await say('确认保存');
  assert.equal(logs.length,1);
  assert.equal(intake(logs[0].items[0]).kcal,120);
});

test('a time-of-day answer chooses the original matched entry and still requires confirmation',async t=>{
  const cup={id:'latte',kind:'drink',name:'拿铁',served:350,consumed:350,nutrition:{kcal:140,caffeine:150}};
  const allRecords=['morning','evening'].map(period=>({id:period,day:'2026-12-11',period,items:[{...cup,id:period+'-cup'}]}));
  const edits=[];
  await offline(t,{allRecords,onEdit:async(row,items)=>{edits.push(row.id);return {...row,items}}});
  await say('昨天的拿铁多少卡？');
  await say('那杯改成半杯');
  assert.equal(host.querySelectorAll('.portion-choices .row').length,2);
  await say('今天早上那杯');
  assert.equal(host.querySelectorAll('.portion-choices .row').length,2);
  await say('昨晚那杯');
  assert.match(host.querySelector('.proposal')?.textContent??'',/175 mL/);
  assert.deepEqual(edits,[]);
  await say('保存');
  assert.deepEqual(edits,['evening']);
});

test('multiple named recipes prompt once and use only the selected recipe',async t=>{
  const logs=await offline(t,{settings:{supplements:[recipe,{...recipe,id:'b',name:'乙牌巧克力蛋白粉',values:{kcal:140,protein:28}},
    {...recipe,id:'c',draft:true,name:'还没填完'}]}});
  await say('记一勺蛋白粉');
  const options = host.querySelectorAll('.portion-choices .row');
  assert.equal(options.length,2);
  assert.equal(logs.length,0);
  await act(async()=>options[1].click());
  await click('保存到日志');
  assert.equal(logs[0].items[0].recipeId,'b');
  assert.equal(intake(logs[0].items[0]).kcal,140);
});

test('naming a shortcut after asking about the day keeps the full shake and updates only its scoop weight',async t=>{
  const logs=await offline(t,{settings:{supplements:[recipe,{...recipe,id:'b',name:'乙牌抹茶蛋白粉',
    values:{},label:{basis:'g',values:{kcal:400,protein:75}}}]}});
  await say('昨晚用250毫升牛奶冲了一勺蛋白粉');
  assert.equal(host.querySelectorAll('.portion-choices .row').length,2);
  assert.match(host.querySelector('.portion-choices').textContent,/乙牌抹茶蛋白粉/);
  await say('今天喝了多少水？');
  await say('乙牌抹茶蛋白粉');
  assert.equal(host.querySelectorAll('.proposal .meal-line').length,2);
  await say('每勺40克');
  assert.equal(logs.length,0);
  await say('确认');
  assert.equal(logs.length,1);
  const {target,items}=logs[0];
  assert.equal(target,'2026-12-11');
  assert.deepEqual(items.map(i=>i.consumed),[250,1]);
  assert.equal(items[1].recipeId,'b');
  assert.equal(items[1].gramsPerUnit,40);
  assert.equal(intake(items[1]).protein,30);
});

test('saved drink names keep their own cup size and caffeine when logging half a cup',async t=>{
  const logs=await offline(t);
  await say('我喝了半杯冰美式');
  await click('保存到日志');
  assert.equal(logs[0].items[0].consumed,200);
  assert.equal(intake(logs[0].items[0]).caffeine,70);
});

test('a question about a mixed preview uses only that unsaved meal',async t=>{
  const logs=await offline(t);
  await say('帮我记一杯冰美式');
  await say('这杯有多少咖啡因？');
  assert.match(host.querySelector('.ai-message')?.textContent??'',/140 mg/);
  assert.ok(button('保存到日志'));
  assert.equal(logs.length,0);
});

test('short amounts in a preview update that item instead of starting a new operation',async t=>{
  const logs=await offline(t);
  await say('记一杯冰美式');
  await say('半杯');
  assert.match(host.querySelector('.proposal').textContent,/200 mL/);
  await say('150ml');
  await click('保存到日志');
  assert.equal(logs.length,1);
  assert.equal(logs[0].items[0].consumed,150);
  assert.equal(intake(logs[0].items[0]).caffeine,52.5);
});

test('logging today from a historical journal previews the target date and stores it once',async t=>{
  const logs=await offline(t,{day:'2026-12-10',todayDay:day});
  await say('今天喝了300毫升水');
  assert.match(host.querySelector('.proposal')?.textContent??'',/2026-12-12/);
  await click('保存到日志');
  assert.equal(logs[0].target,'2026-12-12');
  await say('帮我补记昨天一杯白水');
  await say('330');
  assert.match(host.querySelector('.proposal')?.textContent??'',/2026-12-11/);
  await click('保存到日志');
  assert.equal(logs[1].target,'2026-12-11');
  assert.equal(logs[1].items[0].consumed,330);
});

test('a day correction changes only the active preview, keeps the meal and still needs confirmation',async t=>{
  const logs=await offline(t);
  await say('两个水煮蛋和一根香蕉');
  await say('这顿其实是昨天的');
  assert.match(host.querySelector('.proposal').textContent,/2026-12-11/);
  await say('鸡蛋改成一个');
  await say('把这笔改到2026-12-14');
  assert.match(host.querySelector('[role=alert]')?.textContent??'',/今天或之前/);
  assert.match(host.querySelector('.proposal').textContent,/2026-12-11/);
  await say('改到12月9日');
  assert.match(host.querySelector('.proposal').textContent,/2026-12-09/);
  assert.equal(logs.length,0);
  await say('确认保存');
  assert.deepEqual(logs.map(l=>[l.target,l.items.map(i=>i.consumed)]),[['2026-12-09',[50,126]]]);
});

test('a time correction on a review can move the meal across days, then adjust just its period',async t=>{
  const logs=[];
  await offline(t,{onLog:async(items,target,shortcut,period)=>logs.push({items,target,period})});
  await say('今天早餐两个水煮蛋');
  await say('不是今天，是昨天晚饭');
  assert.match(host.querySelector('.proposal').textContent,/2026-12-11/);
  assert.match(host.querySelector('.proposal').textContent,/晚上/);
  await say('改到12月14日午餐');
  assert.match(host.querySelector('[role=alert]')?.textContent??'',/今天或之前/);
  await say('改成午餐');
  assert.match(host.querySelector('.proposal').textContent,/中午/);
  assert.equal(logs.length,0);
  await say('确认');
  assert.deepEqual(logs.map(l=>[l.target,l.period,l.items[0].consumed]),[['2026-12-11','midday',100]]);
});

test('separately dated meals get one review each and no second write until confirmed',async t=>{
  const logs=[];
  await offline(t,{onLog:async(items,target,shortcut,period)=>logs.push({items,target,period})});
  await say('昨天早饭两个鸡蛋，喝了200毫升牛奶，午饭100克米饭，今天早上一个苹果');
  assert.match(host.querySelector('.proposal')?.textContent??'',/水煮蛋.*全脂牛奶/);
  await say('牛奶只喝了一半');
  await say('保存');
  assert.equal(logs.length,1);
  assert.match(host.querySelector('.proposal').textContent,/白米饭/);
  assert.match(host.querySelector('.proposal').textContent,/2026-12-11 中午/);
  await say('跳过这步');
  assert.equal(logs.length,1);
  assert.match(host.querySelector('.proposal').textContent,/苹果/);
  await say('保存');
  assert.deepEqual(logs.map(l=>[l.target,l.period,l.items.map(i=>i.consumed)]),[
    ['2026-12-11','morning',[100,100]], [day,'morning',[200]],
  ]);
});

test('an abbreviated question still refers to the day just asked about',async t=>{
  const row=(day,n)=>({day,items:[{name:'鸡蛋',kind:'food',served:100,consumed:100,nutrition:{kcal:2*n,protein:n}}]});
  const logs=await offline(t,{day:'2026-12-10', todayDay:day,
    allRecords:[row(day,6),row('2026-12-11',8),row('2026-12-10',10)]});
  await say('昨天吃了多少热量？');
  await say('那蛋白质呢？');
  assert.match([...host.querySelectorAll('.ai-message')].at(-1).textContent,/2026-12-11.*8 g/);
  await say('今天的呢？');
  assert.match([...host.querySelectorAll('.ai-message')].at(-1).textContent,/今天.*6 g/);
  assert.equal(logs.length,0);
});

test('a factual question can interrupt a backdated water log without changing its date',async t=>{
  const logs=await offline(t,{day:'2026-12-10',todayDay:day});
  await say('帮我补记昨天一杯白水');
  await say('今天喝了多少水？');
  await say('我喝了330毫升水');
  assert.match(host.querySelector('.proposal').textContent,/2026-12-11/);
  assert.equal(logs.length,0);
  await say('确认保存');
  assert.deepEqual(logs.map(x=>[x.target,x.items[0].consumed]),[['2026-12-11',330]]);
});

test('a water clarification inherits the expressed period unless a new date is given',async t=>{
  const logs=[];
  await offline(t,{onLog:async(items,date,shortcut,period)=>logs.push([date,period])});
  for(const answer of ['330毫升','今天喝了330毫升水']) {
    await say('昨晚喝了一杯水');
    await say(answer);
    await say('保存');
  }
  assert.deepEqual(logs,[['2026-12-11','evening'],[day,undefined]]);
});

test('a model-decoded water answer resumes an unfinished mixed intake and cannot swallow a later separate log',async t=>{
  const logs=[];
  await conversation(t,async({question})=>{
    if(question.includes('徒步'))return {answer:'水喝了多少？',task:{intent:'water_amount',mix:{index:1,
      others:[{action:{type:'log',kind:'food',description:'一个鸡蛋'},estimate:{items:[
        {kind:'food',name:'鸡蛋',served:50,consumed:50,nutrition:{kcal:72}},
      ]}}]}},contextual:true};
    if(question.includes('多大'))return {answer:'你实际喝了多少？',task:{intent:'water_amount'},contextual:true};
    return {action:{type:'water',ml:380}};
  },{onLog:async(items,target,shortcut,period)=>logs.push([items.map(i=>i.consumed),target,period])});
  await say('昨晚徒步回来吃了鸡蛋，又喝了杯水');
  await say('我想想，杯子有多大来着');
  await say('想起来了，刚才那杯白水我喝了380毫升左右吧');
  await say('保存');
  assert.deepEqual(logs,[[[50,380],'2026-12-11','evening']]);
  await say('昨晚徒步回来吃了鸡蛋，又喝了杯水');
  await say('今天跑完步又单独喝了380毫升水');
  await say('保存');
  assert.deepEqual(logs[1],[[380],day,undefined]);
});

test('a remote clarification follows the same date rules as a local water question',async t=>{
  const logs=[];
  let calls=0;
  await conversation(t,async()=>{calls++;return {answer:'喝了多少毫升？',task:{intent:'water_amount'},contextual:true};},
    {onLog:async(items,target)=>logs.push({items,target})});
  await say('昨天徒步途中喝了一瓶水');
  await say('330 mL');
  await say('确认保存');
  assert.equal(calls,1);
  assert.deepEqual(logs.map(x=>[x.target,x.items[0].consumed]),[['2026-12-11',330]]);
});

test('an exact recipe choice resumes a backdated shake locally after an unrelated question', async t=>{
  const logs=[];
  let requests=0;
  const task={intent:'choose_recipe',kind:'powder',product:'',count:1.5,
    mix:{index:0,others:[{action:{type:'water',ml:250}}]}};
  await conversation(t,async()=>{requests++;return {answer:'用的哪款？',task,contextual:true};},
    {settings:{supplements:[recipe,{...recipe,id:'b',name:'另一款蛋白粉'}]},
      onLog:async(items,target)=>logs.push({items,target})});
  await say('帮我补记昨天一勺半蛋白粉用250毫升水冲的');
  await say('今天喝了多少水？');
  await say(recipe.name);
  assert.equal(requests,1);
  assert.equal(logs.length,0);
  await say('确认保存');
  assert.equal(logs[0].target,'2026-12-11');
  assert.deepEqual(logs[0].items.map(i=>[i.kind,i.consumed]),[['supplement',1.5],['water',250]]);
});

test('a spoken ordinal refers to the displayed recipe list even after a read and a different storage order',async t=>{
  const logs=[];
  let requests=0;
  const second={...recipe,id:'b',name:'乙牌原味蛋白粉'};
  const task={intent:'choose_recipe',kind:'powder',product:'',count:1.5,
    mix:{index:1,others:[{action:{type:'water',ml:250}}]}};
  await conversation(t,async()=>{requests++;return {answer:'用的哪款？',task,contextual:true,quickReplies:[second.name,recipe.name]};},
    {settings:{supplements:[recipe,second]},onLog:async(items,target)=>logs.push({items,target})});
  await say('帮我补记昨天一勺半蛋白粉用250毫升水冲的');
  await say('今天的热量呢？');
  await say('就用第二款吧');
  assert.equal(requests,1);
  await say('确认保存');
  assert.equal(logs[0].target,'2026-12-11');
  assert.deepEqual(logs[0].items.map(i=>[i.kind,i.consumed]),[['water',250],['supplement',1.5]]);
  assert.equal(logs[0].items[1].recipeId,recipe.id);
});

test('a new independent log is available locally even while AI is waiting for a product name',async t=>{
  const logs=[];
  let requests=0;
  const task={intent:'choose_recipe',kind:'powder',product:'',count:1};
  await conversation(t,async()=>{requests++;return {answer:'用的哪款？',task,contextual:true};},
    {onLog:async(items,target)=>logs.push({items,target})});
  await say('昨天健身后喝了一勺蛋白粉');
  await say('今天午饭吃了一个苹果');
  await say('确认保存');
  assert.equal(requests,1);
  assert.deepEqual(logs.map(x=>[x.target,x.items[0].name]),[[day,'苹果']]);
});

test('an explicit daily read takes precedence over an open meal for follow-ups only', async t=>{
  const rows=[{day,items:[{name:'牛奶',kind:'drink',served:200,consumed:200,nutrition:{protein:6,kcal:124}}]}];
  await offline(t,{rows,allRecords:rows});
  await say('两个水煮蛋');
  await say('今天吃了多少热量？');
  await say('那蛋白质呢？');
  const answer=()=>[...host.querySelectorAll('.ai-message')].at(-1).textContent;
  assert.match(answer(),/今天.*蛋白质 6 g/);
  await say('这餐热量呢？');
  assert.match(answer(),/预览.*143 千卡/);
  assert.ok(button('保存到日志'));
});

const scopedMeals=[
  {id:'now',day,created:3,period:'morning',items:[{id:'a',kind:'drink',name:'今日牛奶',served:200,consumed:200,nutrition:{kcal:124,protein:6}}]},
  {id:'prior',day:'2026-12-11',created:2,period:'evening',items:[{id:'b',kind:'food',name:'鸡胸肉',served:100,consumed:100,nutrition:{kcal:165,protein:31}}]},
  {id:'older',day:'2026-12-11',created:1,period:'morning',items:[{id:'c',kind:'food',name:'豆腐',served:100,consumed:100,nutrition:{kcal:70,protein:8}}]},
];
const scopeRows={rows:[scopedMeals[0]],allRecords:scopedMeals};
const itemsSent=request=>request.facts.filter(f=>/^item-/.test(f.id)).map(f=>f.text).join(' ');

test('an open question after a local date query gets the same period, then a local follow-up keeps it',async t=>{
  const sent=[];
  await conversation(t,request=>{sent.push(request);return {answer:'来自鸡胸肉。',ids:['item-1'],contextual:true};},scopeRows);
  await say('昨晚吃了什么？');
  await say('那餐的蛋白质主要来自什么？');
  assert.equal(sent.length,1);
  assert.match(itemsSent(sent[0]),/鸡胸肉/);
  assert.doesNotMatch(itemsSent(sent[0]),/今日牛奶|豆腐/);
  assert.match(sent[0].facts.find(f=>f.id==='journal-day').text,/2026-12-11.*evening/);
  await say('那热量呢？');
  assert.equal(sent.length,1);
  assert.match([...host.querySelectorAll('.reply-body')].at(-1).textContent,/165 千卡/);
  await say('今天蛋白质主要来自什么？');
  assert.match(itemsSent(sent[1]),/今日牛奶/);
  assert.doesNotMatch(itemsSent(sent[1]),/鸡胸肉|豆腐/);
});

test('a backdated preview and an unrelated daily question send separate facts and preserve the review',async t=>{
  const sent=[],logs=[];
  await conversation(t,request=>{sent.push(request);return {answer:'回答',contextual:true};},
    {...scopeRows,onLog:async(items,target)=>logs.push({items,target})});
  await say('昨晚吃了一个鸡蛋');
  await say('这顿里有哪些营养来源？');
  assert.match(sent[0].facts.find(f=>f.id==='journal-day').text,/2026-12-11/);
  assert.match(itemsSent(sent[0]),/proposal.*水煮蛋/);
  assert.doesNotMatch(itemsSent(sent[0]),/今日牛奶/);
  await say('今天早餐的蛋白质主要来自什么？');
  assert.match(itemsSent(sent[1]),/今日牛奶/);
  assert.doesNotMatch(itemsSent(sent[1]),/水煮蛋|鸡胸肉|豆腐/);
  assert.ok(!sent[1].facts.some(f=>f.id==='active-task'));
  await say('保存');
  assert.deepEqual(logs.map(x=>[x.target,x.items[0].name]),[['2026-12-11','水煮蛋']]);
});

for (const [amount,target] of [['一勺','2026-12-11'],['今天喝了一勺',day]]) {
  test('an identified supplement keeps its date until an explicit change ('+amount+')', async t=>{
    const logs=[];
    const task={intent:'identify',kind:'powder',product:recipe.name};
    await conversation(t,async({question})=>question===amount
      ? {action:{type:'supplement',kind:'powder',product:recipe.name,count:1}}
      : {answer:'用了多少？',task,contextual:true},
      {settings:{supplements:[recipe]},onLog:async(items,target)=>logs.push({items,target})});
    await say('我昨天喝的是'+recipe.name);
    await say('今天喝了多少水？');
    await say(amount);
    assert.equal(logs.length,0);
    await say('确认保存');
    assert.deepEqual(logs.map(v=>[v.target,v.items[0].name,v.items[0].consumed]),[[target,recipe.name,1]]);
  });
}

test('after asking how much of the last cup was consumed, a nutrient follow-up stays on that cup',async t=>{
  const rows=[{id:'egg',day,items:[{id:'e',kind:'food',name:'鸡蛋',served:100,consumed:100,nutrition:{kcal:160}}]}];
  let writes=0;
  await offline(t,{rows,allRecords:rows,onLog:async items=>{
    writes++;
    const saved={id:'drink',day,items};
    rows.push(saved);
    return saved;
  }});
  const answer=()=>[...host.querySelectorAll('.ai-message')].at(-1).textContent;
  await say('半杯冰美式');
  await say('确认保存');
  await say('我喝了多少？');
  assert.match(answer(),/200 mL/);
  await say('热量呢？');
  assert.match(answer(),/冰美式.*4 千卡/);
  await say('剩多少？');
  assert.match(answer(),/200 mL/);
  await say('那咖啡因呢？');
  assert.match(answer(),/冰美式.*70 mg/);
  await say('今天的热量呢？');
  assert.match(answer(),/164 千卡/);
  assert.equal(writes,1);
});
