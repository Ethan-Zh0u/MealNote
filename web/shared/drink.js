import { detectSupplement } from './supplements.js';
import { drinks } from './catalog.js';
import { validAmount } from './nutrition.js';

const sugars = { Unsweetened: 0, '30% sugar': 10, 'Half sugar': 17, '70% sugar': 24, 'Full sugar': 34 };
const milks = {
  'No milk': [0, 0, 0, 0],
  Milk: [135, 7.5, 10, 7],
  'Oat milk': [115, 2, 15, 5],
  'Skim milk': [80, 7.8, 11, 0.3],
  'Coconut milk': [140, 2, 12, 10],
};

const drinksById = new Map(drinks.map(item => [item.id, item]));

export const drinkCategoryMap = {
  americano: 'builtin-americano',
  latte: 'builtin-latte',
  coconut_latte: 'builtin-coconut-latte',
  flavored_latte: 'builtin-flavored-latte',
  flat_white: 'builtin-flat-white',
  cappuccino: 'builtin-cappuccino',
  cold_brew: 'builtin-cold-brew',
  espresso: 'builtin-espresso',
  mocha: 'builtin-mocha',
  light_milk_tea: 'builtin-light-milk-tea',
  milk_tea: 'builtin-milk-tea',
  boba_milk_tea: 'builtin-boba-milk-tea',
  fruit_tea: 'builtin-fruit-tea',
  matcha_latte: 'builtin-matcha-latte',
  lemon_tea: 'builtin-lemon-tea',
  plain_tea: 'builtin-plain-tea',
  unsweetened_tea: 'builtin-unsweetened-tea',
  sparkling_water: 'builtin-sparkling-water',
  energy_drink: 'builtin-energy-drink',
  sports_drink: 'builtin-sports-drink',
  juice: 'builtin-juice',
  zero_cola: 'builtin-zero-cola',
  cola: 'builtin-cola',
};

const categoryPatterns = [
  ['matcha_latte', /抹茶拿铁|\bmatcha\s+latte\b/i],
  ['coconut_latte', /(?:生椰|椰云|椰乳|厚椰).*拿铁|\bcoconut\s+(?:milk\s+)?latte\b/i],
  ['flavored_latte', /(?:香草|榛果|焦糖|太妃|丝绒|开心果|桂花|生酪|厚乳|海盐|红茶|烤布蕾|南瓜|太妃榛果).*拿铁|\b(?:vanilla|caramel|hazelnut|pistachio|flavored|flavoured|syrup)\s+latte\b/i],
  ['mocha', /摩卡|\bmocha\b/i],
  ['flat_white', /澳白|馥芮白|\bflat\s*white\b/i],
  ['cappuccino', /卡布奇诺|\bcappuccino\b/i],
  ['cold_brew', /冷萃|\bcold\s*brew\b/i],
  ['espresso', /浓缩咖啡|意式浓缩|\bespresso\b/i],
  ['americano', /美式|黑咖啡|\bamericano\b|\bblack\s+coffee\b/i],
  ['boba_milk_tea', /珍珠奶茶|波波牛乳|黑糖波波|烤黑糖|波霸奶茶|黑糖珍珠|\b(?:boba|bubble|pearl)\s*(?:milk\s*)?tea\b/i],
  ['light_milk_tea', /轻乳茶|伯牙绝弦|原叶鲜奶茶|鲜奶茶|茉莉奶绿|桂花乌龙轻乳|幽兰拿铁|\blight\s+milk\s+tea\b/i],
  ['latte', /拿铁|\blatte\b/i],
  ['milk_tea', /奶茶|牛乳茶|奶盖茶|\bmilk\s*tea\b/i],
  ['lemon_tea', /柠檬茶|手打柠檬|\blemon\s*tea\b/i],
  ['fruit_tea', /水果茶|果茶|多肉葡萄|多肉芒芒|杨枝甘露|芝芝莓莓|芝芝桃桃|满杯橙|霸气橙子|\bfruit\s*tea\b/i],
  ['unsweetened_tea', /无糖.*(?:乌龙|绿茶|红茶|茉莉|普洱|大红袍|茶)|东方树叶|三得利.*无糖|\bunsweetened\s+(?:iced\s+)?tea\b/i],
  ['plain_tea', /(?:红茶|绿茶|乌龙茶|茉莉花茶|普洱茶|清茶)|\b(?:black|green|oolong|jasmine)\s+tea\b/i],
  ['zero_cola', /(?:无糖|零度|零糖|0糖|纤维).*(?:可乐|雪碧|汽水|生可乐)|(?:可乐|雪碧|生可乐).*(?:无糖|零度|零糖)|\b(?:pepsi\s+zero|coke\s+zero|diet\s+coke|diet\s+pepsi|zero[\s-]*sugar\s+(?:cola|soda|sprite))\b/i],
  ['cola', /可乐|雪碧|芬达|碳酸饮料|汽水|\b(?:cola|coke|pepsi|sprite|fanta|soda(?!\s+water))\b/i],
  ['sparkling_water', /气泡水|苏打水|元气森林|\b(?:sparkling|seltzer|soda)\s+water\b/i],
  ['energy_drink', /能量饮料|功能饮料|红牛|东鹏|魔爪|战马|\b(?:energy\s+drink|red\s*bull|monster\s+energy)\b/i],
  ['sports_drink', /运动饮料|电解质水|宝矿力|脉动|佳得乐|外星人电解质|\b(?:sports?\s+drink|electrolyte\s+(?:water|drink)|gatorade|pocari)\b/i],
  ['juice', /果汁|橙汁|苹果汁|芒果汁|西瓜汁|椰子水|\b(?:fruit\s+juice|orange\s+juice|apple\s+juice|coconut\s+water)\b/i],
];

