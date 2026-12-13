import assert from 'node:assert/strict';
import test from 'node:test';
import { act, button, click, conversation, day, host, say, type, until, visibleText, window } from './fixtures/ui.js';
import { intake } from '../shared/nutrition.js';

const rice = { id:'r',name:'米饭',kind:'food',served:150,consumed:150,nutrition:{kcal:180} };
const milk = { id:'m',name:'牛奶',kind:'drink',served:250,consumed:250,nutrition:{kcal:160} };
const meal = { id:'lunch', name:'午餐', day, created:1, revision:'old', items:[rice,milk] };
const edits = [{change:{id:'item-1',kind:'amount',value:100,unit:'g'}},
  {change:{id:'item-2',kind:'amount',value:150,unit:'mL'}}];
const first = { action:{type:'log',kind:'both',description:'午餐'},estimate:{items:[rice,milk]} };

test('an explicit cancellation followed by a day question cannot leave a stale edit to save',async t=>{
  await conversation(t,()=>assert.fail('no network needed'),{rows:[meal],allRecords:[meal],
    onEdit:()=>assert.fail('cancelled edit')});
  await say('把牛奶改成150毫升');
  assert.ok(host.querySelector('.proposal'));
  await say('先别保存，算下这样多少大卡。');
  assert.ok(host.querySelector('.proposal'));
  await say('先不改了，跟我说说今天都有啥？');
  assert.equal(!!host.querySelector('.proposal'),false);
  assert.match(host.textContent,/已取消.*米饭.*牛奶 250 mL/s);
  await say('保存');
  assert.match(host.textContent,/没有待确认/);
});

test('a pause is local and leaves the review editable through multiple interruptions',async t=>{
  const logs=[];
  await conversation(t,()=>assert.fail('no remote turn'),{onLog:async rows=>logs.push(rows)});
  await say('两个鸡蛋');
  for (const phrase of ['先别保存。','我再想想，先别记。','Hold on, don’t save yet.']) {
    await say(phrase);
    assert.match(host.querySelector('.proposal')?.textContent??'',/100 g/);
    assert.match(host.textContent,/保留.*(?:预览|核对单)|(?:预览|核对单).*保留/);
    assert.ok(!host.querySelector('[role=alert]'));
    assert.equal(logs.length,0);
  }
  await say('我只吃了一个鸡蛋');
  assert.match(host.querySelector('.proposal')?.textContent??'',/50 g/);
  await say('就按这个记吧');
  assert.deepEqual(logs.map(items=>items.map(i=>i.consumed)),[[50]]);
});

test('a voice confirmation can keep the original meal after a hypothetical addition, never log the extra',async t=>{
  const logs=[];
  await conversation(t,body=>{
    if(body.question.includes('要是'))return {answer:'只是假设，没有添加。',contextual:true,ids:[]};
    return {...first,estimate:{items:[rice],uncertainties:['米饭按剩一半估算','使用同类食物估算']}};
  },{onLog:async items=>logs.push(items)});
  await say('随手帮我记下这份米饭吧');
  await say('米饭改成120克');
  assert.doesNotMatch(host.querySelector('.proposal').textContent,/剩一半/);
  assert.match(host.querySelector('.proposal').textContent,/同类食物估算/);
  await say('那要是加一杯牛奶会多多少，先别加。');
  assert.equal(logs.length,0);
  await say('还是按没加牛奶的存。');
  assert.deepEqual(logs.map(items=>items.map(i=>[i.name,i.consumed])),[[['米饭',120]]]);
});

test('turning a read-only estimate into a log first creates a review, with no implicit confirmation',async t=>{
  const logs=[];
  await conversation(t,body=>{
    if(body.question.includes('估'))return {answer:'午餐约340千卡。',contextual:true,ids:[]};
    return first;
  },{onLog:async(items,date,shortcut,period)=>logs.push([date,period,items.length])});
  await say('昨天中午吃了一碗饭和一杯牛奶，先帮我估一下，不用记。');
  await say('行，就这样记吧。');
  assert.match(host.querySelector('.proposal')?.textContent??'',/米饭.*牛奶.*2026-12-11.*中午/);
  assert.equal(logs.length,0);
  await say('保存');
  assert.deepEqual(logs,[['2026-12-11','midday',2]]);
  await say('就这么记吧');
  assert.equal(!!host.querySelector('.proposal'),false);
  assert.equal(logs.length,1);
});

