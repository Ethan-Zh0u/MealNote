import { amount, amountUnit, intake, servingNutrition, validAmount } from './nutrition.js';
import { validPreviewItem } from './conversation.js';
import { drinkNutrition, inferDrinkMilk, inferDrinkSugar } from './drink.js';
import { nutrientValues } from './label-input.js';
import { readyRecipe } from './supplements.js';

export function includeSelection(items, selected) {
  if (!selected) return items;
  return items.some(i => i.id === selected.id)
    ? items.map(i => i.id === selected.id ? selected : i) : [...items, selected];
}

export function validEntry(item) {
  return validPreviewItem(item) && !!nutrientValues(item.nutrition) && !!nutrientValues(item.label?.values) &&
    (item.fixedCaffeine == null || validAmount(item.fixedCaffeine)) &&
    (item.shots == null || validAmount(item.shots));
}

export function hasIntake(item) {
  if (!validEntry(item)) return false;
  if (item.consumed > 0) return true;
  return item.consumed == null && validAmount(item.servingFraction) && item.servingFraction > 0 &&
    item.servingFraction <= 10 && !item.label && Object.values(item.nutrition ?? {}).some(validAmount);
}

export function canSaveDrink(item) {
  if (item?.kind !== 'drink') return false;
  const full = { ...item, consumed: item.served, servingFraction: null };
  return validEntry(full) && readyRecipe(full);
}

export function canSaveMealPreset(items) {
  return Array.isArray(items) && items.length > 0 && items.length <= 8 &&
    items.every(item => item && item.kind !== 'water' && hasIntake(item));
}

export function wholeValues(item) {
  if (!(item.served > 0)) return servingNutrition(item);
  const { fluid, ...values } = intake(item, item.served);
  return values;
}

// Keep a reference portion while typing. In particular, the second digit of
// 250 must not scale a manually entered cup's calories by 250/2.
export function consumedInput(item, value, reference) {
  const consumed = amount(value);
  const original = reference > 0 ? reference : null;
  const measured = original == null ? consumed : Math.max(original, consumed ?? 0);
  return {
    ...item, consumed, servingFraction: null,
    ...(item.measuredGrams != null && {measuredGrams:undefined}),
    served: item.kind === 'supplement' && amountUnit(item) !== 'g' ? 1 : measured,
    nutritionBasis: original == null ? measured : item.nutritionBasis ?? original,
    ...(validAmount(item.fixedCaffeine) ? { caffeineBasis: original == null ? measured : item.caffeineBasis ?? original } : {}),
  };
}

export function adjustDrink(item, patch) {
  const next = { ...item, ...patch };
  if ('shots' in patch && next.caffeinePerShot != null) {
    next.caffeineBasis = next.portionSize ?? next.served;
    next.fixedCaffeine = next.shots == null ? null : next.shots * next.caffeinePerShot;
  }
  if (next.recipe && next.served > 0) {
    // A recipe describes one cup, even when the entry spans several cups.
    // A manual override may instead have been entered for the full order.
    const cup = next.portionSize ?? next.served;
    const values = drinkNutrition(next.recipe, cup, next.shots, next.sugarSetting, next.milk);
    const perCup = item.portionSize > 0 && item.nutritionBasis > 0 ? item.portionSize / item.nutritionBasis : 1;
    for (const field of item.manualFields ?? []) {
      const value = item.nutrition?.[field];
      values[field] = value == null ? value : value * perCup;
    }
    next.nutrition = values;
    next.nutritionBasis = cup;
  }
  return next;
}

export function servingInput(item, value, preset = false) {
  const served = amount(value);
  const whole = preset || item.consumed === item.served;
  const manual = !item.recipe && (!item.original && !item.presetId && !item.nutritionBasis || item.source === 'manual');
  const patch = {
    served, consumed: whole ? served : item.consumed, portionSize:undefined,
    servingFraction: null,
    nutritionBasis: manual ? served : item.nutritionBasis ?? item.served,
    ...(validAmount(item.fixedCaffeine) ? { caffeineBasis: served } : {}),
  };
  return adjustDrink(item, patch);
}

