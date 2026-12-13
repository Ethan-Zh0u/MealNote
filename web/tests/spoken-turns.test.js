import assert from 'node:assert/strict';
import test from 'node:test';
import { planLocalTurn } from '../src/planTurn.js';
import { quickLog } from '../shared/quick-log.js';
import { confirmsOriginal, narrowRemoval, reviewCommand, revisePreview } from '../shared/conversation.js';
import { summarize } from '../shared/nutrition.js';
import { applyPortion, journalContext, resolveOperations } from '../shared/journal-context.js';

const day='2026-12-13', yesterday='2026-12-12';
const base={day,todayDay:day,view:'day',lang:'zh',settings:{}};
function entry(id,period,q,date=day) {
  return {id,period,day:date,items:quickLog(q,base).items};
}
const am=entry('am','morning','一杯拿铁和两个鸡蛋');
const pm=entry('pm','afternoon','一杯400毫升拿铁和一根香蕉');
const late=entry('late','evening','半杯拿铁',yesterday);
const records=[am,pm,late];

test('casual confirmations stay on the visible review and never turn into a second model log',()=>{
  for (const q of ['可以，就这么记','好的，按这版保存吧','行，就这样记吧','嗯嗯，记上吧','那就这么存吧','就按这个记吧','OK, save it.','Yep, log it','Looks good, save it']) {
    assert.equal(reviewCommand(q),'confirm',q);
  }
  for (const q of ['先别保存','我可以就这么记吗？','记上昨天那份','帮我记一杯拿铁','如果这么记会怎样','就这么记的话，热量多少？','OK','就这样吧','保存标签','好的，改成半杯再保存','save it for tomorrow']) {
    assert.equal(reviewCommand(q),null,q);
  }
  for (const q of ['先不记这顿了','先取消这次记录。','算了，不记了','Never mind.']) assert.equal(reviewCommand(q),'cancel',q);
});
function turn(q,options={},allRecords=records) {
  return planLocalTurn(q,{...base,rows:allRecords.filter(r=>r.day===day),allRecords,...options});
}

test('saying to keep the original requires the same hypothetical addition and a different meal item',()=>{
  const preview={type:'log',items:am.items};
  const last={question:'那要是加一杯牛奶会多多少，先别加。'};
  const phrase='还是按没加牛奶的存。';
  assert.equal(confirmsOriginal(phrase,preview,last),true);
  for (const other of [null,{type:'update',items:am.items},{type:'log',items:[]},
    {type:'log',items:entry('s','morning','一杯牛奶').items}]) {
    assert.equal(confirmsOriginal(phrase,other,last),false);
  }
  for (const previous of [null,{...last,isActionLog:true},{question:'要是加了一勺糖呢？'},{question:'牛奶我已经加了。'}])
    assert.equal(confirmsOriginal(phrase,preview,previous),false);
  assert.equal(confirmsOriginal('按没加糖的存',preview,{question:'要是给拿铁加糖呢'}),false);
  assert.equal(confirmsOriginal(phrase+'再加一盒酸奶',preview,last),false);
});

test('a narrower removal never switches from one pending item to another',()=>{
  const all={type:'delete_entry',items:am.items,target:{origin:'saved',row:am}};
  for (const q of ['只删除鸡蛋，其他的留着','Just remove the eggs, keep the rest.','只去掉鸡蛋']) {
    const next=narrowRemoval(q,all).preview;
    assert.equal(next.type,'remove_item');
    assert.equal(next.items.length,1);
    assert.equal(next.items[0].kind,'food');
    assert.equal(next.target.row,am);
    assert.equal(narrowRemoval('只删拿铁',next).cancel,true);
  }
  assert.equal(narrowRemoval('只删拿铁',{...all,items:[am.items[0]]}).cancel,true);
  assert.equal(narrowRemoval('只删拿铁',{type:'log',items:am.items}),null);
  assert.equal(narrowRemoval('确认',all),null);
});

