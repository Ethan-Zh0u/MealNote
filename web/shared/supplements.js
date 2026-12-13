import { amount, amountUnit, fields, intake, plausibleItem, plausibleValues, readLabel, validAmount } from './nutrition.js';

// The serving unit, label requirements and optional references belong to the
// product type. Neither a serving size nor a reference implies consumption.
export const supplementTypes = {
  gainer: {
    en: ['Mass gainer', 'scoop'], zh: ['增肌粉', '勺'],
    match: /增肌粉|健肌粉|mass\s+gainer|weight\s+gainer/i,
    required: ['kcal', 'protein', 'carbs'],
    reference: { kcal: 385, protein: 22, carbs: 68, fat: 2.5, sugar: 8, sodium: 180 },
    referenceGrams: 50,
  },
  powder: {
    en: ['Protein powder', 'scoop'], zh: ['蛋白粉', '勺'],
    match: /乳清蛋白粉|乳清粉|乳清蛋白|蛋白粉|勺半?\s*乳清(?=$|[，,、。!！\s])|whey\s+protein(?:\s+powder)?|protein\s+powder|whey\b/i,
    aliases: ['乳清', '乳清粉', '乳清蛋白', '乳清蛋白粉', 'whey'],
    required: ['kcal', 'protein'],
    reference: { kcal: 400, protein: 78, carbs: 8, fat: 6, sugar: 4, sodium: 200 },
    referenceGrams: 30,
  },
  creatine: {
    en: ['Creatine', 'serving'], zh: ['肌酸', '份'], match: /肌酸|creatine/i, aliases: ['肌酸粉'], required: ['creatine'],
  },
  gel: {
    en: ['Energy gel', 'packet'], zh: ['能量胶', '袋'], match: /能量胶|energy gel/i, required: ['kcal', 'carbs'],
  },
};