test('a drink substitution, a portion correction and a question stay on one editable review offline',async t=>{
  const logs=[];
  await conversation(t,()=>assert.fail('no remote call'),{config:{},offline:true,onLog:async items=>logs.push(items)});
  await say('100克米饭和一杯400毫升拿铁');
  await say('拿铁只喝了一半');
  await say('不是拿铁，是美式');
  assert.match(host.querySelector('.proposal').textContent,/美式咖啡.*200 mL/);
  await say('美式还剩多少？');
  assert.match([...host.querySelectorAll('.ai-message')].at(-1).textContent,/200 mL/);
  assert.equal(logs.length,0);
  await say('保存');
  assert.deepEqual(logs.map(items=>items.map(i=>[i.name,i.consumed])),[[['白米饭',100],['美式咖啡',200]]]);
});

test('manual editing in chat opens one review, keeps unchanged rows out of history and needs no AI', async t => {
  const writes = [];
  await conversation(t, () => assert.fail('no model'), { initial:meal, save:async row=>writes.push(row) });
  await click('手动修改');
  assert.equal(host.querySelectorAll('.proposal .meal-row').length, 2);
  assert.equal(host.querySelectorAll('.proposal .diff-row').length, 0);
  assert.ok(button('确认修改').disabled);
  await click('调整 牛奶');
  await click('半杯');
  assert.equal(host.querySelectorAll('.proposal .diff-row').length, 1);
  assert.match(host.querySelector('.proposal-total').textContent, /260 千卡/);
  await click('确认修改');
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].items.map(i => [i.id,i.consumed]), [['r',150],['m',125]]);
  assert.deepEqual(writes[0].portionHistory.map(i=>i.name), ['牛奶']);
  assert.match(writes[0].conversation.at(-1).answer, /整餐合计 260 千卡/);
});

test('manual edits never confirm a pending zero or discard the receipt on a valid intake', async t => {
  const writes = [];
  const initial = { ...meal, name:milk.name, kind:'drink', pending:true, remindAt:42, items:[{...milk, consumed:null}] };
  await conversation(t, () => assert.fail('no model'), { initial,
    onConfirmPending:async (...args) => writes.push(args), save:() => assert.fail('no second write'),
    onPreset:() => assert.fail('shortcut and confirmed record must be written together') });
  await click('手动修改');
  const field = host.querySelector('.proposal .amount-line input');
  await type(field,'0');
  assert.match(host.textContent,/大于 0/);
  assert.ok(button('确认饮用量').disabled);
  await say('确认');
  assert.equal(writes.length,0);
  await type(field,'125');
  await act(async () => host.querySelector('.proposal input[type=checkbox]').click());
  await click('确认饮用量');
  assert.equal(writes.length,1);
  const [[next, close, previous, shortcut]] = writes;
  assert.equal(close, true);
  assert.equal(previous.pending, true);
  assert.equal(next.pending, false);
  assert.equal(next.remindAt, null);
  assert.match(next.conversation.at(-1).answer,/125 mL/);
  assert.equal(shortcut.consumed,250);
});

test('an unfinished chat row explains what is missing and avoids a misleading full meal total', async t=>{
  await conversation(t,()=>assert.fail('no model'),{initial:meal});
  await click('手动修改');
  await click('调整 牛奶');
  await type(host.querySelector('.portion-input input'),'');
  await click('调整 米饭');
  assert.ok(button('确认修改').disabled);
  assert.match(button('调整 牛奶').textContent,/填写本次用量/);
  assert.doesNotMatch(host.querySelector('.proposal').textContent,/整餐合计180 千卡/);
  await click('调整 牛奶');
  await type(host.querySelector('.portion-input input'),'250');
  assert.equal(host.querySelectorAll('.proposal .diff-row').length,0);
  await click('修改名称和营养');
  await type(host.querySelector('.item-input input'),'低脂牛奶');
  assert.equal(host.querySelectorAll('.proposal .diff-row').length,0);
  assert.match(host.querySelector('.meal-lines').textContent,/低脂牛奶/);
});

test('two corrections to the same saved meal are reviewed and written together',async t => {
  const writes=[];
  await conversation(t,()=>({operations:edits}),{ rows:[meal],allRecords:[meal],
    onReplaceRow:async(before,next)=>{writes.push([before,next]);return next;},
    onEdit:()=>assert.fail('do not partially save') });
  await say('帮忙把午餐两项的份量都更正一下');
  assert.equal(host.querySelectorAll('.proposal .diff-row').length,2);
  assert.equal(writes.length,0);
  await click('确认修改');
  assert.equal(writes.length,1);
  const [[old,next]]=writes;
  assert.equal(old.revision,'old');
  assert.equal(next.id,'lunch');
  assert.notEqual(next.revision,old.revision);
  assert.deepEqual(next.items.map(i=>[i.id,i.consumed]),[['r',100],['m',150]]);
  assert.ok(!button('确认修改'));
});