test('combined intake explains saved and proposed amounts without counting the same drink twice',()=>{
  const preview={type:'update',target:{origin:'saved',row:pm},items:[{...pm.items[0],consumed:200}]};
  const {answer}=turn('跟早上那杯加起来，今天我到底喝了多少拿铁？',{preview});
  assert.match(answer?.answer??'',/已(?:保存|记录).*750 mL.*确认后.*550 mL/s);
  assert.equal(answer.dayRead.target,day);
  assert.equal(answer.dayRead.period,undefined);
  assert.equal(pm.items[0].consumed,400);
  const prior=turn('昨天我喝了多少拿铁？',{preview});
  assert.match(prior.answer.answer,/175 mL/);
  assert.doesNotMatch(prior.answer.answer,/确认后/);
  const total=turn('今天从早到现在这两杯一共多少咖啡因了？');
  assert.match(total.answer?.answer??'',/300 mg/);
});

test('after a change, a dated cup reference still reads the actual saved drink',()=>{
  const last={isActionLog:true,entryId:pm.id};
  const morning=turn('那早上的还是原来那杯吧？',{last});
  assert.match(morning.answer?.answer??'',/拿铁.*350 mL/);
  assert.equal(morning.answer.mealRead.entryId,am.id);
  const earlier=turn('昨天那杯呢？',{last:morning.answer});
  assert.match(earlier.answer?.answer??'',/2026-12-12.*拿铁.*175 mL/);
  assert.equal(earlier.answer.mealRead.itemId,late.items[0].id);
  const ambiguous=turn('今天那杯呢？',{last:earlier.answer});
  assert.match(ambiguous.answer?.answer??'',/350 mL.*400 mL|400 mL.*350 mL/);
  assert.equal(ambiguous.answer.mealRead,undefined);
});

test('a question about the scope of an edit identifies the affected day without opening a second edit',()=>{
  const older=entry('old','morning','一杯牛奶和一根香蕉',yesterday);
  const today=entry('today','morning','一杯牛奶和两个鸡蛋');
  const preview={type:'update',target:{origin:'saved',row:older},items:[{...older.items[0],name:'无糖豆浆'}]};
  const q='等会儿，这么改的话，今天那杯不会跟着变吧？';
  const result=turn(q,{preview},[older,today]);
  assert.match(result.answer?.answer??'',/2026-12-12.*无糖豆浆.*2026-12-13.*不变/);
  assert.equal(result.correction,undefined);
  assert.equal(today.items[0].name,'全脂牛奶');
  assert.equal(turn('把今天那杯也改成豆浆',{preview},[older,today]).answer?.answer,undefined);
});

test('a read-only hypothetical uses a full serving of the referenced drink and can be revised to half',()=>{
  const today=entry('am','morning','100克米饭和两个鸡蛋');
  const data=[today,late];
  const original=JSON.stringify(data);
  const q='要是我再喝一杯跟昨晚一样的拿铁，今天总热量会变多少？先别记，我就问问。';
  const first=turn(q,{},data);
  const total=summarize([today]).kcal.value;
  assert.equal(total,272);
  assert.match(first.answer?.answer??'',/272.*140.*412.*未计入/s);
  const half=turn('那如果只喝半杯呢？',{last:first.answer},data);
  assert.match(half.answer?.answer??'',/272.*70.*342.*未计入/s);
  assert.equal(half.proposal,undefined);
  assert.equal(first.proposal,undefined);
  const end=turn('算了没喝，今天实际上吃了啥？',{last:half.answer},data);
  assert.match(end.answer?.answer??'',/白米饭.*水煮蛋/);
  assert.doesNotMatch(end.answer.answer,/拿铁/);
  assert.equal(JSON.stringify(data),original);
  const removed=turn('那如果只喝半杯呢？',{last:first.answer},[today]);
  assert.doesNotMatch(removed.answer?.answer??'',/342/);
});

