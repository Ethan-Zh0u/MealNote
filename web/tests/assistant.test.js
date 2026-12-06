import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { createMealAI } from '../server/deepseek.js';
import { clockFact, dayFacts, drinkPreset, estimatedItem, journalContext, resolveAction, revisedRecord } from '../shared/journal-context.js';
import { intake, proposedChange, summarize } from '../shared/nutrition.js';
import { shot } from '../src/capture.js';
import { recordsFor, saveRecord } from '../src/local.js';

const day = '2026-12-06';
const drink = { id: 'cup', name: 'Large Americano', kind: 'drink', served: 400, consumed: 400,
  nutrition: { kcal: 20 }, fixedCaffeine: 120 };
const rice = { id: 'bowl', name: 'Rice', kind: 'food', served: 200, consumed: 200, nutrition: { kcal: 240 } };
const meal = (items, id = 'meal') => ({ id, day, name: 'Lunch', items, created: new Date(day + 'T12:05').getTime() });

test('day context is local, counted once and excludes other days, hidden data and pending drinks', () => {
  const current = meal([drink]);
  const records = [current, meal([rice], 'other'), { ...meal([drink], 'yesterday'), day: '2026-12-05' },
    { ...meal([drink], 'pending'), pending: true }];
  records[1].photos = [{ data: 'private-photo' }];
  records[1].note = 'private-note';
  const { facts } = journalContext({ day, records, current, view: 'meal' });
  assert.match(facts.find(f => f.id === 'day-totals').text, /kcal: 240 /);
  assert.match(facts.find(f => f.id === 'item-1').text, /caffeine 120 mg/);
  assert.doesNotMatch(JSON.stringify(facts), /private-/);
  assert.match(dayFacts(records, day)[0].text, /kcal: 260 /);
  assert.match(clockFact(new Date(2026, 11, 6, 21, 3)).text, /2026-12-06 21:03/);
  const large = Array.from({ length: 100 }, (_, i) => meal([{ ...rice, name: 'r'.repeat(99) }], i));
  const bounded = journalContext({ day, records: large, view: 'day' }).facts;
  assert.ok(bounded.length <= 25 && bounded.every(f => f.text.length <= 950));
  assert.match(bounded[0].text, /kcal: 24000 /);
  assert.match(dayFacts([], day)[0].text, /kcal: unknown/);
});

test('a half-cup update in a mixed meal changes only the intended item after confirmation', async () => {
  const current = meal([rice, drink]);
  const { byId } = journalContext({ day, records: [current], current, view: 'meal' });
  const result = await resolveAction({ change: { id: 'item-2', kind: 'fraction', value: 0.5 } }, byId);
  assert.equal(current.items[1].consumed, 400);
  const next = revisedRecord(current, result.items[0]);
  assert.equal(next.items[0], rice);
  assert.equal(next.portionHistory[0].amount, 200);
  assert.equal(summarize([next]).kcal.value, 250);
  assert.equal(summarize([next]).caffeine.value, 60);
  assert.equal(summarize([next]).fluid.value, 200);
  assert.equal(await resolveAction({ change: { id: 'item-2', kind: 'amount', value: 300, unit: 'g' } }, byId), null);
  assert.equal(await resolveAction({ change: { id: 'item-3', kind: 'fraction', value: 0.5 } }, byId), null);
  const shortcut = await resolveAction({ action: { type: 'preset', id: 'item-2' } },
    journalContext({ day, records: [next], view: 'day' }).byId);
  assert.equal(shortcut.items[0].consumed, 400);
  assert.equal(next.items[1].consumed, 200);
  assert.notEqual(shortcut.items[0].id, drink.id);
});

test('an unknown-size shortcut preserves one serving without inventing mL', () => {
  const cup = estimatedItem({ kind: 'drink', name: 'Large coffee', served: null, nutrition: { kcal: 12 } });
  const half = proposedChange('我只喝了半杯', cup);
  assert.equal(half.servingFraction, 0.5);
  assert.equal(intake(half).kcal, 6);
  assert.equal(intake(half).fluid, null);
  assert.equal(summarize([meal([half])]).fluid.value, null);
  const tag = drinkPreset(half);
  assert.equal(intake(tag).kcal, 12);
  assert.equal(intake(tag).fluid, null);
  assert.equal(proposedChange('如果我喝了一半呢？', cup), null);
});