// A recipe edit can be scoped to one line of a meal. Exact phrases only,
// so a nutrition question or a new ingredient does not count as an edit.
export function recipeChange(text) {
  const option = text.replace(/[。!.]+$/,'').replace(/^(?:哦?对了|其实|说错了|actually)\s*,?\s*/i,'')
    .replace(/^(?:这杯|那杯)?(?:用的是|用的|是|换成|改成|改为|用)?\s*/,'').replace(/的$/,'');
  if (/^(?:燕麦奶|椰奶|椰乳|脱脂奶|全脂奶|牛奶|不加奶|(?:oat|skim|whole|coconut|no) milk)$/i.test(option)) {
    return {milk:inferDrinkMilk(option)};
  }
  if (/^(?:无糖|不加糖|零糖|三分糖|微糖|半糖|五分糖|七分糖|全糖|正常糖|unsweetened|no sugar|half sugar|full sugar)$/i.test(option)) {
    return {sugarSetting:inferDrinkSugar(option)};
  }
  const espresso = option.match(/^(加|多加|再加|少加|减)?([零一二两三四五六0-6])份(?:意式)?浓缩(?:咖啡)?$/)
    ?? option.match(/^(?:(add|remove) )?([0-6]) (?:espresso )?shots?$/i);
  if (!espresso) return null;
  const count = ({零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6})[espresso[2]] ?? Number(espresso[2]);
  return espresso[1] ? {shotDelta:/^(?:少加|减|remove)$/i.test(espresso[1]) ? -count : count} : {shots:count};
}

export function changeRecipe(item, change) {
  if (!change || item.kind !== 'drink' || !item.recipe || item.label) return null;
  if (change.milk && !item.recipe.milk && item.recipe.category !== 'coffee') return null;
  if (change.sugarSetting && !item.recipe.sugarSetting) return null;
  if (change.shots != null || change.shotDelta != null) {
    if (item.caffeinePerShot == null || item.manualFields?.includes('caffeine')) return null;
    const shots = change.shots ?? (item.shots == null ? null : item.shots + change.shotDelta);
    if (!validAmount(shots) || shots > 6) return null;
    return adjustDrink(item,{shots});
  }
  return adjustDrink(item,change);
}

// Only a single focused drink supplies the unit for a bare container size.
// Keep the full serving and the part actually consumed as separate values.
export function drinkCorrection(item, question) {
  if (item.kind !== 'drink') return null;
  const text = question.normalize('NFKC').trim().replace(/[。!.]+$/,'');
  const half = text.match(/^(?:(?:这|一|整)杯(?:是|有)?|容量(?:是|为)?)?\s*(\d+(?:\.\d+)?)\s*(?:mL|毫升)?\s*,?\s*(?:不过|但是|但)?(?:我)?(?:只|就)?喝了(?:一半|半杯)$/i)
    ?? text.match(/^(\d+(?:\.\d+)?)\s*ml[,\s]+(?:but )?(?:i )?(?:only )?(?:drank|had) half(?: of it)?$/i);
  if (half && +half[1] > 0 && +half[1] <= 5000) {
    return { ...servingInput(item,half[1]), consumed:+half[1] / 2 };
  }
  return changeRecipe(item,recipeChange(text));
}

export function editWholeValue(item, key, value) {
  const label = item.label && { ...item.label, values: { ...item.label.values } };
  if (label) delete label.values[key];
  const nutrition = { ...servingNutrition(item), [key]: amount(value) };
  const referenceFields = item.referenceFields?.filter(k => k !== key);
  return {
    ...item, label: label && Object.keys(label.values).length ? label : null,
    nutrition, nutritionBasis: item.served, referenceFields, source:'manual',
    manualFields: [...new Set([...(item.manualFields ?? []), key])],
    ...(key === 'caffeine' ? { fixedCaffeine: null, caffeineBasis: null } : {}),
    ...(item.estimateTier === 'category_estimate' && referenceFields && !referenceFields.length ? { estimateTier: undefined } : {}),
  };
}