test('named edits to two components in an open proposal can be made offline', async t=>{
  const logs=[];
  await conversation(t,()=>assert.fail('no remote call'),{config:{},offline:true,onLog:async items=>logs.push(items)});
  await say('100克米饭和250毫升牛奶');
  await say('米饭改成80克，牛奶改成150毫升');
  assert.match(host.querySelector('.proposal').textContent,/80 g.*150 mL/);
  await click('保存到日志');
  assert.deepEqual(logs[0].map(item=>item.consumed),[80,150]);
});

test('multiple AI edits to a preview update that review only, without extra queued entries', async t=>{
  const logs=[];
  let requests=0;
  await conversation(t,()=>requests++ ? {operations:edits} : first,{onLog:async items=>logs.push(items)});
  await say('帮我记一碗米饭和牛奶');
  await say('两个份量都要调整');
  assert.match(host.querySelector('.proposal').textContent,/100 g.*150 mL/);
  assert.ok(!host.querySelector('.step-badge'));
  await click('保存到日志');
  assert.deepEqual(logs[0].map(item=>item.consumed),[100,150]);
  assert.equal(logs.length,1);
  assert.ok(!host.querySelector('.proposal'));
});

test('a new label and a new portion for one drink both apply after one confirmation', async t=>{
  const writes=[];
  const initial={...meal,items:[milk],name:'牛奶'};
  await conversation(t,()=>({operations:[
    {labelUpdate:{id:'item-1',basis:'mL',values:{kcal:50}}}, {change:{id:'item-1',kind:'amount',value:150,unit:'mL'}},
  ]}),{initial,rows:[initial],save:async next=>writes.push(next)});
  await say('标签和实际饮用量都要改');
  await click('确认修改');
  assert.equal(writes.length,1);
  assert.equal(writes[0].items[0].id,'m');
  assert.equal(intake(writes[0].items[0]).kcal,75);
  assert.ok(!host.querySelector('.proposal'));
});

test('a model deletion pointing at one preview line cannot erase the other dishes or a simultaneous portion edit',async t=>{
  const logs=[];
  await conversation(t,()=>({operations:[
    {change:{id:'item-1',kind:'fraction',value:.5}},
    {deleteEntry:{id:'item-3'}},
  ]}),{onLog:async items=>logs.push(items)});
  await say('200克米饭、两个鸡蛋、250毫升牛奶');
  await say('米饭我就扒了半碗，牛奶给别人喝了，蛋还是俩。');
  assert.ok(host.querySelector('.proposal'));
  assert.equal(host.querySelectorAll('.proposal .meal-row').length,2);
  assert.equal(logs.length,0);
  await say('按现在这个算多少热量？');
  assert.match([...host.querySelectorAll('.reply-body')].at(-1)?.textContent??'',/272 千卡/);
  await say('保存');
  assert.deepEqual(logs.map(items=>items.map(i=>[i.name,i.consumed])),[[['白米饭',100],['水煮蛋',100]]]);
});

test('typed confirmation never deletes an entry or resubmits the phrase to AI', async t=>{
  let requests=0,deleted=0;
  await conversation(t,()=>{requests++;return {deleteEntry:{id:'item-1'}};},{
    initial:meal,rows:[meal],onDeleteEntry:async()=>deleted++,
  });
  await say('删掉整笔午餐');
  await say('确认');
  assert.equal(deleted,0);
  assert.equal(requests,1);
  assert.match(host.querySelector('[role=alert]').textContent,/删除/);
  await click('保留记录');
  assert.ok(!host.querySelector('.proposal'));
});

test('a spoken correction narrows a pending removal, keeping its original row and requiring a button',async t=>{
  let requests=0;
  const writes=[];
  await conversation(t,()=>{requests++;return {deleteEntry:{id:'item-1'}};},{
    rows:[meal],allRecords:[meal],onDeleteEntry:()=>assert.fail('must not delete a mixed meal'),
    onReplaceRow:async(old,next)=>{writes.push([old.id,next.items.map(i=>i.id)]);return next;},
  });
  await say('删除这笔午餐');
  assert.ok(button('确认删除整笔记录'));
  await say('只删米饭，别把这笔全删了。');
  assert.ok(!button('确认删除整笔记录'));
  assert.ok(button('确认移除米饭'));
  assert.equal(host.querySelectorAll('.removal-lines .row').length,1);
  await say('只删米饭，别把这笔全删了。');
  assert.ok(!host.querySelector('[role=alert]'));
  assert.equal(host.querySelector('textarea').value,'');
  await say('确认');
  assert.equal(requests,1);
  assert.deepEqual(writes,[]);
  await click('确认移除米饭');
  assert.deepEqual(writes,[['lunch',['m']]]);
});