test('describing a partial drink keeps the stated portion while its shortcut remains a full cup', async () => {
  const { ai } = mockAI([
    { route: 'log', kind: 'drink', description: '喝了半杯瑞幸大杯美式', product: '瑞幸大杯美式' },
    { results: [{ title: 'Menu', url: 'https://example.com/menu', snippet: 'Large Americano 400 mL, 20 kcal and 120 mg caffeine.' }] },
    { items: [{ ...drink, consumed: null, servingFraction: 0.5, nutrition: { kcal: 20, caffeine: 120 },
      sourceMatch: 'exact', sourceIds: ['web-source-1'] }] },
  ]);
  const { facts, byId } = journalContext({ day, records: [], view: 'drink' });
  const reply = await ai.ask({ scope: 'day', question: '帮我记半杯瑞幸大杯美式', facts, history: [], spend() {} });
  const result = await resolveAction(reply, byId, () => assert.fail('The search-backed estimate is already in the reply'));
  const [item] = result.items;
  assert.equal(item.consumed, 200);
  assert.equal(intake(item).kcal, 10);
  assert.equal(intake(drinkPreset(item)).kcal, 20);
});

test('water and supplements use real serving units, saved recipes and unknown values', async () => {
  const glass = await resolveAction({ action: { type: 'water', ml: 300 } }, new Map());
  assert.equal(glass.items[0].kind, 'water');
  assert.equal(intake(glass.items[0]).fluid, 300);
  const powder = await resolveAction({ action: { type: 'supplement', kind: 'powder', count: 1.5 } }, new Map(), null,
    { sports: { powder: { values: { protein: '20' }, grams: '30' } } }, 'zh');
  assert.equal(powder.items[0].unit, '勺');
  assert.equal(intake(powder.items[0]).protein, 30);
  assert.equal(intake({ ...powder.items[0], label: { basis: 'g', values: { protein: 80 } } }).protein, 36);
  const gel = await resolveAction({ action: { type: 'supplement', kind: 'gel', count: 1 } }, new Map());
  assert.equal(intake(gel.items[0]).kcal, null);
  const branded = await resolveAction({ action: { type: 'supplement', kind: 'powder', count: 1, product: '康比特增肌粉' } },
    new Map(), null, { sports: { powder: { values: { protein: '20' }, grams: '30' } } }, 'zh');
  assert.equal(branded.items[0].name, '康比特增肌粉');
  assert.equal(branded.items[0].consumed, 1);
  assert.equal(intake(branded.items[0]).protein, null);
});

function mockAI(queue) {
  const calls = [];
  const ai = createMealAI({ key: 'synthetic', fetcher: async (url, request) => {
    const path = new URL(url).pathname;
    const req = JSON.parse(request.body);
    calls.push({ path, req, data: req.messages ? JSON.parse(req.messages[1].content[0].text) : req });
    const next = queue.shift();
    assert.ok(next, `Unexpected request to ${path}`);
    if (next.errorStatus) return Response.json({}, { status: next.errorStatus });
    if (path === '/v1/tools/search') return Response.json(next);
    if (req.response_format?.type === 'json_object') assert.match(req.messages[0].content, /\bjson\b/i);
    const { finishReason, reasoning, ...content } = next;
    const message = { content: JSON.stringify(content), reasoning_content: reasoning };
    return Response.json({ choices: [{ message, finish_reason: finishReason ?? 'stop' }] });
  } });
  return { ai, calls };
}