const sugarZhMap = {
  Unsweetened: '无糖',
  '30% sugar': '微糖',
  'Half sugar': '半糖',
  '70% sugar': '七分糖',
  'Full sugar': '全糖',
};

const milkZhMap = {
  'No milk': '不加奶',
  Milk: '牛奶',
  'Oat milk': '燕麦奶',
  'Skim milk': '脱脂奶',
  'Coconut milk': '椰乳',
};

export function estimatedShots(recipe, volume) {
  return recipe.shots == null ? null : volume >= 550 ? Math.max(recipe.shots, 3) : recipe.shots;
}

// Same recipe reference and rounding as DrinkNutritionEstimate in the iPhone journal.
export function drinkNutrition(original, volume, shots, sugar, milk) {
  const ratio = volume / (original.served || 1);
  const scale = volume / 350;
  const n = original.nutrition;
  const hasMilk = original.category === 'coffee' || Boolean(original.milk);
  const zero = [0, 0, 0, 0];
  const defaultMilk = milks[original.milk] ?? zero;
  const chosenMilk = hasMilk ? milks[milk] ?? zero : defaultMilk;
  const deltaMilk = chosenMilk.map((value, i) => (value - defaultMilk[i]) * scale);
  const sugarDelta = ((sugars[sugar] ?? 0) - (sugars[original.sugarSetting] ?? 0)) * scale;
  const round = v => Math.max(0, Math.round(v * 10) / 10);
  const defaultMilkSugar = n.sugar == null || !hasMilk ? 0 : Math.min(n.sugar * ratio, defaultMilk[2] * 0.85 * scale);
  const chosenMilkSugar = !hasMilk ? 0 : milk === original.milk ? defaultMilkSugar : chosenMilk[2] * 0.85 * scale;
  const nonMilkSugar = n.sugar == null ? null : Math.max(0, n.sugar * ratio - defaultMilkSugar);
  const adjustedSugar = nonMilkSugar == null ? sugarDelta : Math.max(-nonMilkSugar, sugarDelta);
  const carbs = n.carbs == null ? null : round(n.carbs * ratio + adjustedSugar + deltaMilk[2]);
  const sugarValue = nonMilkSugar == null ? null : round(nonMilkSugar + adjustedSugar + chosenMilkSugar);
  return {
    ...n,
    kcal: n.kcal == null ? null : Math.max(0, Math.round(n.kcal * ratio + adjustedSugar * 4 + deltaMilk[0])),
    caffeine: original.shots != null && shots != null ? Math.max(0, Math.round(shots * (original.caffeinePerShot ??
      (original.shots > 0 ? (n.caffeine ?? 75 * original.shots) / original.shots : 75)))) :
      n.caffeine == null ? null : Math.round(n.caffeine * ratio),
    protein: n.protein == null ? null : round(n.protein * ratio + deltaMilk[1]),
    carbs,
    fat: n.fat == null ? null : round(n.fat * ratio + deltaMilk[3]),
    sugar: sugarValue == null || carbs == null ? sugarValue : Math.min(sugarValue, carbs),
    ...(n.sodium != null ? { sodium: Math.max(0, Math.round(n.sodium * ratio)) } : {}),
  };
}