export const supplementKinds = Object.keys(supplementTypes);
export const detectSupplement = text => supplementKinds.find(kind => supplementTypes[kind].match.test(text));
export const productKey = name => String(name ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
export function genericKind(name) {
  const key = productKey(name);
  return supplementKinds.find(kind => {
    const spec = supplementTypes[kind];
    return [spec.en[0], spec.zh[0], ...(spec.aliases ?? [])].some(value => productKey(value) === key);
  });
}

const positive = n => validAmount(amount(n)) && amount(n) > 0;
const valuesOf = data => Object.fromEntries(fields.map(([key]) => [key, amount(data?.[key])]).filter(([, n]) => validAmount(n)));

export function recipesFor(settings = {}, kind) {
  const list = (settings.supplements ?? []).filter(recipe => recipe.kind === kind);
  const legacy = settings.sports?.[kind];
  if (legacy && !list.some(r => r.id === 'legacy-' + kind)) {
    list.push({ ...legacy, id: 'legacy-' + kind, kind });
  }
  return list.filter(r => !r.deleted);
}

export function findRecipe(settings, kind, product) {
  const recipes = recipesFor(settings, kind).filter(r => !r.draft);
  if (product) {
    const matches = recipes.filter(r => productKey(r.name) === productKey(product));
    return matches.length === 1 ? matches[0] : null;
  }
  return recipes.length === 1 ? recipes[0] : null;
}

export function putRecipe(settings, kind, recipe, now = Date.now()) {
  if (!Object.hasOwn(supplementTypes, kind)) throw new TypeError('Unknown supplement type');
  const id = recipe.id || crypto.randomUUID();
  const previous = settings.supplements?.find(r => r.id === id);
  const updatedAt = Math.max(now, (Number(previous?.updatedAt) || 0) + 1);
  const next = { ...recipe, id, kind, updatedAt };
  return { ...settings, supplements: [next, ...(settings.supplements ?? []).filter(r => r.id !== id)] };
}

export function supplementItem(kind, count, lang, preset = {}, options = {}) {
  const spec = supplementTypes[kind];
  const [name, unit] = spec[lang];
  const grams = positive(options.grams) ? amount(options.grams) : null;
  const weight = positive(preset.grams) ? amount(preset.grams) : null;
  const values = valuesOf(preset.values);
  const label = preset.label?.basis === 'g' ? { ...preset.label, values: valuesOf(preset.label.values) } : undefined;
  const byWeight = grams != null && !weight;
  const consumed = grams != null ? (weight ? grams / weight : grams) : count;
  const item = {
    id: crypto.randomUUID(), name: preset.name?.trim() || name, kind: 'supplement', sportsKind: kind,
    served: byWeight ? grams : 1, consumed, unit: byWeight ? 'g' : unit, gramsPerUnit: byWeight ? 1 : weight,
    ...(grams && weight ? { measuredGrams:grams } : {}),
    nutritionBasis: byWeight ? grams : 1, nutrition: byWeight ? {} : values, label,
    source: preset.source ?? (preset.sources?.length ? 'reference' : label ? 'label' : 'manual'),
    ...(preset.sources?.length ? { sources: preset.sources } : {}),
    ...(preset.referenceFields?.length ? { referenceFields: preset.referenceFields } : {}),
    ...(preset.estimatedWeight && weight ? { estimatedWeight:true } : {}),
    ...(preset.id ? { recipeId: preset.id } : {}),
    ...(preset.estimateTier ? { estimateTier: preset.estimateTier } : {}),
  };
  if (kind === 'creatine' && grams && !preset.name && !label && !Object.keys(values).length) {
    item.nutrition = { creatine: grams, kcal: 0 };
    item.nutritionBasis = consumed;
  }
  return options.useGenericFallback ? withReference(item) : item;
}

// Only reuse an identified recipe when the user supplies a short, explicit amount.
export function amountForTask(question, task) {
  if (!['identify', 'recipe_saved'].includes(task?.intent) || !task.product) return null;
  const match = question.trim().match(/^(?:我)?(?:刚刚|刚才|今天)?(?:实际|只)?(?:吃了|喝了|用了|帮我记|记录|记)?\s*(\d+(?:\.\d+)?|半|一|两|二|三)\s*(勺|份|袋|克|g|scoops?|servings?|packets?)(半)?[。！!.]?$/i);
  if (!match) return null;
  const [, raw, unit, half] = match;
  const value = (({ 半: 0.5, 一: 1, 两: 2, 二: 2, 三: 3 })[raw] ?? Number(raw)) + (half ? 0.5 : 0);
  const spec = supplementTypes[task.kind];
  if (!spec || !Object.hasOwn(supplementTypes, task.kind)) return null;
  const gram = /^(克|g)$/i.test(unit);
  if (!gram && unit !== spec.zh[1] && unit.toLowerCase().replace(/s$/, '') !== spec.en[1]) return null;
  return { route:'supplement', kind:task.kind, product:task.product, ...(gram ? { grams:value } : { count:value }) };
}

// A weight on the package describes the unit only when the two units match.
export function unitWeight(text, kind) {
  const spec = supplementTypes[kind];
  if (!spec || /[?？]|多少|几克|如果|假如|应该|how much/i.test(text)) return null;
  const hit = text.normalize('NFKC').match(/(?:每(?:一)?|一|(?<![\d.])1\s*|\bone |\bper )(勺|份|袋|scoop|serving|packet)\s*(?:是|重|为|约|=|:|is|weighs)?\s*\(?\s*(\d+(?:\.\d+)?)\s*(?:克|g\b)(?!\s*(?:蛋白|碳水|糖|脂肪|protein|carbs?|fat|sugar))/i);
  if (!hit || ![spec.zh[1], spec.en[1]].includes(hit[1].toLowerCase())) return null;
  return +hit[2] > 0 && +hit[2] <= 500 ? +hit[2] : null;
}

// Package facts embedded in a meal belong only to an explicitly named
// scoop/packet. Stop at the next food so its nutrients cannot leak in.
export function inlineUnitLabel(text,kind) {
  const q = text.normalize('NFKC');
  if (detectSupplement(q)!==kind || supplementKinds.some(k=>k!==kind && supplementTypes[k].match.test(q))) return null;
  const labels = [...q.matchAll(/(?:每一?(?:勺|袋|份)|\bper (?:scoop|packet|serving)\b)/gi)];
  if (labels.length!==1 || /(?:每|per\s*)\s*100/i.test(q)) return null;
  const label = q.slice(labels[0].index).split(/[。!?；;\n]/)[0];
  const grams = unitWeight(label,kind);
  if (!grams) return null;
  const unmatched = label.slice(labels[0][0].length)
    .replace(/里面|其中|含有|含|有|是|每|约|重|为|和|及|能量|热量|千卡|大卡|千焦|蛋白质?|脂肪|碳水(?:化合物)?|膳食纤维|咖啡因|糖|钠|毫克|克/g,'')
    .replace(/\b(?:is|weighs|has|contains|with|and|calories|protein|carbs?|fat|sugar|sodium|caffeine)\b|(?:kcal|kj|mg|g)\b/gi,'')
    .replace(/[\d\s.,、:()=]/g,'');
  if (unmatched) return null;
  const normalized = label.replace(/([, ]+)(\d+(?:\.\d+)?)\s*(克|g)\s*(蛋白质?|protein\b|carbs?\b|fat\b)/gi,'$1$4 $2$3')
    .replace(/(^|[, ]+)(\d+(?:\.\d+)?)\s*(千卡|大卡|kcal\b)/gi,'$1calories $2 $3');
  const parsed = readLabel(normalized);
  if (parsed.invalid || parsed.confirmed || !Object.keys(parsed.values).length || !plausibleValues(parsed.values,grams)) return null;
  return {grams,values:parsed.values};
}

export function withUnitValues(item, patch) {
  const label = item.label && { ...item.label, values: { ...item.label.values } };
  for (const key of Object.keys(patch)) if (label) delete label.values[key];
  const referenceFields = (item.referenceFields ?? []).filter(k => !(k in patch));
  return { ...item, label: label && Object.keys(label.values).length ? label : null,
    nutrition: { ...item.nutrition, ...patch }, referenceFields,
    source: 'manual', estimateTier: referenceFields.length ? 'category_estimate' : undefined };
}

export function withReference(item) {
  const spec = supplementTypes[item.sportsKind];
  if (!spec?.reference) return item;
  const referenceFields = Object.keys(spec.reference).filter(key =>
    !validAmount(item.nutrition?.[key]) && !validAmount(item.label?.values?.[key]));
  if (!referenceFields.length && item.gramsPerUnit) return item;
  return changeUnitWeight({ ...item, source: 'estimate', estimateTier: 'category_estimate',
    referenceFields: [...new Set([...(item.referenceFields ?? []), ...referenceFields])] },
    item.gramsPerUnit || spec.referenceGrams, !item.gramsPerUnit || item.estimatedWeight);
}

// Recalculate only the fields that still come from a per-100 g reference.
// User-entered per-scoop values are independent of a weight correction.
export function changeUnitWeight(item, gramsPerUnit, estimated = false) {
  const nutrition = { ...item.nutrition };
  const basis = item.nutritionBasis || item.served || 1;
  const spec = supplementTypes[item.sportsKind];
  for (const key of item.referenceFields ?? []) {
    if (validAmount(spec?.reference?.[key])) {
      nutrition[key] = positive(gramsPerUnit) ? spec.reference[key] * gramsPerUnit * basis / 100 : null;
    }
  }
  const revised = { ...item, nutrition, gramsPerUnit };
  // Changing a scoop size changes the displayed count for an actual weighed
  // dose. It must never change the mass that was put on the scale.
  if (item.unit !== 'g' && positive(item.measuredGrams)) {
    revised.consumed = positive(gramsPerUnit) ? item.measuredGrams / gramsPerUnit : null;
  }
  if (estimated) revised.estimatedWeight = true;
  else delete revised.estimatedWeight;
  return revised;
}

// Convert a snapshot back into a reusable recipe. A gram-based entry has no
// implied scoop weight. Preserve the concentration for the next weighed log.
export function recipeFromItem(item) {
  const basis = item.nutritionBasis ?? item.served;
  const byWeight = item.unit === 'g';
  const perUnit = Object.fromEntries(Object.entries(valuesOf(item.nutrition))
    .map(([key, n]) => [key, n / (basis || 1) * (byWeight ? 100 : 1)]));
  return {
    ...(item.recipeId ? { id: item.recipeId } : {}),
    name: item.name, kind: item.sportsKind, grams: byWeight ? null : item.gramsPerUnit,
    values: byWeight ? {} : perUnit,
    label: byWeight && basis ? { basis: 'g', values: { ...perUnit, ...valuesOf(item.label?.values) } } : item.label,
    ...(!byWeight && item.referenceFields?.length ? { referenceFields: item.referenceFields } : {}),
    ...(!byWeight && item.estimatedWeight ? { estimatedWeight:true } : {}),
    source: item.source, sources: item.sources, estimateTier: item.estimateTier,
  };
}

export function missingNutrients(item) {
  const spec = supplementTypes[item.sportsKind];
  const values = intake(item);
  return (spec?.required ?? ['kcal']).filter(key => !validAmount(values[key]) || (spec && !values[key]));
}

export function hasRecipeData(item) {
  return !!(item.recipeId || (item.name?.trim() && !genericKind(item.name)) ||
    Object.keys(valuesOf(item.nutrition)).length || Object.keys(valuesOf(item.label?.values)).length ||
    (item.unit !== 'g' && item.gramsPerUnit > 0));
}

export function readyRecipe(item) {
  if (item.kind === 'drink' && (amountUnit(item) !== 'mL' || !positive(item.served))) return false;
  return Boolean(item.name?.trim() && plausibleItem(item) && !missingNutrients(item).length &&
    (item.kind !== 'supplement' || (item.unit !== 'g' && positive(item.consumed))));
}

export function dryProduct(name, kind, grams, lang) {
  const spec = supplementTypes[kind];
  if (!spec?.reference) return null;
  const weight = positive(grams) ? grams : spec.referenceGrams;
  const item = supplementItem(kind, null, lang, { name }, { grams: weight, useGenericFallback: true });
  return { ...item, fallbackLabel: lang === 'zh' ? '常规' + spec.zh[0] + '参考（' + weight + ' g）'
    : 'Standard ' + spec.en[0].toLowerCase() + ' (' + weight + ' g)' };
}
