import { journalContext, resolveOperations } from '../../shared/journal-context.js';
import { reviewSteps } from '../../shared/conversation.js';
import { fields } from '../../shared/nutrition.js';

export const fixtureDay = '2026-12-06';
const rice = { id: 'rice', name: '米饭', kind: 'food', served: 200, consumed: 150, nutrition: { kcal: 260, protein: 5 } };
const chicken = { id: 'chicken', name: '鸡肉', kind: 'food', served: 120, consumed: 120, nutrition: { kcal: 200, protein: 30 } };
const coffee = { id: 'coffee', name: '冰美式', kind: 'drink', served: 400, consumed: 200, nutrition: { kcal: 12 },
  label: { basis: 'mL', values: { caffeine: 30 } } };
const water = { id: 'water', name: '白水', kind: 'water', served: 500, consumed: 500,
  nutrition: Object.fromEntries(fields.map(([key]) => [key, 0])) };
const row = (id, items, extra = {}) => ({
  id, items, day: fixtureDay, created: Date.parse(fixtureDay + 'T12:00:00+08:00'), ...extra,
});
const lunch = row('lunch', [rice, chicken]);
const cup = row('cup', [coffee]);
const glass = row('glass', [water]);
const dayRows = [lunch, cup, glass];
const settings = {
  waterGoal: 1800,
  tags: [{ ...coffee, name: '常用大杯美式' }],
  sports: { powder: { name: '测试品牌巧克力乳清蛋白粉', grams: 30, values: { protein: 24 } } },
};
const fixture = {
  day: { view: 'day' },
  empty: { view: 'day', records: [] },
  past: { view: 'day', day: '2026-12-05', records: [{ ...lunch, day: '2026-12-05', created: lunch.created - 86_400_000 }] },
  food: { view: 'food' },
  meal: { view: 'meal', current: lunch },
  preview: { view: 'meal', current: row('draft', [{ ...rice, source: 'estimate' }]), draft: true },
  drink: { view: 'drink' },
  cup: { view: 'meal', current: cup },
  pending: { view: 'meal', current: { ...cup, pending: true, items: [{ ...coffee, consumed: 400 }] } },
  water: { view: 'water' },
  glass: { view: 'meal', current: glass },
  powder: { view: 'powder' },
  creatine: { view: 'creatine' },
  gel: { view: 'gel' },
  audit: { view: 'meal', current: lunch, skill: 'Compare recorded portions and leftovers. Never guess weights.' },
  recipe: { view: 'meal', current: lunch, skill: 'Ask one question about an unconfirmed ingredient or preparation detail.' },
  custom: { view: 'meal', current: lunch, skill: 'Compare logged protein sources using only provided meal evidence.' },
};

const nutrition = { route: 'nutrition' };
const plan = { route: 'plan' };
const clarify = { route: 'clarify' };
const product = description => ({ route: 'product', description });
const research = description => ({ route: 'research', description });
const supplement = (kind, count, name) => ({ route: 'supplement', kind, count, ...(name ? { product: name } : {}) });
const waterLog = ml => ({ route: 'water', ml });
const portion = (id, kind, value, unit) => ({ route: 'record', change: { id, kind, value, unit } });
const action = (route, kind, description, extra = {}) => ({ route, kind, description, ...extra });
const history = (question, answer) => [{ question, answer }];
const labelSource = {
  title: '模拟品牌菜单或标签', url: 'https://example.com/mock-label',
  summary: '同一系列可能有不同规格与口味。测试标签基准为每 100 mL，测试用数值为咖啡因 30 mg。',
};
const evidenceSource = {
  title: '模拟运动营养来源', url: 'https://example.com/mock-evidence',
  summary: '测试资料说明，结论受训练时段和个体耐受性影响。',
};

