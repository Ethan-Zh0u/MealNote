import test from 'node:test';
import assert from 'node:assert/strict';
import { act, window, host, button, click, type, mount, Journal, until } from './fixtures/ui.js';
import { draftsFor, getLocal, localDay, recordsFor, saveRecord, setLocal } from '../src/local.js';
import { recipesFor } from '../shared/supplements.js';
import { parseSkill } from '../shared/skills.js';

const current = selector => [...host.querySelectorAll(selector)].find(node => !node.closest('[hidden]'));
const press = selector => act(async () => current(selector).click());
const drink = { id: 'jasmine', kind: 'drink', name: '茉莉奶茶', served: 350, consumed: 350, nutrition: { kcal: 180 } };

test('offline meal tools still show saved changes and removal without sending people to unusable skills', async t => {
  const account = crypto.randomUUID();
  await saveRecord({ id:'latte', name:drink.name, kind:'drink', items:[drink], day:localDay(), account, created:Date.now(),
    conversation:[{id:'receipt',saved:true,answer:'已修正容量'}] });
  await mount(t,Journal,{ account, offline:true });
  await until(() => current('.entry'));
  await press('.entry');
  await click('修改历史与餐食工具');
  assert.ok(!current('.skill-chip'));
  assert.match(current('.detail-more').textContent,/已修正容量/);
  assert.match(current('.detail-more').textContent,/技能暂不可用/);
  assert.ok(button('删除记录'));
  await press('.ask-action');
  await until(()=>current('.chat-composer textarea'));
});

async function openShortcuts(t, tags = [drink]) {
  const account = crypto.randomUUID();
  await setLocal(account, 'settings', { tags });
  await mount(t, Journal, { account, offline: true });
  await click('更多');
  await click('我的常用');
  await press('.usual-card .usual-actions .icon');
  return account;
}

test('editing a shortcut has no log controls, keeps the ID and does not log or create a draft', async t => {
  const account = await openShortcuts(t);
  assert.ok(!current('.catalog-search') && !current('.shortcut-card'));
  await type(current('.item-input label input'), '燕麦奶茶');
  await click('450 mL');
  await click('保存修改');
  await until(() => button('新建常用饮品'));
  const { tags } = await getLocal(account, 'settings');
  assert.deepEqual(tags.map(tag => [tag.id, tag.name, tag.served]), [['jasmine', '燕麦奶茶', 450]]);
  await press('.usual-card .usual-actions .icon');
  await type(current('.item-input label input'), '放弃这次编辑');
  await click('取消');
  assert.match(current('.usual-card').textContent, /燕麦奶茶/);
  assert.equal((await draftsFor(account)).length, 0);
  assert.equal((await recordsFor(account)).length, 0);
  await click('记一笔');
  await until(() => button('撤销 燕麦奶茶'));
  const [logged] = await recordsFor(account);
  assert.equal(logged.items[0].consumed, 450);
  assert.equal(logged.items[0].name, '燕麦奶茶');
  await press('.usual-card .usual-actions .icon');
  const saved = window.confirm;
  t.after(() => { window.confirm = saved; });
  window.confirm = () => false;
  await click('移除常用饮品');
  assert.ok(button('保存修改'));
  window.confirm = () => true;
  await click('移除常用饮品');
  await until(() => button('新建常用饮品'));
  assert.equal((await getLocal(account,'settings')).tags.length, 0);
  assert.deepEqual(await recordsFor(account), [logged]);
});

test('renaming one imported drink with no ID leaves the other imported cup intact',async t=>{
  const {id,...first}=drink;
  const second={...first,name:'燕麦拿铁'};
  const account=await openShortcuts(t,[first,second]);
  await type(current('.item-input label input'),'茉莉珍珠奶茶');
  await click('保存修改');
  await until(()=>button('新建常用饮品'));
  const saved=await getLocal(account,'settings');
  assert.deepEqual(saved.tags.map(tag=>tag.name),['茉莉珍珠奶茶','燕麦拿铁']);
  assert.ok(saved.tags.every(tag=>tag.id));
  assert.equal(new Set(saved.tags.map(tag=>tag.id)).size,2);
  assert.equal((await recordsFor(account)).length,0);
});

test('duplicate sizes and changes from another editor cannot be overwritten while managing drinks', async t => {
  const other = { ...drink, id: 'large', served: 450, consumed: 450 };
  const account = await openShortcuts(t, [drink, other]);
  await click('450 mL');
  await click('保存修改');
  assert.match(host.textContent, /同名同容量/);
  await setLocal(account, 'settings', { tags: [other] });
  await click('500 mL');
  await click('保存修改');
  assert.match(host.textContent, /常用饮品有变动/);
  assert.deepEqual((await getLocal(account,'settings')).tags, [other]);
});

