import { roundAmount, validAmount } from '../shared/nutrition.js';

// USDA FNDDS 2019–2020 food codes. Energy (kcal), protein, carbs and fat (g) per 100 g.
// These are generic foods, never a manufacturer's label for the named product.
const references = [
  [27540152, /烤鸡(?:腿|肉)?(?:汉)?堡|\bgrilled chicken (?:burger|sandwich)\b/i, '烤鸡肉堡', 'Grilled chicken sandwich', 226, 21.5, 19.4, 6.18],
  [27540146, /鸡(?:腿|肉)?(?:汉)?堡|\bchicken (?:burger|sandwich)\b/i, '炸鸡肉堡', 'Fried chicken sandwich', 281, 12.17, 27.48, 13.46],
  [27510155, /(?:芝士|奶酪).*堡|\bcheeseburger\b/i, '芝士汉堡', 'Cheeseburger', 297, 17.91, 18.68, 16.21],
  [27510521, /牛肉堡|牛肉汉堡|^汉堡$|\b(?:beef burger|hamburger)\b/i, '牛肉汉堡', 'Hamburger', 288, 17.51, 20.68, 14.38],
  [24198741, /鸡米花|鸡柳|\bpopcorn chicken\b|\bchicken (?:strips|tenders)\b/i, '裹粉炸鸡肉', 'Breaded chicken pieces', 271, 19.22, 17.25, 13.95],
  [24198731, /鸡块|麦乐鸡|\bchicken nuggets?\b/i, '炸鸡块', 'Chicken nuggets', 307, 15.92, 14.93, 20.36],
  [53300200, /蛋[挞撻]|葡[挞撻]|\b(?:egg|custard) tarts?\b/i, '甜挞', 'Sweet tart', 316, 3, 42.6, 16.1],
  [71401030, /薯条|薯條|\b(?:french )?fries\b/i, '炸薯条', 'French fries', 312, 3.43, 41.44, 14.73],
  [71200100, /薯片|\bpotato chips\b/i, '原味薯片', 'Potato chips', 532, 6.39, 53.83, 33.98],
  [58106210, /(?:芝士|奶酪)(?:比萨|披萨)|\bcheese pizza\b/i, '芝士披萨', 'Cheese pizza', 266, 11.39, 33.33, 9.69],
];

// Nutrition for a packet does not say how much a few pieces weigh. Extract
// only the counted food, excluding the rest of the meal and private notes.
export function countedSnack(item,note) {
  if (item.kind!=='food' || !item.sources?.length || item.consumed!=null ||
      item.servingFraction!=null || !(item.served>0)) return null;
  const snack = item.name.match(/薯条|薯片|玉米片|(?:french )?fries|(?:potato |tortilla )?chips/i)?.[0];
  if (!snack) return null;
  for (const source of [item.name,note]) {
    if (!source) continue;
    const line = source.normalize('NFKC');
    for (const count of line.matchAll(/(?:[一两二三四五六七八九十几]{1,3}|\d{1,2}(?:\s*[-–到至或]\s*\d{1,2})?)\s*[根片]/gu)) {
      const before = line.slice(0,count.index).replace(/[\s(]*(?:(?:我)?(?:只)?吃了?)?(?:大概|约)?\s*$/,'');
      const after = line.slice(count.index+count[0].length).trim();
      if (source===item.name || before.endsWith(snack) || after.startsWith(snack)) return snack+' '+count[0];
    }
    const en = source.match(/\b(?:a few|a couple of|\d{1,2}(?:\s*(?:-|–|or|to)\s*\d{1,2})?)\s+(?:french fries|fries|(?:potato |tortilla )?chips)\b/i);
    if (en) return en[0];
  }
  return null;
}

// Only drop a dish total if both of its named components are present,
// the note describes split intake, and no extra servings were requested.
export function withoutDishTotals(items,note='') {
  if (items.length<3 || !/一半|半份|半碗|剩|吃完|全吃|没喝|不喝|分之|half|left over/i.test(note) ||
      /另加|又加|额外|另外[点加]|加[了份面肉]|[两二三\d]碗|extra|side of|additional/i.test(note)) return items;
  const foodName = i=>i.kind==='food' ? i.name.normalize('NFKC').replace(/\s*\([^()]*\)$/,'').trim() : '';
  const names = new Set(items.map(foodName));
  return items.filter(item=>{
    const name = foodName(item);
    const dish = name.match(/^(?:红烧|清汤|兰州)?(.{2,10}?)(?:汤面|面条?|米饭|盖饭|饭)$/);
    if (!dish || !note.includes(name) || !names.has(dish[1])) return true;
    const staple = name.endsWith('饭') ? ['米饭','白米饭','白饭'] : ['面','面条','熟面条','拉面'];
    return !staple.some(s=>names.has(s));
  });
}

// For foods outside the table, the model supplies a named generic reference separately
// from any brand claims. Only use its four core fields and never store it as a label.
export function categoryNutrition(name, kind, served, reference, lang) {
  if (!validAmount(served) || !served) return null;
  const local = kind === 'food' && references.find(([, pattern]) => pattern.test(name));
  const [code, , zh, en, kcal, protein, carbs, fat] = local || [];
  const label = local ? (lang === 'zh' ? zh : en) : reference?.name;
  if (typeof label !== 'string' || !label.trim()) return null;
  const values = local ? { kcal, protein, carbs, fat } : reference;
  const macros = [values.protein, values.carbs, values.fat];
  if (!validAmount(values.kcal) || values.kcal > 900 || !macros.every(validAmount) ||
      macros.reduce((sum, n) => sum + n, 0) > 102 || (kind === 'food' && !values.kcal)) return null;
  const scale = served / 100;
  return {
    fallbackLabel: label.trim().slice(0, 80),
    ...(code ? { fnddsCode: code } : {}),
    nutrition: {
      kcal: Math.round(values.kcal * scale),
      protein: roundAmount(values.protein * scale),
      carbs: roundAmount(values.carbs * scale),
      fat: roundAmount(values.fat * scale),
    },
  };
}