test('copying the one meal just read keeps its sources, then can change or cancel without re-estimation',()=>{
  const old=entry('lunch','midday','150克米饭和一杯拿铁',yesterday);
  const data=[am,old];
  const last=turn('昨儿中午吃的啥来着？',{},data).answer;
  const q='给我记一份和那个一样的，今天中午吃的。';
  const {proposal}=turn(q,{last},data);
  assert.equal(proposal?.day,day);
  assert.equal(proposal.period,'midday');
  assert.equal(proposal.items.length,2);
  assert.notEqual(proposal.items[0].id,old.items[0].id);
  assert.deepEqual(summarize([proposal]),summarize([old]));
  assert.equal(proposal.items[1].presetId,old.items[1].presetId);
  assert.equal(turn(q,{last},[am,old,{...old,id:'lunch2'}]).proposal,undefined);
  const check=turn('先别保存，算下这样多少大卡。',{preview:proposal},data);
  assert.match(check.answer?.answer??'',/333\.5 千卡/);
  assert.equal(reviewCommand('就这样吧，先不记了。'),'cancel');
  assert.equal(reviewCommand('先别保存，算下这样多少大卡。'),null);
});

test('inventory names the contents of the pending meal and does not touch saved records',()=>{
  const preview={type:'log',items:late.items};
  const reply=turn('帮我看看现在都有哪些东西待保存？',{preview});
  assert.match(reply.answer?.answer??'',/拿铁.*175 mL/);
  assert.doesNotMatch(reply.answer.answer,/鸡蛋|香蕉/);
  assert.equal(reply.proposal,undefined);
});

test('breakdown questions use the displayed portions, including powder and milk, with incomplete totals marked',()=>{
  const fruit={id:'b',kind:'food',name:'香蕉（0.5 根）',served:60,consumed:60,nutrition:{kcal:54,protein:.6}};
  const powder={id:'p',kind:'supplement',sportsKind:'powder',name:'乳清蛋白粉',unit:'scoop',served:1,consumed:1.5,gramsPerUnit:30,nutrition:{protein:24}};
  const milk={id:'m',kind:'drink',name:'纯牛奶',served:250,consumed:250,nutrition:{kcal:150,protein:8}};
  const preview={type:'log',items:[fruit,milk,powder]};
  const ask=q=>turn(q,{preview}).answer?.answer??'';
  const protein=ask('我想知道加起来有多少蛋白质，牛奶算上没有？');
  assert.match(protein,/纯牛奶.*8 g/);
  assert.match(protein,/乳清蛋白粉.*36 g/);
  assert.match(protein,/44\.6 g/);
  const energy=ask('现在这顿大概多少卡，分别咋算的？');
  assert.match(energy,/已知.*204 千卡/);
  assert.match(energy,/乳清蛋白粉.*未知/);
  assert.match(ask('那我实际吃进去多少？'),/预览.*204 千卡/s);
  assert.equal(ask('加起来有多少蛋白质，牛奶要是再加一瓶呢？'),'');
  assert.equal(ask('今天所有东西加起来有多少蛋白质？').includes('44.6 g'),false);
});

test('a half piece means half of one banana, not half of two bananas or a change to the whey',()=>{
  const fruit={id:'b',kind:'food',name:'香蕉（2 根）',served:240,consumed:240,nutrition:{kcal:214}};
  const powder={id:'p',kind:'supplement',sportsKind:'powder',name:'乳清蛋白粉',unit:'勺',served:1,consumed:1.5,gramsPerUnit:30,nutrition:{protein:24}};
  const preview={type:'log',items:[fruit,powder]};
  const q='我讲反了，香蕉只吃了半根，粉还是一勺半。';
  const plan=turn(q,{preview});
  const change=plan.correction ?? plan.changes?.[0];
  assert.equal(change?.items[0].consumed,60);
  const revised=revisePreview(preview,change,q);
  assert.equal(revised.items[1].consumed,1.5);
  assert.equal(summarize([revised]).kcal.value,53.5);
  assert.equal(summarize([revised]).protein.value,36);
  assert.equal(turn('香蕉改成一根',{preview:revised}).correction.items[0].consumed,120);
  assert.equal(turn('我讲反了，香蕉只吃了半根，粉还是两勺',{preview}).correction,undefined);
});