export function inferDrinkCategory(text = '') {
  const source = String(text ?? '').trim();
  if (!source || detectSupplement(source)) return null;
  for (const [key, pattern] of categoryPatterns) {
    if (pattern.test(source)) return key;
  }
  return null;
}

export function extractExplicitVolumeMl(text = '') {
  const source = String(text ?? '');
  const liter = source.match(/(\d+(?:\.\d+)?)\s*(?:升|L(?![a-z]))/i);
  if (liter) {
    const ml = Math.round(Number(liter[1]) * 1000);
    if (validAmount(ml) && ml > 0) return ml;
  }
  const mlMatch = source.match(/(\d+(?:\.\d+)?)\s*(?:毫升|mL|cc)/i);
  if (mlMatch) {
    const ml = Math.round(Number(mlMatch[1]));
    if (validAmount(ml) && ml > 0) return ml;
  }
  const ozMatch = source.match(/(\d+(?:\.\d+)?)\s*(?:fl\.?\s*oz|oz|盎司)/i);
  if (ozMatch) {
    const ml = Math.round(Number(ozMatch[1]) * 29.5735);
    if (validAmount(ml) && ml > 0) return ml;
  }
  return null;
}

export function inferDrinkSize(text = '') {
  const source = String(text ?? '');
  if (/超大杯|特大杯|霸王杯|桶装|\b(?:venti|trenta|extra[\s-]*large|xl|jumbo)\b/i.test(source)) return 'xlarge';
  if (/大杯|大瓶|\b(?:grande|large)\b/i.test(source)) return 'large';
  if (/小杯|迷你杯|\b(?:short|small)\b/i.test(source)) return 'small';
  if (/中杯|标准杯|常规杯|\b(?:tall|medium|regular)\b/i.test(source)) return 'medium';
  return null;
}

export function inferDrinkSugar(text = '', fallback = '') {
  const source = String(text ?? '');
  if (/无糖|不另外加糖|不加糖|零糖|0糖|\b(?:unsweetened|no\s+sugar|sugar[\s-]*free|zero[\s-]*sugar)\b/i.test(source)) return 'Unsweetened';
  if (/三分糖|微糖|少少甜|微甜|3分糖|\b(?:30%\s*sugar|light(?:ly)?\s*sweet|less\s+sugar)\b/i.test(source)) return '30% sugar';
  if (/半糖|五分糖|5分糖|少甜|少糖|\b(?:half\s*sugar|50%\s*sugar)\b/i.test(source)) return 'Half sugar';
  if (/七分糖|7分糖|\b(?:70%\s*sugar)\b/i.test(source)) return '70% sugar';
  if (/全糖|标准糖|正常糖|正常甜|\b(?:full\s*sugar|regular\s*sugar|100%\s*sugar)\b/i.test(source)) return 'Full sugar';
  return fallback;
}

export function inferDrinkMilk(text = '', fallback = '') {
  const source = String(text ?? '');
  if (/不加奶|无奶|纯黑|\b(?:no\s+milk|black)\b/i.test(source)) return 'No milk';
  if (/燕麦奶|燕麦|\boat(?:\s+milk)?\b/i.test(source)) return 'Oat milk';
  if (/脱脂奶|脱脂|\bskim(?:\s+milk)?\b/i.test(source)) return 'Skim milk';
  if (/椰乳|生椰|椰奶|厚椰|\bcoconut(?:\s+milk)?\b/i.test(source)) return 'Coconut milk';
  if (/全脂奶|鲜奶|纯牛奶|牛奶|\b(?:whole\s+)?milk\b/i.test(source)) return 'Milk';
  return fallback;
}

