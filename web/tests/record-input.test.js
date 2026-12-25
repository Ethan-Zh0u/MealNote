import test from 'node:test';
import assert from 'node:assert/strict';
import { act, host, button, click, type, mount, RecordEditor, Journal, until, visibleText } from './fixtures/ui.js';
import { intake, summarize } from '../shared/nutrition.js';
import { draftsFor, entryTime, localDay, recordsFor, saveRecord } from '../src/local.js';

const input = start => [...host.querySelectorAll('label')].filter(l=>!l.closest('[hidden]'))
  .find(l => l.textContent.trim().startsWith(start))?.querySelector('input');

test('two entries in the same minute keep chronological order when reopening or editing',()=>{
  const earlier = new Date('2026-12-11T16:30:10.115').getTime();
  const later = earlier + 120;
  assert.equal(entryTime('2026-12-11','16:30',earlier),earlier);
  assert.equal(entryTime('2026-12-11','16:30',later),later);
  assert.equal(entryTime('2026-12-10',null,later),new Date('2026-12-10T16:30:10.235').getTime());
  assert.equal(entryTime('2026-12-11','11:30',later),new Date('2026-12-11T11:30:00').getTime());
});
const row = (extra = {}) => ({id:'d',name:'酸奶',kind:'drink',served:null,consumed:null,
  source:'label',label:{basis:'mL',values:{kcal:55,protein:3}}, ...extra});
async function editor(t, entry = {}, props = {}) {
  const saved=[], tags=[], drafts=[];
  await mount(t, RecordEditor, {
    entry:{ path:'manual', id:'a', kind:'food', ...entry }, config:{}, tags:[], day:localDay(),
    onSave:async next=>saved.push(next), onSavePreset:async tag=>tags.push(tag),
    onDraft:next=>drafts.push(next), onClose:()=>{}, ...props,
  });
  return {saved,tags,drafts};
}

test('manual food search starts open and half an egg saves in one step',async t=>{
  const {saved} = await editor(t);
  assert.ok(host.querySelector('input[aria-label="搜索食物或饮品"]'));
  await click('水煮蛋');
  assert.match(host.textContent,/1 个 = 50 g/);
  await click('半个');
  await click('保存');
  assert.equal(saved.length,1);
  assert.equal(saved[0].items[0].served,50);
  assert.equal(saved[0].items[0].consumed,25);
  assert.equal(saved[0].name,'水煮蛋');
  assert.ok(intake(saved[0].items[0]).kcal>0);
});

test('a counted item uses its own unit until the reference weight changes',async t=>{
  const {saved}=await editor(t);
  await click('香蕉');
  assert.match(host.textContent,/1 根 = 126 g/);
  await click('1.5 根');
  assert.equal(input('本次吃了').value,'189');
  await click('1 根');
  await act(async()=>host.querySelector('.portion-base').click());
  await type(input('整份大小'),'100');
  assert.ok(!button('1 根'));
  await click('半份');
  await click('保存');
  assert.equal(saved[0].items[0].consumed,50);
});

test('a mixed manual entry keeps distinct amounts while editing an existing choice',async t=>{
  const {saved}=await editor(t);
  await click('白米饭');
  await click('半份');
  await click('再加一项');
  await click('水煮蛋');
  await click('2 个');
  await click('保存');
  assert.deepEqual(saved[0].items.map(i=>[i.name,i.consumed]),[['白米饭',79],['水煮蛋',100]]);
  assert.equal(new Set(saved[0].items.map(i=>i.id)).size,2);
});

test('a label-only result requires a quantity and updates calories inline without an AI request',async t=>{
  const {saved}=await editor(t,{path:'label',kind:'drink',draft:{stage:'result',items:[row()]}});
  assert.ok(button('保存到日志').disabled);
  await type(input('本次喝了'), '250');
  assert.match(host.textContent,/137\.5 千卡/);
  await click('保存到日志');
  assert.equal(saved[0].items[0].consumed,250);
  assert.equal(saved[0].items[0].served,250);
  assert.equal(summarize(saved).protein.value,7.5);
});

test('a serving size is offered but never used as the amount by default',async t=>{
  const item=row({label:{basis:'mL',servingSize:180,values:{kcal:80}}});
  const {saved}=await editor(t,{path:'label',kind:'drink',draft:{stage:'result',items:[item]}});
  assert.ok(button('保存到日志').disabled);
  await click('1 份 · 180 mL');
  await click('保存到日志');
  assert.equal(summarize(saved).kcal.value,144);
});