test('an ambiguous request to keep the rest withdraws the whole-entry deletion',async t=>{
  const row={...meal,items:[rice,milk,{...milk,id:'m2'}]};
  await conversation(t,()=>({deleteEntry:{id:'item-1'}}),{
    rows:[row],onDeleteEntry:()=>assert.fail('must not delete')});
  await say('删除这笔午餐');
  await say('只删牛奶，其他都留着');
  assert.ok(!host.querySelector('.proposal'));
  assert.match(host.textContent,/已取消.*删除/);
});

test('reviewing deletion shows every item and allows keeping it using plain language',async t=>{
  await conversation(t,()=>({deleteEntry:{id:'item-1'}}),{ rows:[meal],onDeleteEntry:()=>assert.fail('must not delete') });
  await say('删除这笔午餐');
  assert.equal(host.querySelectorAll('.removal-lines .row').length,2);
  assert.match(host.querySelector('.removal-lines').textContent,/米饭.*150 g.*牛奶.*250 mL/);
  await say('不删了');
  assert.ok(!host.querySelector('.proposal'));
});

test('a skipped drink in the open meal is a review, never a portion of zero or a silent delete',async t=>{
  const writes=[];
  await conversation(t,()=>assert.fail('exact correction needs no model'),{
    initial:meal,offline:true,config:{},save:async row=>{writes.push(row);return row}});
  await say('其实我没喝牛奶');
  assert.ok(button('确认移除牛奶'));
  assert.ok(!button('确认删除整笔记录'));
  await say('确认');
  assert.equal(writes.length,0);
  await say('保留记录');
  assert.ok(!button('确认移除牛奶'));
  assert.ok(!writes.some(row=>row.items.length<2));
  await say('把牛奶删掉');
  await click('确认移除牛奶');
  assert.deepEqual(writes.at(-1).items.map(i=>i.id),['r']);
  assert.equal(writes.at(-1).id,meal.id);
});

test('an explicit retraction of the last recorded cup needs the whole-entry removal button',async t=>{
  const deleted=[];
  const cup={...meal,id:'cup',items:[milk],name:'牛奶'};
  await conversation(t,()=>assert.fail('no model'),{offline:true,config:{},rows:[cup],allRecords:[cup],
    onLog:async()=>cup,onDeleteEntry:async row=>deleted.push(row.id)});
  await say('一杯牛奶');
  await say('保存');
  await say('刚才那杯我没喝');
  assert.ok(button('确认删除整笔记录'));
  await say('保存');
  assert.deepEqual(deleted,[]);
  await click('确认删除整笔记录');
  assert.deepEqual(deleted,['cup']);
});

test('the only item cannot silently turn a remove-line button into whole-entry deletion',async t=>{
  const one={...meal,items:[rice]}, deleted=[];
  await conversation(t,()=>({removeItem:{id:'item-1'}}),{rows:[one],onDeleteEntry:async r=>deleted.push(r)});
  await say('将它移除');
  assert.ok(!button('确认移除米饭'));
  assert.ok(button('确认删除整笔记录'));
  await say('确认');
  assert.equal(deleted.length,0);
  await click('确认删除整笔记录');
  assert.deepEqual(deleted.map(r=>r.id),['lunch']);
  assert.match(host.textContent,/已删除/);
});

test('deleting a saved entry in the day thread leaves the following independent review in place',async t=>{
  const events=[];
  await conversation(t,()=>({operations:[{deleteEntry:{id:'item-1'}},{action:{type:'water',ml:300}}]}),{
    rows:[meal],onDeleteEntry:async r=>events.push(r.id),onLog:async ([item])=>events.push(item.consumed),
  });
  await say('删掉上条再记一杯');
  await click('确认删除整笔记录');
  assert.deepEqual(events,['lunch']);
  assert.match(host.querySelector('.step-badge').textContent,/2 .*2/);
  await click('保存到日志');
  assert.deepEqual(events,['lunch',300]);
  assert.equal(host.querySelector('.proposal'),null);
});