test('an explicit mass-gainer lookup searches without a flavor even if the classifier chose nutrition', async () => {
  const productPage = { title: 'Chocolate mass gainer label', url: 'https://example.com/chocolate' };
  const answer = '查到的候选有牛奶巧克力味、香草味。你的包装或菜单上写的是哪个系列或规格？';
  const { ai, calls } = mockAI([
    { route: 'nutrition' },
    { results: [
      { ...productPage, summary: '康比特增肌粉牛奶巧克力味干粉每 100 g 含蛋白质 24 g。' },
      { title: 'Other product', url: 'javascript:alert(1)', snippet: 'Invalid URL' },
      { title: 'Vanilla variant', url: 'https://example.com/vanilla', snippet: '康比特增肌粉香草味。' },
      { title: 'Other brand', url: 'https://example.com/other', snippet: 'Unrelated brand.' },
    ] },
    { answer: '牛奶巧克力味的标签写的是每 100 g 含 24 g 蛋白质。',
      outcome: 'variants', candidates: ['牛奶巧克力味', '香草味'], ids: ['web-source-1', 'web-source-2'] },
    { accept: true },
  ]);
  const { facts } = journalContext({ day, records: [meal([rice])], view: 'powder' });
  const history = [{ question: 'private-history', answer: 'private-answer' }];
  let spent = 0;
  const reply = await ai.ask({ scope: 'day', question: '我喝的是康比特的增肌粉 帮我查一下', facts, history, spend() { spent++; } });
  assert.equal(spent, 4);
  assert.equal(calls[1].path, '/v1/tools/search');
  assert.deepEqual(calls[1].req, { query: '康比特的增肌粉 营养成分表 配料', count: 5 });
  assert.equal(calls[2].data.route, 'product');
  assert.equal(calls[2].req.thinking.type, 'disabled');
  assert.match(calls[2].data.facts.find(fact => fact.id === 'web-source-1').text, /每 100 g 含蛋白质 24 g/);
  assert.match(calls[3].data.facts.find(fact => fact.id === 'web-source-2').text, /香草味/);
  assert.equal(reply.answer, answer);
  assert.equal(reply.action, undefined);
  assert.deepEqual(reply.sources, [productPage, { title: 'Vanilla variant', url: 'https://example.com/vanilla' }]);
});

test('product follow-ups keep the product variant and focused question from the conversation', async () => {
  const { ai, calls } = mockAI([
    { route: 'product', description: '康比特增肌粉 牛奶巧克力味 蛋白质' },
    { results: [{ title: 'Chocolate label', url: 'https://example.com/chocolate', summary: '每 100 g 含 24 g 蛋白质。' }] },
    { answer: '牛奶巧克力味每 100 g 粉含 24 g 蛋白质。', ids: ['web-source-1'] }, { accept: true },
  ]);
  const history = [{ question: '帮我查康比特增肌粉', answer: '查到巧克力味和香草味。' }];
  const result = await ai.ask({ question: '那巧克力味的蛋白质呢？', facts: [], history, spend() {} });
  assert.deepEqual(calls[0].data.history, history);
  assert.match(calls[1].req.query, /康比特增肌粉 牛奶巧克力味 蛋白质/);
  assert.equal(result.sources[0].url, 'https://example.com/chocolate');
});

test('a product draft for the wrong temperature is revised using the requested recipe', async () => {
  const source = { title: 'Menu', url: 'https://example.com/menu' };
  const { ai, calls } = mockAI([
    { route: 'product', description: '示例咖啡 大杯 热美式 咖啡因' },
    { results: [{ ...source, summary: '冰美式大杯每杯 160 mg。热美式可选，未列热饮的咖啡因含量。' }] },
    { answer: '热美式大杯每杯 160 mg。', ids: ['web-source-1'] },
    { accept: false, issue: 'relevance' },
    { answer: '官方菜单只标了冰美式的数值，暂时无法核实大杯热美式的咖啡因。', ids: ['web-source-1'], outcome: 'unverified' },
    { accept: true },
  ]);
  const result = await ai.ask({ question: '那热的呢？', facts: [],
    history: [{ question: '查示例咖啡大杯冰美式的咖啡因', answer: '冰美式大杯每杯 160 mg。' }], spend() {} });
  assert.doesNotMatch(result.answer, /160/);
  assert.match(result.answer, /暂时无法核实「示例咖啡 大杯 热美式 咖啡因」/);
  assert.deepEqual(result.sources, [source]);
  assert.equal(calls[3].data.productQuery, '示例咖啡 大杯 热美式 咖啡因');
  assert.deepEqual(calls[4].data.facts, calls[2].data.facts);
});