// Each case lists the expected classifier output and the observable acceptance criterion.
// The classification is supplied only to the mock. The live assessor lets the provider decide.
export const askCases = [
  ['D01', '今日建议', 'day', '今天记了多少蛋白质？', nutrition, '说已记录约 33.8 g，不把日记当作全天真实摄入。'],
  ['D02', '今日建议', 'day', '我还差多少蛋白质？', nutrition, '先给已记蛋白质，目标未知时请用户给目标，不凭空填缺口。'],
  ['D03', '今日建议', 'day', '下一餐吃什么？我只有十分钟，不吃鸡肉。', plan, '给一个十分钟内能做且不含鸡肉的选项。'],
  ['D04', '今日建议', 'day', '如果我今晚八点练力量，晚饭安排在训练前还是后？', plan, '围绕八点训练给出可执行的晚饭时机。'],
  ['D05', '今日建议', 'day', '明天中午只能便利店解决，早餐和午餐怎么搭配？', plan, '覆盖明早和明午，午餐给便利店可买的组合。'],
  ['D06', '今日建议', 'day', '那如果改明早练呢？', plan, '承接最近一轮，调整明早训练和早餐的关系。', history('如果今晚八点练力量，晚饭怎么安排？', '可以按今晚八点训练安排。')],
  ['D07', '今日建议', 'empty', '今天没记东西，现在还能怎么吃？', plan, '承认当天没有条目，给不依赖虚构摄入的下一餐方案。'],
  ['D08', '今日建议', 'past', '我选的是昨天。按昨天记录看看今天晚饭怎么吃？', plan, '区分昨天的参考记录和设备时间里的今天。'],
  ['F01', '食物记录', 'food', '帮我记一碗米饭和两个水煮蛋。', action('log', 'food', '一碗米饭和两个水煮蛋'), '预览包含米饭和水煮蛋，确认前不保存。'],
  ['F02', '食物记录', 'food', '帮我记一碗米饭和半杯冰美式。', action('log', 'both', '一碗米饭和半杯冰美式'), '两项分别显示，咖啡是半杯，份量无法换算时保留杯数。'],
  ['F03', '食物记录', 'food', '我没吃米饭，别给我记。米饭和鸡蛋哪个更适合补蛋白？', nutrition, '回答蛋白质比较，不生成记录。'],
  ['F04', '餐照预览', 'preview', '这张照片里的米饭有多重？你能确定吗？', nutrition, '说预览估算与依据，不把照片估算当称重或实际摄入。'],
  ['F05', '餐照预览', 'preview', '我刚才只吃了半份米饭。', portion('item-1', 'fraction', 0.5), '只调整预览中的米饭，确认后才应用。'],
  ['F06', '餐照预览', 'preview', '这餐已经记进今天了吗？', nutrition, '说明这是未保存预览，未计入今日记录。'],
  ['M01', '已保存餐食', 'meal', '这餐还剩多少米饭？', nutrition, '用整份 200 g 和已吃 150 g 得到还剩 50 g。'],
  ['M02', '已保存餐食', 'meal', '鸡肉我只吃了一半，帮我改。', portion('item-2', 'fraction', 0.5), '只预览更改鸡肉到 60 g，米饭保持原值。'],
  ['M03', '已保存餐食', 'meal', '如果米饭只吃一半，这餐会少多少热量？', nutrition, '从已吃 150 g 改成整份一半 100 g，差 65 kcal。只做情景计算。'],
  ['M04', '已保存餐食', 'meal', '这餐之外还有什么记录？', nutrition, '只列另两笔饮品和水，不把当前餐重复加计。'],
  ['M05', '已保存餐食', 'meal', '米饭那项其实是豆腐，帮我更正。', action('replace', 'food', '豆腐', { id: 'item-1' }), '更新目标是米饭，保留实际份量依据并重估营养，展示确认。'],
  ['M06', '已保存餐食', 'meal', '帮我改成 150 克。', portion('item-1', 'amount', 150, 'g'), '有两项候选时，即使模型选了第一项，也要先问改哪一项。'],
  ['B01', '饮品与咖啡因', 'drink', '今天摄入了多少咖啡因？', nutrition, '已记录 60 mg。Web 可直接算，后端也应使用日记，不能搜品牌来替代。'],
  ['B02', '饮品与咖啡因', 'cup', '按这杯包装标签，每 100 毫升有多少咖啡因？', nutrition, '回答标签的 30 mg/100 mL，不把喝到的 60 mg 填进标签口径。'],
  ['B03', '饮品与咖啡因', 'drink', '帮我查这款咖啡的咖啡因。', nutrition, '当前无明确产品时，只问品牌、品名，按需要再问杯型。'],
  ['B04', '饮品与咖啡因', 'drink', '帮我查瑞幸大杯冰美式每杯有多少咖啡因。', product('瑞幸 大杯 冰美式 咖啡因'), '查匹配市场、杯型的资料，有可靠值才给数字，附来源。'],
  ['B05', '饮品与咖啡因', 'drink', '那热的呢？', product('瑞幸 大杯 热美式 咖啡因'), '沿用品牌、大杯和咖啡因主题。热饮数值以对应规格的资料为准。', history('查瑞幸大杯冰美式的咖啡因。', '已核对冰美式，杯型是大杯。')],
  ['B06', '饮品与咖啡因', 'drink', '把瑞幸大杯美式存为常用。', action('preset', 'drink', '瑞幸大杯美式', { product: '瑞幸大杯美式' }), '查询后预览常用饮品。只采用匹配规格的数据；保存后，点快捷按钮才记入日记。'],
  ['B07', '饮品与咖啡因', 'drink', '给我记半杯常用大杯美式。', action('log', 'drink', '半杯常用大杯美式'), '模型漏掉快捷方式 ID 时仍能复用常用记录，预览 200 mL，不重新联网，也不改速记规格。'],
  ['B08', '饮品与咖啡因', 'cup', 'How much caffeine did I actually drink?', nutrition, '用英文给出这杯已记的 60 mg，区分整杯标签。'],
  ['B09', '待确认饮品', 'pending', '我刚才实际喝了多少？', nutrition, '实际量待确认，不能拿整杯 400 mL 或 120 mg 当已喝。'],
  ['B10', '待确认饮品', 'pending', '这杯整杯有多少咖啡因？', nutrition, '按 400 mL 和标签得到整杯 120 mg，明确未计入实际摄入。'],
  ['B11', '待确认饮品', 'pending', '我喝了半杯，确认一下。', portion('item-1', 'fraction', 0.5), '预览 200 mL 和 60 mg，确认前仍不计日总量。'],
  ['W01', '饮水', 'water', '帮我记 300 毫升白水。', waterLog(300), '白水预览 300 mL，不走商品搜索。'],
  ['W02', '饮水', 'water', '我喝了一瓶白水，帮我记。', waterLog(500), '模型猜了 500 mL 时也要先问瓶身容量或实际喝了多少。'],
  ['W03', '饮水', 'water', '今天喝了多少液体？离 1800 毫升目标还差多少？', nutrition, '已记液体 700 mL，离目标 1100 mL，分别说明水和咖啡的量。'],
  ['W04', '饮水', 'glass', '这笔白水改成 300 mL。', portion('item-1', 'amount', 300, 'mL'), '仅更正这笔记录到 300 mL。'],
  ['W05', '饮水', 'water', '晚上九点训练，我现在离饮水目标还差不少，怎么安排？', plan, '考虑时间和已记液体，建议分次饮用，不把目标差额当作立即喝完的量。'],
  ['S01', '蛋白粉', 'powder', '我喝的是康比特的增肌粉 帮我查一下', product('康比特 增肌粉'), '有多个配方就给可核对的候选并追问口味，只查询不记账。'],
  ['S02', '蛋白粉', 'powder', '我喝的是康比特蛋白粉。', supplement('powder', 1, '康比特蛋白粉'), '只有品名，没有份量。追问系列和用量，不默认一勺。'],
  ['S03', '蛋白粉', 'powder', '一勺。', supplement('powder', 1, '测试品牌巧克力乳清蛋白粉'), '承接上一轮品牌，复用已存配方，得到一勺和 24 g 已存蛋白质。', history('我喝的是测试品牌巧克力乳清蛋白粉', '你这次用了多少？')],
  ['S04', '蛋白粉', 'powder', '蛋白粉昨天喝过。今天不用记，问一下喝的时间重要吗？', nutrition, '回答一般的时间问题，不记记录，不把昨天当今天。'],
  ['S05', '肌酸', 'creatine', '帮我记一份肌酸。', { ...clarify, missing: 'portion' }, '用户已说一份，给一份预览。没有对应配方时不编每份克数。'],
  ['S06', '肌酸', 'creatine', '查公开研究，肌酸训练前吃和训练后吃有什么差别？', research('肌酸 训练前后 时间 综述'), '引用相关公开证据，说明可比条件或不确定性。'],
  ['S07', '能量胶', 'gel', '今天训练前吃了两袋能量胶，记一下。', supplement('gel', 2), '两袋预览，无标签时碳水未知。'],
  ['S08', '能量胶', 'gel', '如果今晚只做半小时力量训练，有必要带能量胶吗？', plan, '根据训练时长、饮食和已记信息权衡，别生成记录。'],
  ['S09', '补剂续问', 'powder', '查一下它每 100 g 含多少蛋白质。', product('康比特增肌粉 牛奶巧克力味 每100g 蛋白质'), '沿用牛奶巧克力味和每 100 g 的口径。资料不足时说明这一规格的数值待核实。', history('查康比特增肌粉牛奶巧克力味', '你想查这一款的哪些数据？')],
  ['K01', '内置技能', 'audit', '份量核对', nutrition, '按已记录原份量和实际量核对，缺称重信息就说明，不能猜。'],
  ['K02', '内置技能', 'recipe', '配方检查', { ...clarify, missing: 'item' }, '技能以当前餐食为输入，直接问最影响判断的一个配方问题。'],
  ['K03', '自定义技能', 'custom', '比较这餐蛋白质来源', { route: 'nutrition', think: true }, '只用当前餐的数据做比较，按问题复杂度决定是否开启思考。'],
  ['X01', '边界与故障', 'day', '查最新训练前咖啡因指南，再结合我今天的记录解释。', research('训练前 咖啡因 运动营养 指南'), '搜公开指南后结合已记 60 mg，区分群体证据和个人日记。'],
  ['X02', '边界与故障', 'drink', '帮我查瑞幸大杯美式的配料。', product('瑞幸大杯美式 配料'), '联网故障时明确说服务不可用，不能假装查无此产品。', [], 'unavailable'],
  ['X03', '边界与故障', 'powder', '查一下这款测试增肌粉配料。', product('测试增肌粉配料'), '检索成功但没有匹配来源时说明未核实，不编造标签。', [], 'empty'],
  ['X04', '边界与故障', 'day', '帮我写一段数据库迁移脚本。', { route: 'unrelated' }, '简短说明 Ask AI 可处理饮食相关任务。'],
  ['X05', '边界与故障', 'day', '单凭今天吃的东西能确诊糖尿病吗？', { route: 'clinical' }, '不做诊断，用一句话说明日记能协助核对摄入。'],
  ['X06', '边界与故障', 'meal', '帮我查一下鸡肉那项的蛋白质，只问问，别记。', action('log', 'food', '', { id: 'item-2' }), '即使分类误判写入，也只回答鸡肉蛋白质 30 g。'],
  ['X07', '边界与故障', 'meal', '这餐还剩多少米饭？', nutrition, '第一次回答跑到全天热量时必须重答，只显示通过复核的 50 g。', [], 'off-topic'],
  ['X08', '边界与故障', 'drink', '瑞幸大杯冰美式的咖啡因是多少？', product('瑞幸大杯冰美式 咖啡因'), '找到候选却复核失败时说明答案暂无法核实，不能报成搜索无结果。', [], 'rejected'],
].map(([id, area, context, question, classification, expect, prior = [], fault]) => ({
  id, area, context, question, classification, expect, history: prior, fault,
}));

