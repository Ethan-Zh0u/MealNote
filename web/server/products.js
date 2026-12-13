import { detectSupplement, genericKind, productKey, supplementTypes, unitWeight } from '../shared/supplements.js';
import { plausibleValues, validAmount } from '../shared/nutrition.js';
import { inferDrinkCategory, inferDrinkMilk, inferDrinkSize, inferDrinkSugar } from '../shared/drink.js';

// Both the classifier and deterministic fallbacks pass the same boundary.
export function publicQuery(input) {
  if (typeof input !== 'string') return '';
  const term = input.normalize('NFKC').split(/[,;。!?\n]|(?:我的?|本人)(?:身高|体重|今天|昨天|住|在|叫|电话|吃|喝|有)|\b(?:my |I |we |at home|yesterday|today)\b/i)[0].trim();
  if (/@|https?:|电话|手机|住址|病史|体重|身高|生日|身份证|姓名|日记|\d{7}|\b\d{1,3}\s*(?:kg|cm|lbs?)\b|\d+\s*(?:公斤|千克|岁)/i.test(term)) return '';
  return term.slice(0, 128);
}

export function recipeIndex(facts, kind) {
  const fact = facts.find(f => f.id === 'supplement-preset-' + kind);
  if (!fact) return { total: 0, entries: [] };
  try {
    const index = JSON.parse(fact.text);
    if (Array.isArray(index.entries)) return index;
  } catch { /* Older clients only sent one recipe name. */ }
  return { total: 1, entries: [{ name: fact.text.replace(/ \([\d.]+ g\/unit\)$/, '') }] };
}

export function presetRequest(text) {
  return /(?:建|做|存|加|设|保存|创建|收藏|生成).{0,60}(?:常用|快捷|标签|配方)|(?:save|create|make|add).{0,60}(?:shortcut|preset|recipe)/i.test(text)
    && !/(?:别|不要|不用|取消)(?:帮我)?(?:建|创建|存|保存)|don't save/i.test(text);
}

export function readTask(facts) {
  try {
    const t = JSON.parse(facts.find(f => f.id === 'active-task')?.text);
    if (Object.hasOwn(supplementTypes, t.kind) && typeof t.product === 'string') return t;
  } catch { /* No active task. */ }
  return null;
}

// Keep user-provided name, formula and flavor separate from commands, serving
// weights and journal data. A shorter follow-up may refine one of these fields.
const flavorEnding = /(?:口味|味|风味|flavou?r)(?:的)?$/i;
const trimRequest = text => text.trim()
  .replace(/^(?:(?:请|麻烦|帮我|给我|我就想|我想|想要|想|我平常喝|我[用吃喝]的是|把|将|创建|新建|做|建|加|存|保存|生成|一个|个|设为|快捷标签|补剂标签|常用配方|品牌是|牌子是|改成|换成|就是|是|就用|选择|选|[：:\s])+)/u, '')
  .replace(/^(?:please )?(?:create|save|make|add)(?: a)? (?:shortcut|recipe|preset) (?:for )?/i, '')
  .replace(/(?:的)?(?:快捷|标签|常用|存为|保存|配方|帮我|[。！!?？]).*$/, '')
  .replace(/\s+(?:as (?:a )?)?(?:shortcut|recipe|preset).*$/i, '')
  .replace(/的$/, '').trim();

function identityParts(text, kind) {
  const clean = trimRequest(text);
  const match = clean.match(supplementTypes[kind].match);
  if (!match) return {};
  const before = clean.slice(0,match.index).replace(/的$/, '').trim();
  const after = clean.slice(match.index+match[0].length).trim();
  return { prefix: before, formula: match[0], variant: after };
}

