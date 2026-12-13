import { byName } from './catalog-names.js';
export { matchesCatalogItem, matchesSearch } from './catalog-names.js';
import { drinks, foods } from './catalog.js';
import { applyPortion, waterItem } from './journal-context.js';
import { estimatedShots } from './drink.js';
import { adjustDrink } from './entry-input.js';

// FNDDS records drinks by weight. Keep each reference cup's weight and
// nutrients together, even when milk is selected from the food list.
const isCup = item => item.category === 'Drinks' || item.id === '11111000';
const everyday = ['builtin-americano', 'builtin-latte', '11111000', 'builtin-milk-tea', 'builtin-plain-tea',
  'builtin-sparkling-water', 'builtin-zero-cola', 'builtin-juice'];
export const foodChoices = foods.filter(item => item.category !== 'Drinks');
export const drinkChoices = [...drinks, ...foods.filter(isCup)].sort((a,b) =>
  (everyday.indexOf(a.id) + 1 || Infinity) - (everyday.indexOf(b.id) + 1 || Infinity));
export const everydayCount = everyday.length;

// Only items with a known reference weight can be entered by count.
const countUnits = new Map([
  ['31103010', ['个','颗','只','枚','item']], ['51300110',['片','slice']],
  ['63101000',['个','颗','item']], ['63107010',['根','条','个','item']],
]);

export function namedFood(name, lang) {
  const preset = byName.get(name);
  if (!preset || preset.kind !== 'food' || isCup(preset)) return null;
  return { ...catalogItem(preset, lang), estimateTier:'category_estimate' };
}

export function countedItem(item, unit, count) {
  if (!countUnits.get(item.presetId)?.includes(unit) || !(item.gramsPerPortion > 0) ||
      (item.portionSize ?? item.served) !== item.gramsPerPortion) return null;
  return applyPortion(item, { kind:'fraction', value:count });
}

export function measuredItem({ product, value, unit }, lang) {
  const preset = byName.get(product);
  if (!preset || preset.id === '94000100') return null;
  const item = catalogItem(preset,lang);
  let adjusted;
  if (item.kind === 'drink') {
    if (!['ml','l','cup'].includes(unit)) return null;
    adjusted = applyPortion(item, unit === 'cup' ? { kind:'fraction',value }
      : { kind:'amount', unit:'mL', value:unit === 'l' ? value * 1000 : value });
  } else if (unit === 'g') {
    adjusted = applyPortion(item, { kind:'amount', unit:'g', value });
  } else {
    adjusted = countedItem(item, unit, value);
  }
  if (!adjusted?.consumed) return null;
  // The catalogue weight is a reference, not a portion the user left on
  // their plate. Keep nutritionBasis for scaling and use the stated meal
  // size for subsequent “half” and “30 g left” corrections.
  if (['g','ml','l'].includes(unit)) {
    adjusted.served = adjusted.consumed;
    delete adjusted.portionSize;
    if (adjusted.recipe?.shots != null) {
      adjusted = adjustDrink(adjusted,{shots:estimatedShots(adjusted.recipe,adjusted.served)});
    }
  }
  return { ...adjusted, estimateTier:'category_estimate' };
}

export function catalogItem(preset, lang) {
  if (preset.id === '94000100') return waterItem(240, lang);
  const { id, nameZh, ...data } = preset;
  const cup = isCup(preset);
  const kind = cup ? 'drink' : preset.kind;
  const weight = preset.gramsPerPortion ?? (cup ? 240 : preset.served);
  const served = cup ? 240 : weight;
  return {
    ...data, kind, name: lang === 'zh' && nameZh ? nameZh : preset.name,
    id: crypto.randomUUID(), served, consumed: served, nutritionBasis: served,
    nutrition: Object.fromEntries(Object.entries(data.nutrition).map(([key, n]) =>
      [key, n == null ? null : n * weight / preset.served])),
    source: 'reference', presetId: id,
    ...(preset.kind === 'drink' ? { recipe: preset } : {}),
    ...(cup ? { cupGrams: weight, estimateTier: 'category_estimate' } : {}),
  };
}