test('an unreadable package photo still supports manual nutrition and an explicit serving offline',async t=>{
  const {saved}=await editor(t,{path:'label',kind:'drink',draft:{stage:'review',photos:[{data:'test'}]}});
  await click('手填或粘贴');
  assert.ok(host.querySelector('dialog[open]'));
  await click('每份');
  await type(input('每份大小'),'180');
  await type(input('热量'),'90');
  await click('使用标签');
  assert.ok(!host.querySelector('dialog[open]'));
  assert.ok(button('保存到日志').disabled);
  await click('1 份 · 180 mL');
  await click('保存到日志');
  assert.equal(summarize(saved).kcal.value,90);
  assert.equal(summarize(saved).fluid.value,180);
});

test('a manual nutrition table attached to a note can be reviewed locally without an AI call',async t=>{
  const {saved}=await editor(t,{path:'evidence'});
  await click('文字描述');
  await type(host.querySelector('textarea'),'酸奶');
  await click('添加包装标签');
  await click('手填');
  await click('mL');
  await type(input('热量'),'60');
  await click('使用标签');
  assert.match(visibleText(host),/每 100 mL.*60 千卡/);
  await click('按标签记录');
  assert.ok(button('保存到日志').disabled);
  await type(input('本次喝了'),'250');
  await click('保存到日志');
  assert.equal(saved[0].name,'酸奶');
  assert.equal(summarize(saved).kcal.value,150);
  assert.equal(summarize(saved).fluid.value,250);
});

async function estimateWithLabel(t,items,basis='mL') {
  let request;
  globalThis.fetch=async(url,options)=>{
    assert.equal(url,'/api/estimate');
    request=JSON.parse(options.body);
    return Response.json({items});
  };
  const label={basis,values:{kcal:56,protein:3},text:'private packaging text'};
  const result=await editor(t,{path:'evidence',draft:{stage:'evidence',source:'text',note:'午饭',label}},{config:{ai:true}});
  await click('开始估算餐食');
  await until(()=>button('保存到日志'));
  assert.doesNotMatch(JSON.stringify(request),/private packaging/);
  return result;
}

test('the label of a mixed meal stays local and is applied to the selected drink only',async t=>{
  const {saved}=await estimateWithLabel(t,[
    {kind:'food',name:'米饭',served:100,consumed:100,nutrition:{kcal:120}},
    {kind:'drink',name:'拿铁',served:300,consumed:300,nutrition:{kcal:190}},
    {kind:'drink',name:'牛奶',served:200,consumed:200,nutrition:{kcal:110,sugar:9}},
  ]);
  assert.equal(button('保存到日志').disabled,true);
  const choose=host.querySelector('.label-match select');
  assert.deepEqual([...choose.options].slice(1).map(option=>option.text),['拿铁','牛奶']);
  await act(async()=>{ choose.selectedIndex=2; choose.dispatchEvent(new window.Event('change',{bubbles:true})); });
  assert.match(visibleText(host),/422 千卡/);
  await click('保存到日志');
  assert.deepEqual(saved[0].items.map(item=>item.source),['estimate','estimate','label']);
  assert.equal(summarize(saved).sugar.value,9);
  assert.equal(summarize(saved).protein.value,6);
});

test('a mismatched label is flagged and may be skipped without converting grams to mL',async t=>{
  const {saved}=await estimateWithLabel(t,[{kind:'food',name:'米饭',served:100,consumed:100,nutrition:{kcal:120}}]);
  assert.equal(button('保存到日志').disabled,true);
  assert.match(visibleText(host),/mL/);
  await click('不使用这张营养表');
  await click('保存到日志');
  assert.equal(saved[0].items[0].label,undefined);
  assert.equal(summarize(saved).kcal.value,120);
});

test('a package serving in a mixed meal still needs an explicit consumed amount',async t=>{
  const {saved}=await estimateWithLabel(t,[{kind:'food',name:'米饭',served:100,consumed:100,nutrition:{kcal:120}},
    {kind:'drink',name:'牛奶',served:250,consumed:null,nutrition:{kcal:110}}]);
  await click('用于「牛奶」');
  assert.ok(button('保存到日志').disabled);
  assert.ok(button('收起 牛奶'));
  await type(input('本次喝了'),'200');
  await click('保存到日志');
  assert.equal(summarize(saved).kcal.value,232);
});