function productName({question, classification, prior, kind}) {
  const spec = supplementTypes[kind];
  const previous = identityParts(prior,kind);
  const parts = question.normalize('NFKC').split(/[,。;、\n]/).map(trimRequest).filter(Boolean);
  const explicit = question.match(/(?:品牌|牌子)(?:是|叫|为|[:：])\s*([^，,。！？?]+)/)?.[1]?.trim();
  const named = parts.find(s=>detectSupplement(s)===kind);
  const current = identityParts(named ?? '',kind);
  const suggested = typeof classification.product === 'string' ? classification.product.trim() : '';
  const zh = /\p{Script=Han}/u.test(question + prior);
  let prefix = current.prefix || previous.prefix || '';
  let formula = current.formula || previous.formula || spec[zh?'zh':'en'][0];
  if (current.formula === spec.zh[0] && previous.formula && !current.prefix) formula = previous.formula;
  if (explicit && !detectSupplement(explicit)) prefix = trimRequest(explicit);
  if (!named && !explicit) {
    const supplied = question.match(/我[用吃喝]的是\s*([^，,。！？?]+)/)?.[1]?.trim();
    if (supplied && !flavorEnding.test(supplied)) prefix = supplied;
    else if (suggested && question.includes(suggested) && !detectSupplement(suggested) && !flavorEnding.test(suggested)) prefix = suggested;
  }
  const variant = current.variant || parts.find(p => p.length <= 32 && !detectSupplement(p) && flavorEnding.test(p)) ||
    (prefix === previous.prefix && formula === previous.formula ? previous.variant : '');
  const base = [prefix,formula].filter(Boolean).join(zh?'':' ');
  const combined = [base,variant].filter(Boolean).join(' ').trim();
  return publicQuery(combined).slice(0,100) || spec[zh?'zh':'en'][0];
}

export function supplementIntent({ question, classification, history, task, view }) {
  if (/[?？]|多少|能不能|怎么|怎么样|合适吗|如果|假如|\bhow (?:many|much)\b/i.test(question)) return null;
  if (['log', 'supplement_preset'].includes(task?.intent) && Object.hasOwn(supplementTypes, task.kind) &&
      Array.isArray(task.candidates) && task.candidates.includes(question)) {
    const product = publicQuery(question).slice(0, 100);
    if (product) return { route:'supplement_preset', kind:task.kind, product };
  }
  const wantsPreset = presetRequest(question) || (classification.route === 'supplement_preset' &&
    /标签|快捷|配方|常用|收藏|shortcut|preset|recipe/i.test(question));
  const active = task?.intent === 'supplement_preset';
  const followUp = active && !/(?:喝了|吃了|记一|我今天|不记了|不用了|别存|取消)/.test(question) &&
    (classification.continueTask === true || /(?:品牌是|牌子是|我[吃喝用]的是|味|系列|版本|这款|这一款|查一下|联网查找|flavou?r)/i.test(question));
  if (!wantsPreset && !followUp) return null;
  const stated = detectSupplement(question);
  if (!stated && (classification.kind === 'drink' || classification.route === 'preset') &&
      /饮品|咖啡|奶茶|拿铁|果汁|drink|latte/i.test(question)) return null;
  const contextKind = task?.kind ?? (Object.hasOwn(supplementTypes,view) ? view : null);
  const last = history.at(-1)?.question ?? '';
  const kind = stated || detectSupplement(classification.product) ||
    (Object.hasOwn(supplementTypes, classification.kind) ? classification.kind : contextKind) ||
    (wantsPreset && !classification.product ? detectSupplement(last) : null);
  if (!kind || (classification.kind === 'drink' && !contextKind && !stated && !followUp)) return null;
  const prior = task?.kind === kind ? task.product : detectSupplement(last) === kind ? last : '';
  const gramsPerUnit = unitWeight(question,kind);
  const product = productName({question,classification,prior,kind});
  return { route:'supplement_preset', kind, product, ...(gramsPerUnit ? {gramsPerUnit} : {}) };
}

// Searches for two products need not both return results. Never treat another
// product's results as a shared pool just because this one had no hits.
function category(name) {
  if (/汉堡|鸡腿堡|牛肉堡|\b\w*burger\b/i.test(name)) return 'burger';
  if (/薯[条條]|\bfries\b/i.test(name)) return 'fries';
  if (/薯片|\bchips\b/i.test(name)) return 'chips';
  return inferDrinkCategory(name);
}