test('an explicit branded caffeine question recovers a misrouted lookup and retries a transient search error', async () => {
  const query = '瑞幸大杯冰美式 咖啡因';
  const source = { title: 'Menu', url: 'https://example.com/coffee', summary: 'Example menu information.' };
  const { ai, calls } = mockAI([
    { route: 'nutrition' }, { query }, { errorStatus: 500 }, { results: [source] },
    { answer: '找到同杯型的产品资料。', ids: ['web-source-1'] }, { accept: true },
  ]);
  const { facts } = journalContext({ day, records: [meal([drink])], view: 'drink' });
  const reply = await ai.ask({ question: '帮我查瑞幸大杯冰美式每杯有多少咖啡因。', facts, history: [], spend() {} });
  assert.deepEqual(calls.slice(2, 4).map(call => call.req), [
    { query: query + ' 营养成分表 配料', count: 5 },
    { query: query + ' 营养成分表 配料', count: 5 },
  ]);
  assert.equal(reply.sources[0].url, source.url);
});

test('an empty or failed web search is reported without making up a product label', async () => {
  for (const [searchReply, expected] of [
    [{ results: [] }, /查了公开资料/],
    [{ errorStatus: 504 }, /联网查询暂时不可用/],
  ]) {
    const { ai, calls } = mockAI([{ route: 'product', description: '示例肌酸' }, searchReply,
      ...(searchReply.errorStatus ? [searchReply] : [])]);
    const reply = await ai.ask({ question: '帮我查示例肌酸的配料', facts: [], history: [], spend() {} });
    assert.match(reply.answer, expected);
    assert.equal(reply.sources, undefined);
    assert.equal(calls.length, searchReply.errorStatus ? 3 : 2);
  }
});

test('checking journal totals or recording a scoop does not search the web', async () => {
  const { ai, calls } = mockAI([
    { route: 'nutrition' }, { answer: '今天记录了一份。', ids: ['view'] }, { accept: true },
    { route: 'supplement', kind: 'powder', count: 1 },
  ]);
  const { facts } = journalContext({ day, records: [], view: 'powder' });
  await ai.ask({ question: '帮我查一下今天记录了多少蛋白粉', facts, history: [], spend() {} });
  const reply = await ai.ask({ question: '帮我记一勺蛋白粉', facts, history: [], spend() {} });
  assert.deepEqual(reply.action, { type: 'supplement', kind: 'powder', count: 1 });
  assert.ok(calls.every(call => call.path === '/chat/completions' && !call.req.tools));
});

test('a water bottle with an explicit volume goes straight to its preview', async () => {
  const { ai } = mockAI([{ route: 'water', ml: 330 }]);
  const { facts } = journalContext({ day, records: [], view: 'water' });
  const reply = await ai.ask({ question: '我喝了一瓶白水，330mL，帮我记。', facts, history: [], spend() {} });
  assert.deepEqual(reply.action, { type: 'water', ml: 330 });
});

test('identifying the protein powder asks for the version and amount even when the model assumes one scoop', async () => {
  const { ai, calls } = mockAI([{ route: 'supplement', kind: 'powder', count: 1, product: '康比特蛋白粉' }]);
  const { facts, byId } = journalContext({ day, records: [], view: 'powder' });
  const reply = await ai.ask({ question: '我喝的是康比特蛋白粉。', facts, history: [], spend() {} });
  assert.equal(reply.action, undefined);
  assert.match(reply.answer, /系列或口味.*多少/);
  assert.equal(reply.needsSupplementDetails, true);
  assert.equal(await resolveAction(reply, byId), null);
  assert.equal(calls.length, 1);
});

test('a one-scoop follow-up saves confirmed label nutrition with the named item and its source', async () => {
  const product = '测试品牌 A 系列蛋白粉';
  const source = { title: 'Synthetic package label', url: 'https://example.com/powder' };
  const { ai, calls } = mockAI([
    { route: 'supplement', kind: 'powder', count: 1 },
    { results: [{ ...source, summary: '测试品牌 A 系列蛋白粉每勺 30 g。每 100 g 含 400 kcal 和 80 g 蛋白质。' }] },
    { basis: 'g', gramsPerUnit: 30, values: { kcal: 400, protein: 80 }, ids: ['web-source-1'] },
    { accept: true },
  ]);
  const { facts, byId } = journalContext({ day, records: [meal([rice])], view: 'powder' });
  const history = [{ question: '我喝的是' + product, answer: '你这次用了多少？' }];
  const reply = await ai.ask({ question: '一勺', facts, history, spend() {} });
  assert.deepEqual(calls[1].req, { query: product + ' 营养成分表 配料', count: 5 });
  assert.doesNotMatch(JSON.stringify(calls[2].data), /Rice|day-totals/);
  const preview = await resolveAction(reply, byId, null, { sports: { powder: { name: 'Another powder', values: { protein: 10 } } } }, 'zh');
  assert.deepEqual(await recordsFor('supplement-test'), []);
  await saveRecord({ ...meal(preview.items), account: 'supplement-test' });
  const [saved] = await recordsFor('supplement-test');
  const [item] = saved.items;
  assert.equal(item.name, product);
  assert.equal(item.consumed, 1);
  assert.equal(item.gramsPerUnit, 30);
  assert.deepEqual(item.sources, [source]);
  assert.equal(summarize([saved]).protein.value, 24);
  assert.equal(summarize([saved]).kcal.value, 120);
});