test('relative size and one-and-a-half keep the two edits together on the right meal',()=>{
  const q='不是那杯大的哈，小的那杯喝了三分之二，另外那个别动。';
  const first=turn(q,{last:{dayRead:{target:day}}}).correction;
  assert.equal(first?.target.row.id,'am');
  assert.equal(first.items[0].consumed,233.3);
  const second=turn('早上那两个鸡蛋其实就吃了一个半。',{preview:first}).correction;
  assert.equal(second?.target.origin,'proposal');
  const merged=revisePreview(first,second,'更正');
  assert.deepEqual(merged.items.map(i=>i.consumed),[233.3,75]);
  assert.equal(merged.target.row.id,'am');
  assert.equal(am.items[1].consumed,100);
  assert.equal(pm.items[0].consumed,400);
  const tie=turn(q,{},[am,entry('another','afternoon','一杯拿铁')]);
  assert.equal(tie.correction,undefined);
  assert.equal(tie.choices?.length,2);
  for(const refusal of ['小的那杯别动。','小的那杯别改成一半','如果小的那杯喝了三分之二呢？','我不想改小的那杯']) {
    assert.equal(turn(refusal).correction,undefined);
  }
});

test('package capacity scales partial drinking, then removing only the drink keeps the meal',()=>{
  const soda={id:'soda',kind:'drink',name:'无糖可乐',served:330,consumed:165,nutrition:{kcal:0}};
  const food={id:'food',kind:'food',name:'面条',served:200,consumed:100,nutrition:{kcal:240}};
  const preview={type:'log',items:[food,soda]};
  const q='瓶身写着五百毫升。';
  const step=turn(q,{preview}).correction;
  assert.equal(step?.target.origin,'proposal');
  assert.equal(step.items[0].served,500);
  assert.equal(step.items[0].consumed,250);
  const next=revisePreview(preview,step,q);
  const remove=turn('可乐我记错了，是零度雪碧。先把饮料去掉，面保留。',{preview:next});
  assert.deepEqual(remove.proposal?.items,[food]);
  assert.equal(turn('别把饮料去掉，面保留。',{preview:next}).proposal,undefined);
  const two={...preview,items:[...preview.items,pm.items[0]]};
  assert.equal(turn(q,{preview:two}).correction,undefined);
  assert.equal(turn('去掉饮料',{preview:two}).proposal,undefined);
  assert.equal(turn(q,{last:{isActionLog:true,entryId:pm.id}}).correction,undefined);
});

test('a dated retraction targets only the uneaten line, leaving a full drink unchanged',()=>{
  const milk=entry('snack','afternoon','一杯牛奶和一根香蕉');
  const meal=[am,milk];
  const q='下午那根香蕉没吃，牛奶倒是喝光了。';
  const plan=turn(q,{},meal);
  const review=plan.proposal ?? plan.changes?.[0];
  assert.equal(review?.type,'remove_item');
  assert.equal(review.target.row.id,'snack');
  assert.deepEqual(review.items.map(i=>i.name),['香蕉']);
  assert.equal(plan.changes?.length??1,1);
  assert.equal(turn('下午那根香蕉没吃',{},meal).proposal?.type,'remove_item');
  assert.equal(turn('下午那根香蕉没吃吗？',{},meal).proposal,undefined);
  assert.equal(turn('如果我下午那根香蕉没吃呢？',{},meal).proposal,undefined);
  assert.equal(turn('别删下午的香蕉',{},meal).proposal,undefined);
  assert.equal(turn('下午那根香蕉没吃',{},[...meal,{...milk,id:'snack2'}]).proposal,undefined);
  assert.equal(turn('下午那根香蕉没吃，牛奶倒是喝光了',{},[am,milk,{...milk,id:'snack2'}]).changes,undefined);
  assert.equal(turn('今天还有香蕉没吃完',{},meal).proposal,undefined);
  assert.equal(turn('我没吃香蕉',{},meal).proposal,undefined);
});