function temperature(name) {
  if (/冰|\biced?\b/i.test(name)) return 'iced';
  if (/热(?!量)|\bhot\b/i.test(name)) return 'hot';
}

function compatibleProduct(name, candidate) {
  for (const field of [category, inferDrinkSize, temperature, inferDrinkMilk, inferDrinkSugar]) {
    const value = field(name);
    const other = field(candidate);
    if (value && other && value !== other) return false;
  }
  return true;
}

export function productMatches(matches, name, multiple = false) {
  const key = productKey(name);
  if (!key) return [];
  // The search query is not evidence. A menu page might be returned for
  // every product even if its actual excerpt only identifies one of them.
  const eligible = matches.filter(({fact}) =>
    productKey(fact.text).includes(key) || compatibleProduct(name, fact.text));
  const assigned = eligible.filter(({fact}) => fact.product && compatibleProduct(name,fact.product));
  if (!assigned.length) {
    // A single menu search can contain several items. Require evidence of
    // the individual item in the excerpt, not just a valid citation ID.
    if (matches.some(({fact}) => fact.product)) return [];
    return multiple ? eligible.filter(({fact}) => productKey(fact.text).includes(key)) : eligible;
  }
  const exact = assigned.filter(({fact}) => productKey(fact.product) === key);
  if (exact.length) return exact;
  const family = category(name);
  const candidates = assigned.filter(({ fact }) => {
    const product = productKey(fact.product);
    const other = category(fact.product);
    if (key.includes(product) || product.includes(key)) return true;
    return family && family === other && /\p{Script=Han}/u.test(name) !== /\p{Script=Han}/u.test(fact.product);
  });
  return new Set(candidates.map(({fact}) => productKey(fact.product))).size === 1 ? candidates : [];
}

export function matchingRecipe(facts, kind, name) {
  const { entries } = recipeIndex(facts, kind);
  return entries.some(entry => productKey(entry.name) === productKey(name));
}

// Search listings often mix flavor names and differently sized packages.
// A product-level hit is only a suggestion until the user selects its flavor.
function listingFlavors(text) {
  const matches = text.replace(/(?:增肌粉|健肌粉|乳清蛋白粉|乳清蛋白|蛋白粉|能量胶|肌酸)/g, ' ')
    .match(/[\p{Script=Han}]{1,8}(?:口味|风味|味)(?=$|[\s,，。:：;；.、/()（）\]|】]|每|营养)|\b(?:chocolate|vanilla|strawberry|mocha|matcha|banana|unflavou?red)(?: flavou?r)?\b/giu) ?? [];
  return [...new Set(matches.filter(name => !/^(?:不同|多种|其他|其它|各种|多|有|任意|所有|更多|产品|选择|可选|多款|什么|哪种|该产品|商品|这款|不含|包含|品牌|味道|多样)?(?:口味|风味)$/.test(name)))];
}

function printedServing(text, kind) {
  const [en, zh] = [supplementTypes[kind].en[1], supplementTypes[kind].zh[1]];
  const unit = '(?:' + zh + '|' + en + '\\b)';
  return new RegExp('(?:每一?|一|(?<![\\d.])1|\\bper|\\bone)\\s*' + unit, 'i').test(text);
}