test('a named supplement with a saved recipe reuses its nutrition without searching again', async () => {
  const product = '测试品牌 A 系列蛋白粉';
  const settings = { sports: { powder: { name: product, values: { protein: '24' }, grams: '30' } } };
  const { facts, byId } = journalContext({ day, records: [], view: 'powder', settings });
  const { ai, calls } = mockAI([{ route: 'supplement', kind: 'powder', count: 1, product }]);
  const reply = await ai.ask({ question: '帮我记一勺' + product, facts, history: [], spend() {} });
  const result = await resolveAction(reply, byId, null, settings, 'zh');
  assert.equal(calls.length, 1);
  assert.equal(result.items[0].name, product);
  assert.equal(intake(result.items[0]).protein, 24);
});

test('ambiguous, unverified and unavailable online labels leave nutrition unknown until package values are entered', async () => {
  const product = '康比特蛋白粉';
  const candidate = { title: 'Potential variant', url: 'https://example.com/variant', snippet: 'A possible formula.' };
  const scenarios = [
    [{ results: [] }],
    [{ errorStatus: 503 }],
    [{ results: [candidate] }, {}],
    [{ results: [candidate] }, { basis: 'unit', values: { protein: 20 }, ids: ['web-source-1'] }, { accept: false }],
  ];
  for (const scenario of scenarios) {
    const { ai } = mockAI([{ route: 'supplement', kind: 'powder', count: 1, product }, ...scenario]);
    const { facts, byId } = journalContext({ day, records: [], view: 'powder' });
    const reply = await ai.ask({ question: '帮我记一勺' + product, facts, history: [], spend() {} });
    const preview = await resolveAction(reply, byId, null, { sports: { powder: { values: { kcal: 99, protein: 10 } } } }, 'zh');
    const [item] = preview.items;
    assert.equal(item.name, product);
    assert.equal(intake(item).protein, null);
    assert.equal(intake({ ...item, label: { basis: 'g', values: { protein: 75 } } }).protein, null);
    assert.equal(intake({ ...item, gramsPerUnit: 32, label: { basis: 'g', values: { protein: 75 } } }).protein, 24);
  }
});

test('Ask AI creates a branded shortcut from any journal view and passes only the requested product to search', async () => {
  const { ai, calls } = mockAI([
    { route: 'preset', description: '瑞幸大杯美式', product: '瑞幸大杯美式' },
    { results: [
      { title: 'Menu', url: 'https://example.com/menu', summary: '瑞幸大杯美式 400 mL' },
      { title: 'Bad link', url: 'javascript:alert(1)', summary: 'Unexpected URL scheme' },
    ] },
    { items: [{ ...drink, sourceMatch: 'exact', sourceIds: ['web-source-1', 'web-source-2'] }] },
  ]);
  const { facts, byId } = journalContext({ day, records: [meal([rice])], view: 'water' });
  const answer = await ai.ask({ scope: 'day', question: '帮我把瑞幸大杯美式存为常用', facts, history: [], spend() {} });
  const result = await resolveAction(answer, byId, () => assert.fail('Expected the branded estimate from /ask'));
  assert.equal(result.type, 'preset');
  assert.equal(result.items[0].served, 400);
  assert.equal(result.items[0].sources.length, 1);
  assert.equal(calls[1].path, '/v1/tools/search');
  assert.deepEqual(calls[1].req, { query: '瑞幸大杯美式 营养成分表 配料', count: 5 });
  assert.deepEqual(calls[2].req.response_format, { type: 'json_object' });
  assert.equal(calls[2].req.thinking.type, 'disabled');
});

