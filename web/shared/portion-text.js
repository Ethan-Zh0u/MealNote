import { roundAmount } from './nutrition.js';

// Meal estimates store the piece count in the name and the serving in grams or mL.
const digits = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

// Only expand complete measurements. “三百五” and “两三百” do not specify
// an unambiguous number, and numerals inside product names are not units.
export function measuredNumbers(text, bare = false) {
  return text.replace(/[零一二两三四五六七八九十百千]+/g, (word, index) => {
    const rest = text.slice(index + word.length);
    if (!(bare && !rest) && !/^\s*(?:毫升|克|升|ml\b|[gl]\b)/i.test(rest)) return word;
    const match = word.match(/^(?:([一二两三四五六七八九])千)?(?:([一二两三四五六七八九])百)?(零)?(?:([一二三四五六七八九]?)十)?([一二两三四五六七八九])?$/);
    if (!match) return word;
    const [, thousands, hundreds, zero, tens, ones] = match;
    const high = thousands || hundreds;
    if (zero && (!high || (tens === undefined && !ones))) return word;
    if (high && tens === undefined && ones && !zero) return word;
    if (high && tens !== undefined && (!tens || !!zero !== !!(thousands && !hundreds))) return word;
    const n = (digits[thousands] ?? 0)*1000 + (digits[hundreds] ?? 0)*100 +
      (tens === undefined ? 0 : (digits[tens] ?? 1)*10) + (digits[ones] ?? 0);
    return n ? String(n) : word;
  });
}
const countToken = /(\d{1,2}\.5|[1-9]\d?|[二三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])\s*([个枚颗只块片根条份碗杯瓶罐盒袋包串张粒盘碟对支瓣])/u;

function englishPieces(source) {
  const words = {a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6};
  const token = '(a|an|one|two|three|four|five|six|\\d{1,2}(?:\\.5)?)';
  const prefix = source.match(new RegExp('^'+token+'\\s+(slice|piece)s?\\s+(?:of\\s+)?(.+)$','i'));
  const tail = source.match(new RegExp('^(.+?)(?:\\s*\\(|,\\s*)'+token+'\\s+(slice|piece)s?\\)?$','i'));
  const named = source.match(new RegExp('^'+token+'\\s+(.+?)\\s+(slice|piece)s?$','i'));
  // A singular unit in the title itself ("pepperoni pizza slice") is
  // explicit. A plural without a count or a fractional label is not.
  const single = source.match(/^(.+?)\s+(slice|piece)$/i);
  const [name,unit,raw] = prefix ? [prefix[3],prefix[2],prefix[1]] : tail ? [tail[1],tail[3],tail[2]] :
    named ? [named[2],named[3],named[1]] : single ? [single[1],single[2],'1'] : [];
  if (!name || /[\d,;?()]|\b(?:half|quarter|third|part|piece|slice|and|with|extra|another|ate|add|change)\b/i.test(name)) return null;
  const count = words[raw.toLowerCase()] ?? Number(raw);
  return count>0 && count<=99 ? {name,unit:unit.toLowerCase(),count} : null;
}

export function foodCountName(name, count, unit) {
  return ['slice','piece'].includes(unit) ? name+' ('+count+' '+unit+(count>1 ? 's' : '')+')'
    : name+'（'+count+' '+unit+'）';
}

export function countedFood(text) {
  if (typeof text !== 'string') return null;
  const source = text.normalize('NFKC').trim();
  const match = source.match(countToken);
  if (!match) return /\b(?:slice|piece)s?\b/i.test(source) ? englishPieces(source) : null;
  const before = source.slice(0, match.index).trim();
  const after = source.slice(match.index + match[0].length).trim();
  // 两个煎蛋, 煎蛋两个, 煎蛋（2 个）
  if (before && after && !(before.endsWith('(') && after === ')')) return null;
  const name = before.endsWith('(') ? before.slice(0, -1).trim() : before || after;
  const [tens, ones] = match[1].split('十');
  const count = ones === undefined ? digits[tens] ?? Number(tens) : (digits[tens] ?? 1) * 10 + (digits[ones] ?? 0);
  return { name, count, unit: match[2] };
}

export function hasExplicitPortion(description = '', kind) {
  if (['food', 'drink'].includes(kind) && countToken.test(description)) return true;
  return /\d+(?:\.\d+)?\s*(?:g|克|mL|毫升|L|升|oz|盎司)|半[杯碗份瓶个袋包]|一半|三分之|四分之|\b(?:half|quarter|third|\d+\s*(?:g|ml|l|oz))\b/i.test(description);
}

// A ratio is relative to the whole serving. A bare number is an amount.
export function partOfWhole(text) {
  if (/^(?:一半|半[瓶杯碗份]|half|one half)$/.test(text)) return .5;
  if (/^(?:a |one )?quarter$/.test(text)) return .25;
  if (/^(?:a |one )?third$/.test(text)) return 1/3;
  if (/^two thirds$/.test(text)) return 2/3;
  if (/^three quarters$/.test(text)) return .75;
  const ratio = text.match(/^(?:(\d+(?:\.\d+)?)%|(\d+)\/(\d+)|([二三四五六七八九十])分之([一二三四五六七八九])|([一二两三四五六七八九十\d])成)$/);
  if (!ratio) return null;
  const value = ratio[6] ? (digits[ratio[6]] ?? Number(ratio[6]))/10
    : ratio[1] ? Number(ratio[1])/100 : ratio[2] ? Number(ratio[2])/Number(ratio[3])
    : digits[ratio[5]] / digits[ratio[4]];
  return value > 0 && value <= 1 ? value : null;
}