test('new recipes of the same kind remain separate and editing the first preserves intake quantity', async t => {
  const account = crypto.randomUUID();
  await mount(t, Journal, { account, offline: true });
  await click('更多');
  await click('记补剂');
  for (const name of ['香草', '可可']) {
    await click('蛋白粉');
    await click('修改产品名称');
    await type(current('.recipe-editor label input'), name);
    await click('按常规蛋白粉估算 (30 g/勺)');
    await click('只保存常用配方');
    await click('返回');
  }
  const original = recipesFor(await getLocal(account,'settings'), 'powder');
  assert.equal(original.length, 2);
  await act(async () => [...host.querySelectorAll('.recipe-choice')].find(b => b.textContent.includes('香草')).click());
  await click('1.5 勺');
  await click('编辑配方');
  await click('修改产品名称');
  await type(current('.recipe-editor label input'), '香草味');
  await click('保存修改');
  assert.equal(button('1.5 勺').getAttribute('aria-pressed'), 'true');
  assert.equal((await recordsFor(account)).length, 0);
  const saved = recipesFor(await getLocal(account,'settings'), 'powder');
  assert.equal(saved.length, 2);
  assert.equal(saved.find(r => r.name === '香草味').id, original.find(r => r.name === '香草').id);
  await click('记录本次摄入');
  const rows = await recordsFor(account);
  assert.deepEqual(rows.map(r => [r.items[0].name, r.items[0].consumed]), [['香草味', 1.5]]);
});

test('editing a stale supplement cannot revive a recipe deleted while the editor was open',async t=>{
  const account=crypto.randomUUID();
  const recipe={kind:'powder',id:'one',name:'可可蛋白粉',grams:30,values:{kcal:120,protein:23},updatedAt:100};
  await setLocal(account,'settings',{supplements:[recipe]});
  await mount(t,Journal,{account,offline:true});
  await click('更多');await click('记补剂');await press('.recipe-choice');await click('编辑配方');
  await setLocal(account,'settings',{supplements:[{id:recipe.id,kind:'powder',deleted:true,updatedAt:101}]});
  await click('保存修改');
  assert.match(current('[role=status]').textContent,/配方有变动/);
  assert.deepEqual(recipesFor(await getLocal(account,'settings'),'powder'),[]);
  assert.equal((await recordsFor(account)).length,0);
});

const skill = { id: 'demo-entry', name: '检查份量', version: 1, fields: [], instruction: 'Check the serving.' };

test('unnamed or malformed fields cannot create unusable skill prompts', () => {
  for (const value of [{ ...skill, id: 123 }, ...[{ id: ['g'], label: 'Weight' }, { id: 'g', label: ' ' }]
    .map(field => ({ ...skill, fields: [field] }))]) assert.throws(() => parseSkill(value));
});

test('removing one skill preserves independent imports from another tab',async t=>{
  const account=crypto.randomUUID(), second={...skill,id:'next',name:'第二项'};
  await setLocal(account,'settings',{skills:[skill]});
  await mount(t,Journal,{account,offline:true});await click('设置');await click('技能库');
  const original=window.confirm;
  t.after(()=>{window.confirm=original;});
  window.confirm=()=>true;
  await setLocal(account,'settings',{skills:[skill,second]});
  await click('移除技能');
  assert.deepEqual((await getLocal(account,'settings')).skills,[second]);
});

test('settings keeps tools reachable and an invalid import discards an earlier preview', async t => {
  const account = crypto.randomUUID();
  await mount(t, Journal, { account, offline: true });
  assert.ok(!button('技能库'));
  await click('设置');
  await click('安装网页 App');
  assert.match(current('.journal-settings').textContent, /添加到主屏幕/);
  await click('如何拍照识别');
  assert.ok(button('拍餐食'));
  await click('返回');
  await click('技能库');
  async function inspect(value) {
    const input = current('.file input');
    Object.defineProperty(input, 'files', { configurable: true,
      value: [{ size: 150, text: async () => JSON.stringify(value) }] });
    await act(async () => input.dispatchEvent(new window.Event('change', { bubbles: true })));
  }
  await inspect(skill);
  assert.ok(button('确认安装'));
  await inspect({ ...skill, id: 'portion-audit' });
  assert.ok(!button('确认安装'));
  assert.match(current('[role=alert]').textContent, /内置技能/);
  await inspect(skill);
  await click('取消');
  assert.ok(!button('确认安装'));
  await inspect(skill);
  await click('确认安装');
  await until(() => button('移除技能'));
  await inspect({ ...skill, name: '另一个版本' });
  assert.match(current('.skill-draft').textContent, /替换已安装的「检查份量」/);
  await click('确认替换');
  await until(() => !button('确认替换'));
  assert.deepEqual((await getLocal(account, 'settings')).skills.map(s => s.name), ['另一个版本']);
  await click('返回');
  assert.ok(button('技能库'));
});