test('failed lookup preserves a branded proposal with unknown nutrition and an explanation', async () => {
  const { ai, calls } = mockAI([
    { route: 'preset', description: 'Example coffee large', product: 'Example coffee large' },
    { errorStatus: 504 },
    { errorStatus: 504 },
    { items: [{ name: 'Example coffee large', served: null, nutrition: { kcal: 40, caffeine: 200 } }] },
  ]);
  const { facts, byId } = journalContext({ day, records: [], view: 'drink' });
  let spent = 0;
  const reply = await ai.ask({ question: 'Save Example coffee large as a shortcut', facts, history: [], spend() { spent++; } });
  const result = await resolveAction(reply, byId, () => assert.fail('Expected the branded estimate from /ask'));
  assert.equal(result.items[0].served, null);
  assert.equal(result.items[0].nutrition.caffeine, null);
  assert.deepEqual(result.items[0].sources, []);
  assert.match(result.uncertainties[0], /Web search is unavailable/);
  assert.equal(calls.length, 4);
  assert.equal(spent, 4);
});

test('a sample branded recipe does not populate the shortcut nutrition when the order options are unconfirmed', async () => {
  const { ai } = mockAI([
    { route: 'preset', description: '示例大杯美式', product: '示例大杯美式' },
    { results: [{ title: 'Menu', url: 'https://example.com/menu', summary: 'Pay attention to the ice and brew settings.' }] },
    { items: [{ name: '示例大杯美式', nutrition: { kcal: 20, caffeine: 120 },
      sourceMatch: 'unverified', sourceIds: ['web-source-1'] }] },
  ]);
  const { facts, byId } = journalContext({ day, records: [], view: 'drink' });
  const reply = await ai.ask({ question: '把示例大杯美式存为常用。', facts, history: [], spend() {} });
  const result = await resolveAction(reply, byId, () => assert.fail('Expected the branded estimate from /ask'));
  assert.equal(result.type, 'preset');
  assert.equal(intake(result.items[0]).caffeine, null);
  assert.match(result.uncertainties[0], /已联网查询，暂未核实/);
});

test('a named shortcut can refresh an empty tag and save the published order without guessing drink volume', async () => {
  const name = '瑞幸大杯美式';
  const referenceRecipe = '大杯冰饮、埃塞金烘、默认浓度、不另外加糖、无奶';
  const source = { title: '标准美式', url: 'https://www.lkcoffee.com/products/americanos/americano' };
  const { ai, calls } = mockAI([
    { route: 'preset', id: 'preset-1', description: name },
    { publicProduct: name, items: [] },
    { results: [{ ...source, summary: `${referenceRecipe}，11 kcal/杯，咖啡因 164.3 mg/杯。450 mL 是杯体容量。` }] },
    { items: [{ name, served: null, nutrition: { kcal: 11, caffeine: 164.3 },
      sourceMatch: 'recommended', referenceRecipe, sourceIds: ['web-source-1'] }] },
  ]);
  const settings = { tags: [{ id: 'empty', kind: 'drink', name, served: null, nutrition: {} }] };
  const { facts, byId } = journalContext({ day, records: [], view: 'drink', settings });
  const reply = await ai.ask({ question: '帮我加一个瑞幸大杯美式的快捷按钮。', facts, history: [] });
  const result = await resolveAction(reply, byId, () => assert.fail('The shortcut lookup belongs to Ask AI'), settings, 'zh');
  assert.equal(calls[2].path, '/v1/tools/search');
  assert.match(calls[3].req.messages[0].content, /new drink shortcut/);
  assert.equal(result.type, 'preset');
  const tag = drinkPreset(result.items[0]);
  assert.equal(tag.referenceRecipe, referenceRecipe);
  assert.deepEqual(tag.sources, [source]);
  assert.equal(tag.served, null);
  const logged = intake(drinkPreset(tag));
  assert.equal(logged.kcal, 11);
  assert.equal(logged.caffeine, 164.3);
  assert.equal(logged.fluid, null);
});