// An explicitly stated capacity and what remains describe two distinct
// quantities, for both a water clarification and an existing drink.
export function containerIntake(text) {
  const line = measuredNumbers(text.normalize('NFKC').trim().toLowerCase()).replace(/[。!.]+$/,'').replace(/ of it$/,'')
    .replace(/^(?:白?水(?:的话)?[, ]*)?(?:(?:[这那整一1]?[杯瓶]子?(?:上|身)?(?:水)?(?:写着|写的(?:是)?|标着|是|有|装了)?)|(?:(?:the |my )?(?:glass|cup|bottle) (?:is|was|holds|says) ))?/,'')
    .replace(/^([零一二两三四五六七八九十百千]+)(?=的|,)/,word=>measuredNumbers(word,true))
    .replace(/最后(?=(?:还)?(?:喝了|剩))/,'');
  const size = line.match(/^\s*(\d+(?:\.\d+)?)\s*(毫升|ml|升|l)?\s*的?水?\s*,?\s*(?:我|杯底|瓶底|i )?(?:大概|实际|只|only )?(?:还)?(喝了|剩下了?|剩了?|drank |left )\s*(?:大概|差不多|about )?(.+?)\s*(毫升|ml|升|l)?$/);
  if (!size) return null;
  const [, capacity, unit, verb, amount, partUnit] = size;
  const volume = (v,u) => roundAmount(Number(v) * (u === '升' || u === 'l' ? 1000 : 1));
  const served = volume(capacity,unit);
  const ratio = partOfWhole(amount);
  if (served <= 0 || served > 5000 || (ratio && partUnit) || (!ratio && !/^\d+(?:\.\d+)?$/.test(amount))) return null;
  const part = ratio ? served * ratio : volume(amount,partUnit);
  const consumed = roundAmount(/^(剩|left)/.test(verb) ? served-part : part);
  return consumed > 0 && consumed <= served ? {served,consumed} : null;
}

export function matchesFood(requested, name) {
  if (requested === name) return true;
  if (/^(?:番茄|西红柿)炒鸡?蛋$/.test(requested) && /^(?:番茄|西红柿)炒鸡?蛋$/.test(name)) return true;
  if (/^(?:米?饭)$/.test(requested) && /^白?米饭$/.test(name)) return true;
  if (requested==='鸡丁' && /^(?:宫保|宫爆|酱爆|辣子)鸡丁$/.test(name)) return true;
  if (/^(?:boiled |hard[- ]boiled )?eggs?$/.test(requested)) requested = '蛋';
  if (requested === '蛋' && /^(?:boiled |hard[- ]boiled )?eggs?$/i.test(name)) return true;
  // Only a standalone egg can be called 蛋. 蛋挞 and 蛋炒饭 are different dishes.
  return /^(?:鸡)?蛋$/.test(requested) && /^(?:煎|水煮|白煮|煮|卤|茶叶|荷包|溏心)?鸡?蛋$/.test(name);
}

export function foodCountReply(question, foods) {
  if (!foods.length || /[?？]|再加|另外|多加|还吃|还喝|又吃|又喝|再来|再记|加上/.test(question)) return null;
  const text = question.trim().replace(/[。！!.]+$/, '').replace(/^(?:请)?(?:帮我)?(?:把|从)?/, '');
  const correction = text.match(/^(.+?)(?:改成|改为|改到|调整为)(.+)$/) ??
    text.match(/^不是(.+?)[，,\s]*(?:而是|是)(.+)$/);
  const request = countedFood(correction?.[2] ?? text.replace(/^(?:其实|实际|一共|总共)?(?:是|有|我?只?[吃喝]了|改成|改为)?/, ''));
  if (!request) return null;
  const target = correction && (countedFood(correction[1])?.name || correction[1].trim());
  if (!request.name && !target && !/^改[成为]/.test(text)) return null;

  const matches = foods.filter(food => {
    const old = countedFood(food.name);
    const name = old?.name || food.name;
    return (!target || matchesFood(target, name)) && (!request.name || matchesFood(request.name, name));
  });
  if (matches.length > 1) {
    return { answer: `这餐有${matches.map(food => food.name).join('、')}。你想改哪一项？`, ids: [], contextual: true };
  }
  const food = matches[0];
  if (!food) return null;
  const old = countedFood(food.name);
  const sameUnit = old && (old.unit === request.unit || (/[个枚颗]/.test(old.unit) && /[个枚颗]/.test(request.unit)));
  if (!sameUnit || (Object.hasOwn(food, 'served') && !(food.served > 0))) {
    // A serving of unknown count is not necessarily one piece. Estimate the requested total.
    const description = foodCountName(old?.name || food.name,request.count,request.unit);
    return { action: { type: 'replace', id: food.id, kind: food.kind ?? 'food', description } };
  }
  return { change: { id: food.id, kind: 'count', value: request.count } };
}