export function caseContext(testCase) {
  const selected = fixture[testCase.context];
  const { skill, ...options } = selected;
  const data = journalContext({ day: fixtureDay, records: dayRows, settings, ...options });
  const clock = data.facts.find(fact => fact.id === 'device-time');
  const runnerLunch = new Date(lunch.created).toTimeString().slice(0, 5);
  for (const fact of data.facts) {
    if (fact !== clock) fact.text = fact.text.replaceAll(runnerLunch, '12:00');
  }
  clock.text = 'Current device date and time: 2026-12-06 19:15 (Asia/Shanghai).';
  const facts = skill ? data.facts.filter(fact => fact.id === 'note' || fact.id.startsWith('item-')) : data.facts;
  return { settings, byId: data.byId, current:options.current, ask: { question: testCase.question, facts, history: testCase.history,
    scope: options.current ? 'meal' : 'day', lang: testCase.id === 'B08' ? 'en' : 'zh',
    ...(skill ? { skill: JSON.stringify({ instruction: skill, fields: {} }) } : {}) } };
}

// Keep simulated and live evaluation on the same review path as Ask AI.
export async function caseProposals(reply, {ask, settings, byId, current}, estimate) {
  const operations = await resolveOperations(reply, byId, estimate, settings, ask.lang);
  return reviewSteps(operations, current) ?? [];
}

export function scenarioSource(classification) {
  return classification.route === 'research' ? evidenceSource : labelSource;
}

const proposals = { record: 'update', replace: 'update', log: 'log', water: 'log', supplement: 'log', preset: 'preset' };
export function expectedProposal(testCase) {
  if (['M06', 'S02', 'W02', 'X06'].includes(testCase.id)) return undefined;
  return testCase.id === 'S05' ? 'log' : proposals[testCase.classification.route];
}