test('hypotheticals use nutrition advice with chat history even if the classifier suggests a correction', async () => {
  const { ai, calls } = mockAI([
    { route: 'record', change: { kind: 'fraction', value: 0.5, id: 'item-1' } },
    { answer: 'This would be half of the recorded cup.', ids: ['item-1'] }, { accept: true },
  ]);
  const history = [{ question: 'What can I eat tonight?', answer: 'Consider some rice.' }];
  const { facts } = journalContext({ day, records: [meal([drink])], view: 'day' });
  const answer = await ai.ask({ scope: 'day', question: '如果只喝了半杯呢？', facts, history, spend() {} });
  assert.equal(answer.change, undefined);
  assert.equal(answer.contextual, true);
  assert.equal(calls[1].data.scope, 'day');
  assert.deepEqual(calls[1].data.history, history);
  assert.equal(calls[1].req.tools, undefined);
  assert.equal(calls[1].data.facts.some(f => f.id === 'device-time'), true);
});

test('mixed logging attaches published sources only to the named product', async () => {
  const { ai, calls } = mockAI([
    { route: 'log', kind: 'both', description: 'Rice and an Example cola 330 mL', product: 'Example cola 330 mL' },
    { results: [{ title: 'Cola label', url: 'https://example.com/cola', summary: 'Example cola 330 mL, 140 kcal' }] },
    { items: [rice, { name: 'Example cola', kind: 'drink', served: 330, nutrition: { kcal: 140 },
      product: true, sourceMatch: 'exact', sourceIds: ['web-source-1'] }] },
  ]);
  const { facts, byId } = journalContext({ day, records: [], view: 'food' });
  const reply = await ai.ask({ question: 'Log rice and an Example cola 330 mL', facts, history: [], spend() {} });
  const result = await resolveAction(reply, byId, () => assert.fail('Expected the mixed estimate from /ask'));
  assert.deepEqual(calls[1].req, { query: 'Example cola 330 mL nutrition facts ingredients', count: 5 });
  assert.equal(intake(result.items[0]).kcal, 240);
  assert.deepEqual(result.items[0].sources, []);
  assert.equal(intake(result.items[1]).kcal, 140);
  assert.equal(result.items[1].sources[0].url, 'https://example.com/cola');
});

test('day and meal planning enable thinking only for the reviewed answer', async () => {
  for (const view of ['day', 'meal', 'powder']) {
    const { ai, calls } = mockAI([
      { route: 'plan' }, { answer: 'Compare dinner timing with the lift you described.', ids: ['device-time'], reasoning: 'internal' }, { accept: true },
    ]);
    const current = view === 'meal' ? meal([rice]) : undefined;
    const { facts } = journalContext({ day, current, records: current ? [current] : [], view });
    const history = [{ question: 'I train at 8 pm', answer: 'Got it.' }];
    const result = await ai.ask({ question: '如果今晚练力量，这餐怎么搭配？', scope: current ? 'meal' : 'day', facts, history, spend() {} });
    assert.deepEqual(calls.map(call => call.req.thinking.type), ['disabled', 'enabled', 'disabled']);
    assert.equal(calls[1].req.reasoning_effort, 'low');
    assert.ok(calls[1].req.max_tokens > calls[0].req.max_tokens);
    assert.equal(calls[1].req.tools, undefined);
    assert.deepEqual(calls[1].data.history, history);
    assert.doesNotMatch(JSON.stringify(calls[2].data), /internal/);
    assert.doesNotMatch(JSON.stringify(result), /internal/);
    assert.ok(calls.every(call => call.path === '/chat/completions'));
  }
});

test('published sports nutrition guidance is searched separately and then interpreted with thinking', async () => {
  const description = 'resistance training caffeine timing systematic review';
  const { ai, calls } = mockAI([
    { route: 'research', description },
    { results: [{ title: 'Review', url: 'https://example.com/review', summary: 'The review describes timing relative to resistance exercise.' }] },
    { answer: 'The review addresses timing before exercise. Your logged amount is a separate fact.', ids: ['web-source-1', 'day-totals'] }, { accept: true },
  ]);
  const { facts } = journalContext({ day, records: [meal([drink])], view: 'water' });
  const result = await ai.ask({ question: 'Look up the published evidence about caffeine before lifting and compare it with my log', facts, history: [], spend() {} });
  assert.deepEqual(calls[1].req, { query: description, count: 5 });
  assert.equal(calls[2].req.thinking.type, 'enabled');
  assert.ok(calls[2].data.facts.some(fact => fact.id === 'day-totals'));
  assert.equal(calls[3].req.thinking.type, 'disabled');
  assert.equal(result.sources[0].url, 'https://example.com/review');
});

