// Meal estimates store the piece count in the name and the serving in grams or mL.
const digits = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const countToken = /([1-9]\d?|[二三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])\s*([个枚颗只块片根条份碗杯瓶罐盒袋包串张粒盘碟对支瓣])/u;

export function countedFood(text) {
  if (typeof text !== 'string') return null;
  const source = text.normalize('NFKC').trim();
  const match = source.match(countToken);
  if (!match) return null;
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

function matchesFood(requested, name) {
  if (requested === name) return true;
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
    const description = `${old?.name || food.name}（${request.count} ${request.unit}）`;
    return { action: { type: 'replace', id: food.id, kind: food.kind ?? 'food', description } };
  }
  return { change: { id: food.id, kind: 'count', value: request.count } };
}