test('leaving an unedited search selection restores the matching list without a spurious draft',async t=>{
  const {drafts}=await editor(t);
  await type(host.querySelector('input[type=search]'),'蛋');
  await click('水煮蛋');
  await click('返回');
  assert.equal(drafts.length,0);
  assert.equal(host.querySelector('input[type=search]').value,'蛋');
  await click('水煮蛋');
  await click('半个');
  await click('返回');
  assert.equal(drafts[0].selection.consumed,25);
});

test('a photo can become a manual meal with its original image intact when AI is unavailable',async t=>{
  const photo={data:'photo-data'};
  const {saved}=await editor(t,{path:'capture',kind:'both',draft:{stage:'review',photos:[photo],note:'早餐'}});
  assert.ok(!button('识别食物'));
  await click('手动记录');
  await click('返回');
  assert.ok(button('存草稿'));
  await click('手动记录');
  await click('水煮蛋');
  await click('保存');
  assert.deepEqual(saved[0].photos,[photo]);
  assert.equal(saved[0].note,'早餐');
  assert.equal(saved[0].name,'水煮蛋');
});

test('the details page opens both saved angles without starting an edit',async t=>{
  const account=crypto.randomUUID();
  const photos=[{data:'angle-1'},{data:'angle-2'}];
  await saveRecord({account,id:'lunch',day:localDay(),name:'酸奶',created:Date.now(),kind:'drink',
    items:[row({served:250,consumed:250})],photos});
  await mount(t,Journal,{account,offline:true});
  await act(async()=>host.querySelector('.entry').click());
  await click('查看 2 张照片');
  assert.deepEqual([...host.querySelectorAll('dialog[open] img')].map(e=>e.getAttribute('src')),['angle-1','angle-2']);
  await click('关闭');
  assert.ok(!host.querySelector('dialog[open]'));
  assert.ok(!host.querySelector('.entry-details .amount-line'));
  assert.ok(button('编辑'));
  assert.deepEqual((await recordsFor(account))[0].photos,photos);
});

test('removing a legacy photo updates the revision and cannot restore the removed image on reopen',async t=>{
  const record={id:'old',name:'酸奶',kind:'drink',created:Date.now(),day:localDay(),note:'',revision:'original',
    items:[row({served:250,consumed:250})],photo:'old-photo'};
  const {saved}=await editor(t,{path:'edit',record,kind:'drink'});
  await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent.includes('备注和照片')).click());
  await click('移除照片 1');
  await click('保存修改');
  assert.equal(saved[0].photo,undefined);
  assert.deepEqual(saved[0].photos,[]);
  assert.notEqual(saved[0].revision,record.revision);
});

test('a failed estimate offers manual recovery and never stores a receipt as a meal photo',async t=>{
  globalThis.fetch=async()=>Response.json({items:[]});
  const {saved}=await editor(t,{path:'evidence',draft:{stage:'evidence',source:'receipt',photos:[{data:'order-data'}],note:'只吃了香蕉'}},{config:{ai:true}});
  await click('开始估算餐食');
  await until(()=>host.querySelector('.feedback'));
  await click('手动记录');
  await click('香蕉');
  await click('保存');
  assert.deepEqual(saved[0].photos,[]);
  assert.equal(saved[0].note,'只吃了香蕉');
});

test('a shortcut cannot fall through to journal save when image detection returned multiple items',async t=>{
  const drinks=[row({served:200,consumed:200}),row({id:'b',kind:'food',name:'饭',served:100,consumed:100})];
  const {saved,tags}=await editor(t,{asPreset:true,kind:'drink',path:'capture',draft:{stage:'result',items:drinks}});
  assert.ok(!button('保存到日志'));
  assert.ok(!button('稍后确认饮用量'));
  assert.equal(saved.length + tags.length,0);
  const choices = host.querySelectorAll('.result-item input[type=radio]');
  assert.ok(button('存为常用饮品').disabled);
  assert.equal(choices.length,2);
  assert.ok(choices[1].disabled);
  await act(async()=>choices[0].click());
  await click('存为常用饮品');
  assert.equal(tags.length,1);
  assert.equal(saved.length,0);
});