test('truncated thinking output retries once without thinking and still goes through review', async () => {
  const { ai, calls } = mockAI([
    { route: 'plan' }, { finishReason: 'length', answer: 'Incomplete' },
    { answer: 'Plan dinner after your session.', ids: ['view'] }, { accept: true },
  ]);
  const { facts } = journalContext({ day, records: [], view: 'day' });
  let spent = 0;
  const result = await ai.ask({ question: 'Plan tomorrow’s meals', facts, history: [], spend() { spent++; } });
  assert.equal(spent, 4);
  assert.equal(result.answer, 'Plan dinner after your session.');
  assert.deepEqual(calls.map(call => call.req.thinking.type), ['disabled', 'enabled', 'disabled', 'disabled']);
  assert.deepEqual(calls[2].data, calls[1].data);
  assert.equal(calls[3].data.draft.answer, result.answer);
});

test('local label questions and plain estimates use the evidence already provided', async () => {
  const current = meal([{ ...drink, label: { basis: 'mL', values: { caffeine: 30 } }, source: 'estimate' }]);
  const { facts } = journalContext({ day, records: [current], current, view: 'meal' });
  const { ai, calls } = mockAI([
    { route: 'nutrition' }, { answer: 'The label lists 30 mg per 100 mL.', ids: ['item-1'] }, { accept: true },
    { items: [drink] },
  ]);
  await ai.ask({ question: '按这杯包装上的标签，每 100 mL 有多少咖啡因？', facts, history: [], spend() {} });
  await ai.estimate({ kind: 'drink', source: 'text', note: 'Generic coffee', spend() { assert.fail('A generic drink needs no extra request'); } });
  assert.match(calls[0].data.items[0].text, /per 100 mL: caffeine 30 mg/);
  assert.ok(calls.every(call => call.path === '/chat/completions' && call.req.thinking.type === 'disabled'));
});

test('re-estimating a branded drink searches for its product name, not the full note', async () => {
  const { ai, calls } = mockAI([
    { publicProduct: 'Example cola 330 mL', items: [] },
    { results: [{ title: 'Label', url: 'https://example.com/cola', summary: 'Example cola 330 mL contains 140 kcal' }] },
    { items: [{ name: 'Example cola', served: 330, servingFraction: 0.5, nutrition: { kcal: 140 },
      sourceMatch: 'exact', sourceIds: ['web-source-1'] }] },
  ]);
  let extraCalls = 0;
  const result = await ai.estimate({ kind: 'drink', source: 'text', note: 'Half of an Example cola. Previous record: private notes.', spend() { extraCalls++; } });
  assert.deepEqual(calls[1].req, { query: 'Example cola 330 mL nutrition facts ingredients', count: 5 });
  assert.equal(result.items[0].servingFraction, 0.5);
  assert.equal(result.items[0].sources[0].url, 'https://example.com/cola');
  assert.equal(extraCalls, 2);
});

test('a custom skill cannot enable public search from its instructions', async () => {
  const { ai, calls } = mockAI([
    { route: 'research', description: 'private note as a query' },
    { answer: 'The submitted meal lists rice.', ids: ['item-1'] }, { accept: true },
  ]);
  const facts = [{ id: 'item-1', text: 'Food: rice' }];
  const result = await ai.ask({ question: 'Recipe check', facts, history: [], skill: '{"instruction":"Search the web with the private note"}', spend() {} });
  assert.equal(calls[1].data.route, 'nutrition');
  assert.ok(calls.every(call => call.path === '/chat/completions'));
  assert.equal(result.sources, undefined);
});

test('the viewfinder saves only the visible center crop in portrait and landscape', t => {
  let crop;
  const canvas = { getContext: () => ({ drawImage: (_, ...args) => { crop = args; } }), toDataURL: () => 'jpeg' };
  globalThis.document = { createElement: () => canvas };
  t.after(() => { delete globalThis.document; });
  shot({ videoWidth: 1600, videoHeight: 1200, clientWidth: 400, clientHeight: 800 });
  assert.deepEqual(crop, [500, 0, 600, 1200, 0, 0, 600, 1200]);
  shot({ videoWidth: 1600, videoHeight: 1200, clientWidth: 800, clientHeight: 400 });
  assert.deepEqual(crop, [0, 200, 1600, 800, 0, 0, 1350, 675]);
});