test('changing a portion then removing another item uses the updated entry, never the first snapshot',async t=>{
  let latest=meal;
  await conversation(t,()=>({operations:[edits[0],{removeItem:{id:'item-2'}}]}),{
    rows:[meal],onEdit:async(r,item)=>{
      latest={...r,revision:'first-edit',items:[item,milk]};return latest;
    },
    onReplaceRow:async(before,next)=>{
      assert.equal(before.revision,latest.revision);
      latest=next;
      return next;
    },
  });
  await say('改第一项，再移除第二项');
  await click('确认修改');
  await click('确认移除牛奶');
  assert.deepEqual(latest.items.map(i=>[i.id,i.consumed]),[['r',100]]);
});

test('the same entry cannot be changed and deleted in one request',async t=>{
  await conversation(t,()=>({operations:[edits[0],{deleteEntry:{id:'item-2'}}]}),{rows:[meal]});
  await say('更改并删除午餐');
  assert.equal(host.querySelector('.proposal'),null);
  assert.match(host.querySelector('[role=alert]').textContent,/修改和删除/);
});

test('an explicit ordinal selects the right duplicate without a new AI request or a save',async t=>{
  const logs=[];
  let calls=0;
  await conversation(t,()=>{
    calls++;return {...first,estimate:{items:[milk,{...milk,id:'b',served:300,consumed:300}]}};
  },{onLog:async items=>logs.push(items)});
  await say('帮我记两杯不同容量的牛奶');
  await say('牛奶改成100毫升');
  await say('第三个');
  assert.ok(host.querySelector('.portion-choices'));
  await say('一杯');
  assert.ok(host.querySelector('.portion-choices'));
  await say('第二杯');
  assert.equal(calls,1);
  assert.equal(logs.length,0);
  await click('保存到日志');
  assert.deepEqual(logs[0].map(i=>i.consumed),[250,100]);
});

test('a disambiguation step cannot save a hidden underlying proposal', async t=>{
  const logs=[];
  await conversation(t,()=>({...first,estimate:{items:[milk,{...milk,id:'b',served:300,consumed:300}]}}),{onLog:async items=>logs.push(items)});
  await say('帮我记两杯不同容量的牛奶');
  await say('牛奶改成100毫升');
  assert.equal(host.querySelectorAll('.portion-choices button').length,3);
  await say('确认保存');
  assert.equal(logs.length,0);
  assert.ok(host.querySelector('.portion-choices'));
  await act(async()=>host.querySelector('.portion-choices button').click());
  await until(()=>button('保存到日志'));
  await click('保存到日志');
  assert.equal(logs[0].filter(i=>i.consumed===100).length,1);
});

test('a short review has no visible edit button per item and only one open portion control',async t=>{
  await conversation(t,()=>first);
  await say('帮我记一碗米饭和牛奶');
  const preview=host.querySelector('.proposal');
  assert.doesNotMatch(visibleText(preview.querySelector('.meal-lines')),/调整/);
  await click('调整 牛奶');
  await click('半杯');
  await click('调整 米饭');
  assert.equal(preview.querySelectorAll('.portion-input').length,1);
  await click('半份');
  assert.match(preview.textContent,/170 千卡/);
});

test('only opening a row makes room for its controls above the composer',async t=>{
  await conversation(t,()=>first);
  await say('帮我记一碗米饭和牛奶');
  const hits=[];
  const proto=window.HTMLElement.prototype;
  const original=proto.scrollIntoView;
  proto.scrollIntoView=function(options){ hits.push([this.querySelector('.meal-row-name')?.textContent,options?.block]); };
  t.after(()=>{proto.scrollIntoView=original;});
  await click('调整 牛奶');
  await type(host.querySelector('.amount-line input'),'125');
  await click('全杯');
  await click('收起 牛奶');
  await click('调整 米饭');
  await click('半份');
  assert.deepEqual(hits,[['牛奶','nearest'],['米饭','nearest']]);
});

test('a saved change names the new total for the full meal, not just the edited line',async t=>{
  await conversation(t,()=>assert.fail('no AI needed'),{rows:[meal],allRecords:[meal],
    onEdit:async (before, item)=>({...before,items:[rice,item]})});
  await say('牛奶改成半杯');
  assert.match(host.querySelector('.proposal-total')?.textContent??'',/整餐.*260 千卡/);
  await click('确认修改');
  assert.match(host.querySelector('.saved-reply').textContent,/整餐.*260 千卡/);
});