test('drink shortcut takes a name, one volume and calories, and allows genuine zero',async t=>{
  const {saved,tags}=await editor(t,{asPreset:true,kind:'drink'});
  await type(input('饮品名称'),'无糖气泡水');
  await type(input('整杯容量'), '330');
  assert.ok(button('存为常用饮品').disabled);
  await type(input('热量'), '0');
  await click('存为常用饮品');
  assert.equal(saved.length,0);
  assert.equal(tags[0].served,330);
  assert.equal(tags[0].consumed,330);
  assert.equal(intake(tags[0]).kcal,0);
});

test('back and resume retain draft identity and shortcut mode',async t=>{
  const account = crypto.randomUUID();
  await mount(t,Journal,{account,offline:true});
  await click('更多');
  await click('我的常用');
  await click('新建常用饮品');
  await type(input('饮品名称'),'新果茶');
  await type(input('整杯容量'), '480');
  await click('返回');
  await click('返回');
  await until(()=>button('继续编辑草稿'));
  await click('继续编辑草稿');
  assert.equal(input('饮品名称').value,'新果茶');
  assert.equal(input('整杯容量').value,'480');
  assert.ok(button('存为常用饮品'));
  assert.equal((await recordsFor(account)).length,0);
});

test('closing two meals preserves both and saving either reopens only the other', async t => {
  const account = crypto.randomUUID();
  await mount(t,Journal,{account,offline:true});
  for (const item of ['水煮蛋','白米饭']) {
    await click('更多');
    await click('手动记一笔');
    await click(item);
    await click(item === '水煮蛋' ? '半个' : '半份');
    await click('返回');
    await until(() => host.querySelector('.draft-line small')?.textContent === item);
  }
  const [rice,egg] = await draftsFor(account);
  assert.equal(egg.data.selection.name, '水煮蛋');
  await click('其他草稿 · 1');
  assert.equal(host.querySelectorAll('.draft-line').length,2);
  await click('继续编辑草稿');
  await click('保存');
  await until(() => host.querySelector('.draft-line small')?.textContent === '水煮蛋');
  assert.deepEqual((await recordsFor(account)).map(r => r.id),[rice.id]);
  await click('继续编辑草稿');
  await click('保存');
  await until(() => host.querySelectorAll('.entry').length === 2);
  assert.deepEqual(await draftsFor(account),[]);
  assert.deepEqual((await recordsFor(account)).map(r => r.items[0].consumed).sort(),[25,79]);
});

test('if storage fails, returning keeps the unfinished entry and its amount on screen', async t => {
  let closed = 0;
  await editor(t, {}, { onDraft:async () => {throw Error('storage');}, onClose:() => closed++ });
  await click('水煮蛋');
  await click('半个');
  await click('返回');
  await until(() => host.querySelector('[role=status]')?.textContent.includes('草稿未能保存'));
  assert.equal(closed,0);
  assert.match(host.textContent,/35.8/);
  assert.ok(!button('保存').disabled);
});


test('manual food logging and secondary tools live cleanly inside the More sheet',async t=>{
  const account=crypto.randomUUID();
  await mount(t, Journal, {account,offline:true});
  assert.equal(button('记食物'), undefined);
  await click('更多');
  for (const action of ['我的常用', '手动记一笔', '记饮水', '记补剂', '相册与订单', '拍营养表']) {
    assert.ok(button(action), action);
  }
  await click('手动记一笔');
  await click('水煮蛋');
  await click('半个');
  await click('保存');
  await until(()=>host.querySelector('.entry-text'));
  assert.match(host.querySelector('.entry-text').textContent,/水煮蛋.*25 g/);
  assert.equal((await recordsFor(account)).length,1);
  assert.match(host.querySelector('.entry-value').textContent,/35.8/);
});

test('manual log sheet supports switching to drink search and logging a half cup', async t => {
  const account = crypto.randomUUID();
  await mount(t, Journal, { account, offline:true });
  await click('更多');
  await click('手动记一笔');
  await click('饮品');
  for (const action of ['美式咖啡','拿铁']) assert.ok(button(action), action);
  assert.ok(!button('蛋白粉'));
  const search = host.querySelector('input[type="search"]');
  assert.ok(search);
  await type(search,'黑咖啡');
  await click('黑咖啡');
  assert.ok(input('本次喝了'));
  await click('半杯');
  await click('保存');
  await until(() => host.querySelector('.entry-text'));
  const [row] = await recordsFor(account);
  assert.equal(row.items[0].kind,'drink');
  assert.equal(summarize([row]).fluid.value,120);
  assert.match(host.querySelector('.entry-text').textContent,/黑咖啡.*120 mL/);
});