export async function lookupSupplement(product, { search, call, query, links, clean, prompt, review, kind }) {
  const matches = await search(query);
  if (!matches?.length) return { lookupStatus: matches ? 'missing' : 'offline' };
  const { prefix, variant } = identityParts(product,kind);
  const flavor = variant?.replace(/口?味$|flavou?r$/i,'').trim();
  const relevant = name => {
    const text = productKey(name);
    return (!prefix || text.includes(productKey(prefix))) && (!flavor || text.includes(productKey(flavor)));
  };
  const possible = new Map();
  const eligible = matches.filter(({ fact, link }) => {
    const title = link.title ?? '';
    const titled = title && title !== new URL(link.url).hostname;
    // Search summaries can join several products. Match the listing itself.
    if (/采购|招标|中标|竞价|採購|招標|procurement|tender notice/i.test(title)) return false;
    if (titled && prefix && !productKey(title).includes(productKey(prefix))) {
      const labelPage = /营养(?:成分|表|标签)|營養(?:成分|表)|nutrition(?:al)? (?:facts|information|label)|package label/i.test(title);
      if (detectSupplement(title) || !labelPage || !productKey(fact.text).includes(productKey(product))) return false;
    }
    if (detectSupplement(title) && detectSupplement(title) !== kind) return false;
    if (!relevant(fact.text) || !supplementTypes[kind].match.test(fact.text)) return false;
    const variants = listingFlavors(fact.text);
    if (!flavor && variants.length) {
      for (const name of variants) {
        const key = productKey(name.replace(flavorEnding, ''));
        if (key && !possible.has(key)) possible.set(key, product + ' ' + name);
      }
      return false;
    }
    return true;
  });
  const candidates = [...possible.values()].slice(0, 3);
  if (!eligible.length) return { lookupStatus: 'missing', candidates };
  const facts = eligible.map(match => match.fact);
  const result = await call(prompt, { product, kind, facts }, 650);
  const values = clean(result.values);
  const sources = links(eligible, result.ids);
  const cited = facts.filter(f => Array.isArray(result.ids) && result.ids.includes(f.id));
  const supportsUnit = cited.some(f => printedServing(f.text, kind));
  const grams = supportsUnit && validAmount(result.gramsPerUnit) && result.gramsPerUnit > 0 && result.gramsPerUnit <= 500 &&
    cited.some(f => unitWeight(f.text,kind) === result.gramsPerUnit)
    ? result.gramsPerUnit : null;
  const supportsWeight = cited.some(f => /(?:每|per|\/)\s*100\s*(?:g\b|克)|(?:每份|serving size|per serving)\s*[:(]?\s*\d+(?:\.\d+)?\s*(?:克|g\b)/i.test(f.text));
  if ((result.basis === 'unit' && !supportsUnit) || (result.basis === 'g' && !supportsWeight)) return { lookupStatus: 'missing', candidates };
  if (!['g','unit'].includes(result.basis) || !sources.length || !cited.some(f => /\d\s*(?:克|千焦|千卡|大卡|g\b|kj|kcal|mg\b)/i.test(f.text)) || !Object.values(values).some(validAmount) ||
      !plausibleValues(values, result.basis === 'g' ? 100 : grams ?? 500)) {
    const suggestions = Array.isArray(result.candidates) ? result.candidates.filter(name =>
      typeof name === 'string' && name.length <= 90 && relevant(name) && !genericKind(name) && facts.some(f => f.text.includes(name))).slice(0, 3) : [];
    return { lookupStatus: 'missing', candidates: [...new Set([...suggestions, ...candidates])].slice(0, 3) };
  }
  const draft = { answer: JSON.stringify({ basis: result.basis, values, gramsPerUnit: grams }), ids: result.ids };
  const check = await call(review, { route: 'product', productQuery: product, question: product, facts: cited, draft }, 200);
  if (check.accept !== true || ['unverified','variants'].includes(check.outcome)) return { lookupStatus: 'missing' };
  return { lookupStatus: 'matched', supplementLabel: { grams, sources,
    ...(result.basis === 'g' ? { label: { basis: 'g', values } } : { values }) } };
}

const max = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
export function productNames(value) {
  const names = (Array.isArray(value) ? value : [value]).map(entry => {
    if (typeof entry === 'string') return max(entry, 200);
    // Some responses split the name into fields. Never serialize the whole object into a query.
    const name = max(entry?.product, 100) || max(entry?.name, 100);
    if (!name) return '';
    return [entry.brand, name, entry.variant, entry.size, entry.market].map(v => max(v, 100)).filter(Boolean).join(' ');
  }).filter(Boolean);
  return [...new Set(names)].slice(0, 12);
}