test('the model can distinguish a saved afternoon cup from its edit even when the question mentions the morning',()=>{
  const second=entry('pm','afternoon','一杯拿铁');
  const preview={type:'update',target:{origin:'saved',row:second},items:[{...second.items[0],consumed:175}]};
  const question='算上早上，合计有多少毫升？';
  const all=[am,second];
  const {facts}=journalContext({...base,records:all,preview,pendingItems:preview.items,question});
  const impact=facts.find(f=>f.id==='review-impact')?.text;
  assert.match(impact??'',/afternoon.*350 mL.*175 mL/);
  assert.match(impact,/700 mL.*525 mL/);
  assert.ok(!impact.includes(second.items[0].id));
  const reply=turn(question,{preview},all).answer;
  assert.match(reply?.answer??'',/700 mL.*525 mL/s);
  assert.equal(second.items[0].consumed,350);
  const outside=journalContext({...base,records:all,preview,pendingItems:preview.items,question:'昨天还喝了多少毫升？'});
  assert.ok(!outside.facts.some(f=>f.id==='review-impact'));
});

test('a printed container size and a numeric leftover are not both the consumed amount',()=>{
  const drink={id:'d',kind:'drink',name:'燕麦拿铁',served:450,consumed:315,nutritionBasis:450,nutrition:{kcal:180}};
  const preview={type:'log',items:[drink,am.items[1]]};
  for (const [q,capacity,consumed] of [
    ['杯子上写的 480ml，杯底大概还剩120。',480,360],
    ['整杯是四百八十毫升，喝了四分之三',480,360],
    ['The glass was 400 ml, I left a quarter of it.',400,300],
    ['杯子是300ml的，剩了25%',300,225],
  ]) {
    const changed=turn(q,{preview}).correction?.items[0];
    assert.equal(changed?.served,capacity,q);
    assert.equal(changed.consumed,consumed);
    assert.equal(changed.nutritionBasis,450);
  }
});

test('an English slice count and a partial can from the same model reply both reach the review',async()=>{
  const slice={id:'slice',name:'Pepperoni pizza slice',kind:'food',served:120,consumed:120,nutrition:{kcal:310}};
  const can={id:'can',name:'Coca-Cola Original 330 mL can',kind:'drink',served:330,consumed:330,nutrition:{kcal:140}};
  const preview={type:'log',day:yesterday,period:'midday',items:[slice,can]};
  const q='Scratch that, two slices. I only drank a third of the Coke. It was a 330 ml can.';
  const {byId}=journalContext({...base,question:q,preview,pendingItems:preview.items,records:[]});
  const ops=await resolveOperations({operations:[
    {change:{id:'item-1',kind:'count',value:2}},
    {change:{id:'item-2',kind:'amount',unit:'mL',value:110,served:330}},
  ]},byId,null,{},'en');
  assert.equal(ops.length,2);
  const next=ops.reduce((p,op)=>revisePreview(p,op,q),preview);
  assert.deepEqual(next.items.map(i=>[i.served,i.consumed]),[[240,240],[330,110]]);
  assert.match(next.items[0].name,/2 slices/);
  assert.equal(Math.round(summarize([next]).kcal.value),667);
  const whatIf='If I skipped the Coke how many calories would that take off? Just curious, leave it in.';
  const reply=turn(whatIf,{preview:next,lang:'en'});
  assert.match(reply.answer?.answer??'',/46\.7 kcal.*(?:preview|not saved)/i);
  assert.equal(reply.proposal,undefined);
  assert.equal(next.items.length,2);
  const cn=turn('要是去掉可乐，能少多少热量？',{preview:next});
  assert.match(cn.answer?.answer??'',/46\.7 千卡.*预览/);
  assert.equal(cn.discard,undefined);
  for(const name of ['Pepperoni pizza (2 slices)','two slices of pepperoni pizza','2 pepperoni pizza slices']) {
    const one=applyPortion({...next.items[0],name},{kind:'count',value:1});
    assert.equal(one?.consumed,120,name);
    assert.equal(one.nutrition.kcal,310);
  }
  for(const name of ['Pepperoni pizza','Pizza slices','Half a pizza slice','Slice of pie with 2 sides']) {
    assert.equal(applyPortion({...slice,name},{kind:'count',value:2}),null,name);
  }
});