test('adding a measured drink to food counts fluids, and keeps the nutritional basis of a cup', async t => {
  const { saved } = await editor(t);
  await click('水煮蛋');
  await click('再加一项');
  await click('饮品');
  await click('全脂牛奶');
  await click('半杯');
  await click('保存');
  assert.equal(saved[0].items.length,2);
  assert.equal(summarize(saved).fluid.value,120);
  assert.ok(Math.abs(intake(saved[0].items[1]).kcal - 61 * 1.22) < 0.1);
});

test('the same milk selected under food keeps the cup and fluid values of the drink catalogue', async t => {
  const {saved}=await editor(t);
  await click('全脂牛奶');
  await click('半杯');
  await click('保存');
  assert.equal(saved[0].items[0].kind,'drink');
  assert.equal(summarize(saved).fluid.value,120);
  assert.equal(saved[0].items[0].cupGrams,244);
});

for (const [kind,unit,pick,value,kcal] of [
  ['food','g','半份',100,60],
  ['drink','mL','半杯',100,60],
  ['supplement','勺','1.5 勺',1.5,180],
]) test('details adjust '+kind+' in place, with cancel and a single save',async t=>{
  const account=crypto.randomUUID();
  const served=kind==='supplement'?1:200;
  const item={id:'same',kind,unit,name:'样品',served,consumed:served,nutrition:{kcal:120},
    ...(kind==='supplement'?{sportsKind:'powder',gramsPerUnit:30}:{})};
  const original={account,id:'same-meal',day:localDay(),name:'样品',created:Date.now(),kind,items:[item]};
  await saveRecord(original);
  await mount(t,Journal,{account,offline:true});
  await act(async()=>host.querySelector('.entry').click());
  await click('调整 样品');
  await act(async()=>host.querySelector('.detail-items .meal-row').click());
  assert.equal(button('保存修改'),undefined, 'collapsing an untouched row returns to the reading view');
  await click('调整 样品');
  await click(pick);
  assert.match(host.querySelector('.detail-energy').textContent,new RegExp(kcal+'千卡'));
  assert.equal((await recordsFor(account))[0].items[0].consumed,served);
  await click('取消');
  assert.equal(button('保存修改'),undefined);
  await click('调整 样品');
  await click(pick);
  await click('保存修改');
  await until(()=>button('调整 样品'));
  await click('返回');
  const rows=await recordsFor(account);
  assert.equal(rows.length,1);
  assert.equal(rows[0].id,'same-meal');
  assert.equal(rows[0].items[0].id,'same');
  assert.equal(rows[0].items[0].consumed,value);
  assert.equal(host.querySelector('.entry-value').textContent,kcal+' 千卡');
});

test('a mixed meal opens as a plain list, lets the user adjust two rows, then saves once', async t=>{
  const account=crypto.randomUUID();
  const items=['米饭','鸡肉','苹果'].map((name,i)=>({id:'f'+i,kind:'food',name,served:100,consumed:100,nutrition:{kcal:120,protein:4}}));
  const original={account,id:'lunch',day:localDay(),name:'午餐',created:Date.now(),kind:'both',items};
  await saveRecord(original);
  await mount(t,Journal,{account,offline:true});
  await act(async()=>host.querySelector('.entry').click());
  const screen=host.querySelector('.entry-details');
  assert.doesNotMatch(visibleText(screen),/调整/);
  assert.equal(screen.querySelectorAll('.meal-row').length,3);
  assert.equal(screen.querySelectorAll('input').length,0);
  await click('调整 米饭');
  await click('半份');
  await click('调整 鸡肉');
  assert.equal(screen.querySelectorAll('.portion-input').length,1);
  await click('2 份');
  assert.match(screen.querySelector('.detail-energy').textContent,/420千卡/);
  assert.deepEqual((await recordsFor(account))[0].items,items);
  await click('取消');
  assert.equal(screen.querySelectorAll('.portion-input').length,0);
  assert.match(screen.querySelector('.detail-energy').textContent,/360千卡/);
  assert.deepEqual((await recordsFor(account))[0].items,items);
  await click('调整 米饭');
  await click('半份');
  await click('调整 鸡肉');
  await click('2 份');
  await click('保存修改');
  await until(()=>button('编辑'));
  assert.match(screen.querySelector('.chat-composer [role=status]')?.textContent ?? '',/修改已保存/);
  const [saved]=await recordsFor(account);
  assert.equal(saved.id,original.id);
  assert.deepEqual(saved.items.map(i=>[i.id,i.consumed]),[['f0',50],['f1',200],['f2',100]]);
  assert.equal(saved.portionHistory.length,2);
  await click('返回');
  assert.equal(host.querySelector('.entry-value').textContent,'420 千卡');
});