export function defaultDrinkVolume(categoryKey, size, text = '') {
  const explicit = extractExplicitVolumeMl(text);
  if (explicit) return { volume: explicit, estimated: false };
  const base = drinksById.get(drinkCategoryMap[categoryKey]);
  const detectedSize = size || inferDrinkSize(text);
  if (categoryKey === 'espresso') return { volume: 60, estimated: true };
  if (detectedSize === 'xlarge') return { volume: base?.category === 'milkTea' ? 650 : 600, estimated: true };
  if (detectedSize === 'large') return { volume: base?.category === 'milkTea' ? 500 : 450, estimated: true };
  if (detectedSize === 'medium') return { volume: base?.category === 'milkTea' ? 500 : 350, estimated: true };
  if (detectedSize === 'small') return { volume: base?.served && base.served <= 250 ? base.served : 250, estimated: true };
  if (base?.served > 0) {
    // Iced coffee / unspecified large cup defaults cleanly: 450 mL for iced coffee drinks when requested as iced or generic large.
    if (base.category === 'coffee' && /冰|iced/i.test(text)) return { volume: 450, estimated: true };
    return { volume: base.served, estimated: true };
  }
  return { volume: 450, estimated: true };
}

export function buildCategoryDrinkEstimate({
  name,
  text = '',
  category,
  size,
  volume,
  shots,
  sugarSetting,
  milk,
  consumed,
  servingFraction,
} = {}, lang = 'en') {
  const inferred = inferDrinkCategory(`${name ?? ''} ${text}`);
  const key = inferred || (drinkCategoryMap[category] ? category : null);
  if (!key) return null;
  const base = drinksById.get(drinkCategoryMap[key]);
  if (!base) return null;
  const combined = `${name ?? ''} ${text}`.trim();
  const volInfo = validAmount(volume) && volume > 0
    ? { volume: Math.round(volume), estimated: false }
    : defaultDrinkVolume(key, size, combined);
  const chosenSugar = sugarSetting || inferDrinkSugar(combined, base.sugarSetting || '');
  const chosenMilk = milk || inferDrinkMilk(combined, base.milk || '');
  const chosenShots = validAmount(shots) ? shots : estimatedShots(base, volInfo.volume);
  const nutrition = drinkNutrition(base, volInfo.volume, chosenShots, chosenSugar, chosenMilk);
  const baseLabel = lang === 'zh' ? base.nameZh : base.name;
  const sizeLabel = (() => {
    const resolvedSize = size || inferDrinkSize(combined);
    if (lang === 'zh') {
      return resolvedSize === 'xlarge' ? '超大杯' : resolvedSize === 'large' ? '大杯' : resolvedSize === 'small' ? '小杯' : resolvedSize === 'medium' ? '中杯' : '';
    }
    return resolvedSize === 'xlarge' ? 'extra large' : resolvedSize === 'large' ? 'large' : resolvedSize === 'small' ? 'small' : resolvedSize === 'medium' ? 'medium' : '';
  })();
  const parts = [`${volInfo.volume} mL`];
  if (chosenMilk) parts.push(lang === 'zh' ? (milkZhMap[chosenMilk] ?? chosenMilk) : chosenMilk);
  if (chosenSugar) parts.push(lang === 'zh' ? (sugarZhMap[chosenSugar] ?? chosenSugar) : chosenSugar);
  const fallbackLabel = lang === 'zh'
    ? `常规${sizeLabel}${baseLabel}（${parts.join(' · ')}）`
    : `Standard ${sizeLabel ? `${sizeLabel} ` : ''}${baseLabel.toLowerCase()} (${parts.join(' · ')})`;

  const finalConsumed = validAmount(consumed) && consumed <= volInfo.volume ? Math.round(consumed * 10) / 10
    : validAmount(servingFraction) && servingFraction <= 1 ? Math.round(volInfo.volume * servingFraction)
      : null;

  return {
    name: (name || baseLabel).trim().slice(0, 100),
    kind: 'drink',
    served: volInfo.volume,
    consumed: finalConsumed,
    servingFraction: finalConsumed == null && validAmount(servingFraction) && servingFraction <= 1 ? servingFraction : null,
    nutrition,
    shots: chosenShots,
    caffeinePerShot: base.caffeinePerShot ?? null,
    sugarSetting: chosenSugar,
    milk: chosenMilk,
    recipe: base,
    sources: [],
    estimateTier: 'category_estimate',
    volumeEstimated: volInfo.estimated,
    fallbackCategory: key,
    fallbackLabel,
  };
}