test('a few sips cannot silently become a guessed volume or undo the rest of a split meal',()=>{
  const wrap={id:'w',name:'鸡肉卷',kind:'food',served:180,consumed:180,nutrition:{kcal:420}};
  const tea={id:'o',name:'无糖乌龙茶（500 mL）',kind:'drink',served:500,consumed:500,nutrition:{kcal:0,caffeine:20}};
  const preview={type:'log',items:[wrap,tea],day};
  const turn1=turn('等一下，茶就抿了两口，卷跟同事一人一半。',{preview});
  assert.equal(turn1.missingAmount,tea.id);
  assert.match(turn1.answer.answer,/乌龙茶.*毫升/);
  assert.deepEqual(turn1.revisedPreview.items.map(i=>i.consumed),[90,null]);
  const turn2=turn('乌龙茶其实喝了80毫升。',{preview:turn1.revisedPreview});
  assert.equal(turn2.correction?.before.id,tea.id);
  const filled=revisePreview(turn1.revisedPreview,turn2.correction,'80毫升');
  assert.deepEqual(filled.items.map(i=>[i.served,i.consumed]),[[180,90],[500,80]]);
  for (const q of ['茶就喝了几口','只抿了一小口','这瓶茶只喝了一口']) {
    assert.equal(turn(q,{preview}).missingAmount,tea.id,q);
  }
  assert.equal(turn('I only had a few sips.',{preview}).missingAmount,tea.id);
  const english={type:'log',items:[{...tea,name:'Green tea'},{...wrap,name:'Chicken wrap'}]};
  assert.equal(turn('I took two sips of the green tea.',{preview:english}).missingAmount,tea.id);
  assert.equal(turn('I only had a bite of my chicken wrap.',{preview:english}).missingAmount,wrap.id);
  assert.equal(turn('鸡肉卷只咬了两口',{preview}).missingAmount,wrap.id);
  const two={...preview,items:[wrap,tea,{...tea,id:'t',name:'绿茶'}]};
  assert.equal(turn('茶就抿了两口',{preview:two}).choices?.length,2);
  for(const q of ['就问问，茶要是抿了两口呢？','茶就喝了两口，差不多80毫升','卷和鸡蛋一人一半','茶一口都没喝']) {
    const plan=turn(q,{preview});
    assert.equal(plan.missingAmount,undefined,q);
    assert.equal(plan.correction,undefined,q);
  }
});

test('uncertain leftovers stay unresolved while known fractions and a corrected date survive',()=>{
  const rice={id:'r',name:'米饭',kind:'food',served:200,consumed:100,nutrition:{kcal:260}};
  const chicken={id:'c',name:'宫保鸡丁',kind:'food',served:250,consumed:250,nutrition:{kcal:450}};
  const preview={type:'log',day:yesterday,period:'evening',items:[chicken,rice]};
  const first=turn('饭是只剩一小口，鸡丁才是剩了一半。',{preview});
  assert.equal(first.missingAmount,rice.id);
  assert.match(first.answer.answer,/米饭.*多少/);
  assert.equal(first.revisedPreview.items[0].consumed,125);
  assert.equal(first.revisedPreview.items[1].consumed,null);
  const rest=turn('差不多剩了二十克。',{preview:first.revisedPreview});
  assert.equal(rest.correction.before.id,rice.id);
  assert.equal(rest.correction.items[0].consumed,180);
  const filled=revisePreview(first.revisedPreview,rest.correction,'剩了二十克');
  const moved=turn('等一下，我说的昨晚其实是前天晚上，帮我挪过去。',{preview:filled});
  assert.equal(moved.proposal?.day,'2026-12-11');
  assert.equal(moved.proposal.period,'evening');
  assert.deepEqual(moved.proposal.items.map(i=>i.consumed),[125,180]);
  for(const q of ['剩了三分之一','我剩了四分之一','还剩25%']) {
    const op=turn('米饭'+q,{preview}).correction;
    assert.equal(op?.items[0].consumed,q.includes('三')?133.3:150,q);
  }
  assert.equal(turn('米饭剩了一点吗？',{preview}).missingAmount,undefined);
  assert.equal(turn('我吃了一小口饭，剩下全给别人了',{preview}).missingAmount,undefined);
});