test('an unfinished change stays visible beside the correct food when switching rows', async t=>{
  const account = crypto.randomUUID();
  const items = ['面条','鸡肉'].map((name,id)=>({name,kind:'food',id:'m'+id,served:100,consumed:100,nutrition:{kcal:80}}));
  await saveRecord({account,id:'meal',day:localDay(),name:'午餐',created:Date.now(),kind:'both',items});
  await mount(t,Journal,{account,offline:true});
  await act(async()=>host.querySelector('.entry').click());
  await click('调整 面条');
  await type(input('本次吃了'),'');
  await click('调整 鸡肉');
  assert.ok(button('保存修改').disabled);
  assert.match(button('调整 面条').textContent,/填写本次用量/);
  assert.doesNotMatch(button('收起 鸡肉').textContent,/填写本次用量/);
  await click('调整 面条');
  await type(input('本次吃了'),'50');
  assert.equal(host.querySelector('.meal-row .field-issue'),null);
  await click('保存修改');
  await until(()=>button('编辑'));
  assert.equal((await recordsFor(account))[0].items[0].consumed,50);
});

test('photo review keeps all amounts collapsed until needed and retains changes when excluding another item', async t=>{
  const items=['米饭','鸡肉','苹果'].map((name,i)=>({id:'f'+i,kind:'food',name,served:100,consumed:100,
    nutrition:{kcal:120},source:'estimate',sources:[{title:'示例',url:'https://example.org/food'}]}));
  const {saved}=await editor(t,{path:'capture',draft:{stage:'result',items}});
  assert.equal(host.querySelectorAll('.photo-line').length,3);
  assert.equal(host.querySelectorAll('.portion-input').length,0);
  await click('调整 米饭');
  await click('半份');
  await click('调整 鸡肉');
  assert.equal(host.querySelectorAll('.portion-input').length,1);
  await click('2 份');
  await act(async()=>host.querySelector('[aria-label="计入 苹果"]').click());
  assert.match(host.querySelector('.result-energy').textContent,/300 千卡/);
  await click('保存到日志');
  assert.deepEqual(saved[0].items.map(i=>[i.id,i.consumed,i.sources[0].title]),[['f0',50,'示例'],['f1',200,'示例']]);
});

test('a missing amount opens its row, blocks saving and never counts an unselected item',async t=>{
  const items=[row({id:'a',name:'牛奶',served:200,consumed:200}),row()];
  const {saved}=await editor(t,{path:'label',kind:'drink',draft:{stage:'result',items}});
  assert.ok(button('收起 酸奶'));
  assert.ok(button('保存到日志').disabled);
  await type(input('本次喝了'),'150');
  await act(async()=>host.querySelector('[aria-label="计入 牛奶"]').click());
  await click('保存到日志');
  assert.deepEqual(saved[0].items.map(i=>[i.id,i.consumed]),[['d',150]]);
});

test('manual additions keep the picker state, existing items stay in order and can be removed only from their editor',async t=>{
  const {saved}=await editor(t);
  await click('白米饭'); await click('再加一项');
  await click('水煮蛋'); await click('再加一项'); await click('苹果');
  await click('调整 白米饭'); await click('半份');
  assert.deepEqual([...host.querySelectorAll('.meal-row-name')].map(n=>n.textContent),['白米饭','水煮蛋','苹果']);
  assert.equal(host.querySelectorAll('.portion-input').length,1);
  await click('调整 水煮蛋');
  await click('移除此项');
  await click('保存');
  assert.deepEqual(saved[0].items.map(i=>i.name),['白米饭','苹果']);
  assert.equal(saved[0].items[0].consumed,79);
});
