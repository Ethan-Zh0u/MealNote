import { buildCategoryDrinkEstimate } from './drink.js';
import { countedFood, hasExplicitPortion } from './portion-text.js';
import { amount, amountUnit, fields, intake, nutrients, recordItems, roundAmount, summarize, validAmount } from './nutrition.js';

export const supplementNames = {
  powder: { en: ['Protein powder', 'scoop'], zh: ['蛋白粉', '勺'] },
  creatine: { en: ['Creatine', 'serving'], zh: ['肌酸', '份'] },
  gel: { en: ['Energy gel', 'packet'], zh: ['能量胶', '袋'] },
};

// Standard unflavored whey reference per 100 g dry powder for optional user fallback.
export const genericWheyPer100g = { kcal: 400, protein: 78, carbs: 8, fat: 6, sugar: 4, sodium: 200 };

export function supplementItem(kind, count, lang, preset = {}, options = {}) {
  const [name, defaultUnit] = supplementNames[kind][lang];
  const explicitGrams = validAmount(options.grams) && options.grams > 0 ? roundAmount(options.grams) : null;

  // Creatine logged directly in grams (e.g., "5g creatine")
  if (kind === 'creatine' && explicitGrams != null && !(validAmount(count) && count > 0)) {
    const presetGrams = amount(preset.grams);
    const presetCreatine = amount(preset.values?.creatine);
    const creatineAmount = validAmount(presetGrams) && presetGrams > 0 && validAmount(presetCreatine)
      ? roundAmount(presetCreatine * explicitGrams / presetGrams)
      : explicitGrams;
    const nutrition = Object.fromEntries(fields.map(([key]) => [key, key === 'creatine' ? creatineAmount : 0]));
    return {
      id: crypto.randomUUID(),
      name: preset.name?.trim() || name,
      kind: 'supplement',
      sportsKind: kind,
      served: explicitGrams,
      consumed: explicitGrams,
      unit: 'g',
      nutrition,
      nutritionBasis: explicitGrams,
      gramsPerUnit: 1,
      label: preset.label,
      ...(preset.sources?.length ? { sources: preset.sources, source: 'reference' } : { source: 'manual' }),
    };
  }

  // Protein powder or gel logged in grams (e.g., "45g protein powder")
  if (explicitGrams != null && !(validAmount(count) && count > 0)) {
    const presetGrams = amount(preset.grams);
    if (validAmount(presetGrams) && presetGrams > 0 && hasSupplementNutrition(preset)) {
      const convertedCount = roundAmount(explicitGrams / presetGrams);
      return supplementItem(kind, convertedCount, lang, preset);
    }
    if (preset.label?.basis === 'g' && Object.values(preset.label.values ?? {}).some(v => validAmount(amount(v)))) {
      return {
        id: crypto.randomUUID(),
        name: preset.name?.trim() || name,
        kind: 'supplement',
        sportsKind: kind,
        served: explicitGrams,
        consumed: explicitGrams,
        unit: 'g',
        nutrition: {},
        gramsPerUnit: 1,
        label: preset.label,
        ...(preset.sources?.length ? { sources: preset.sources, source: 'reference' } : { source: 'manual' }),
      };
    }
    const nutrition = kind === 'powder' && options.useGenericFallback
      ? Object.fromEntries(Object.entries(genericWheyPer100g).map(([k, v]) => [k, roundAmount(v * explicitGrams / 100)]))
      : {};
    return {
      id: crypto.randomUUID(),
      name: preset.name?.trim() || name,
      kind: 'supplement',
      sportsKind: kind,
      served: explicitGrams,
      consumed: explicitGrams,
      unit: 'g',
      nutrition,
      nutritionBasis: explicitGrams,
      gramsPerUnit: 1,
      label: preset.label,
      ...(options.useGenericFallback && kind === 'powder' ? {
        source: 'estimate',
        estimateTier: 'category_estimate',
        fallbackLabel: lang === 'zh' ? '常规乳清蛋白参考（每 100 g 约 78 g 蛋白）' : 'Standard whey reference (~78 g protein / 100 g)',
      } : { source: 'manual' }),
    };
  }

  const nutrition = Object.fromEntries(fields.map(([key]) => [key, amount(preset.values?.[key])])
    .filter(([, n]) => validAmount(n)));
  return {
    id: crypto.randomUUID(),
    name: preset.name?.trim() || name,
    kind: 'supplement',
    sportsKind: kind,
    served: 1,
    consumed: roundAmount(count),
    unit: defaultUnit,
    nutrition,
    gramsPerUnit: amount(preset.grams),
    label: preset.label,
    ...(preset.sources?.length ? { sources: preset.sources, source: 'reference' } : { source: 'manual' }),
  };
}

export function waterItem(volume, lang) {
  const clean = roundAmount(volume);
  return {
    id: crypto.randomUUID(),
    kind: 'water',
    name: lang === 'zh' ? '白水' : 'Water',
    served: clean,
    consumed: clean,
    nutrition: Object.fromEntries(fields.map(([key]) => [key, 0])),
  };
}

function portion(item) {
  if (item.consumed != null) return `${roundAmount(item.consumed)} ${amountUnit(item)}`;
  if (validAmount(item.servingFraction)) return `${roundAmount(item.servingFraction)} serving(s), exact size unknown`;
  return 'portion unknown';
}

function hasSupplementNutrition(recipe) {
  return [recipe?.label?.values, recipe?.values].some(values =>
    Object.values(values ?? {}).some(value => validAmount(amount(value))));
}

function plainWaterVolume(rows) {
  return rows.filter(row => !row.pending).flatMap(recordItems)
    .filter(item => item.kind === 'water' && validAmount(item.consumed))
    .reduce((sum, item) => sum + item.consumed, 0);
}

function compactDaySummary(records, targetDay) {
  const rows = records.filter(row => row.day === targetDay && !row.pending);
  if (!rows.length) return `${targetDay}: 0 entries`;
  const total = summarize(rows);
  const parts = [];
  if (total.kcal.known) parts.push(`${Number(total.kcal.value.toFixed(0))} kcal`);
  if (total.protein.known) parts.push(`protein ${Number(total.protein.value.toFixed(1))} g`);
  if (total.caffeine.known && total.caffeine.value > 0) parts.push(`caffeine ${Number(total.caffeine.value.toFixed(0))} mg`);
  if (total.fluid.known && total.fluid.value > 0) {
    const water = plainWaterVolume(rows);
    parts.push(`fluid ${Number(total.fluid.value.toFixed(0))} mL (plain water ${Number(water.toFixed(0))} mL)`);
  }
  return `${targetDay}: ${parts.length ? parts.join(', ') : 'entries without nutrition totals'} (${rows.length} entries)`;
}

export function recentDaysSummary(allRecords, anchorDay, days = 7) {
  if (!Array.isArray(allRecords) || !/^\d{4}-\d{2}-\d{2}$/.test(anchorDay ?? '')) return '';
  const anchor = new Date(`${anchorDay}T12:00:00`);
  const entries = [];
  for (let offset = 0; offset < days; offset++) {
    const date = new Date(anchor);
    date.setDate(anchor.getDate() - offset);
    const key = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
    const rows = allRecords.filter(row => row.day === key && !row.pending);
    if (!rows.length) continue;
    entries.push(compactDaySummary(rows, key));
  }
  if (!entries.length) return `Recent ${days}-day summary ending ${anchorDay}: no saved entries.`;
  return `Recent ${days}-day summary ending ${anchorDay} (${entries.length}/${days} days logged; unlogged days have no records): ${entries.join('; ')}.`.slice(0, 940);
}

// The API accepts at most 25 short facts. Totals cover all rows even when the item list is long.
export function dayFacts(records, day, settings = {}) {
  const rows = records.filter(row => row.day === day && !row.pending);
  const total = summarize(rows);
  const waterMl = plainWaterVolume(rows);
  const facts = [{
    id: 'day-totals',
    text: nutrients.map(([key, , unit]) => {
      const { value, known, total: count } = total[key];
      const extra = key === 'fluid' && known ? `, plain water ${Number(waterMl.toFixed(0))} mL` : '';
      return `${key}: ${known ? Number(value.toFixed(1)) + ' ' + unit : 'unknown'} (${known}/${count} counted items${extra})`;
    }).join('; '),
  }];
  const items = rows.flatMap(row => recordItems(row).map(item => {
    const clock = new Date(row.created).toTimeString().slice(0, 5);
    return `${clock} ${item.name || row.name} (${portion(item)})`;
  }));
  // Pack names across facts so large mixed meals do not displace the daily totals.
  const groups = [];
  for (const item of items) {
    const last = groups.length - 1;
    if (last >= 0 && groups[last].length + item.length < 940) groups[last] += '; ' + item;
    else if (groups.length < 5) groups.push(item.slice(0, 940));
    else break;
  }
  facts.push({ id: 'journal-day', text: `Selected journal date: ${day}. Saved entries: ${rows.length}. Items: ${items.length}. Unlogged intake is unknown. Items without amounts may have no nutrient subtotal.` });
  groups.forEach((text, i) => facts.push({ id: `day-foods-${i + 1}`, text }));
  if (validAmount(settings.weight) && settings.weight > 0) {
    facts.push({ id: 'user-weight', text: `User body weight: ${settings.weight} kg.` });
  }
  if (settings.waterGoal > 0) {
    facts.push({
      id: 'water-goal',
      text: `Daily hydration target (reference minimum, primarily plain water): ${settings.waterGoal} mL. This is a hydration target to reach, not a safety upper limit for soda, coffee, or sweet drinks.`,
    });
  }
  return facts;
}

export function clockFact(now = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return { id: 'device-time', text: `Current device date and time: ${date} ${pad(now.getHours())}:${pad(now.getMinutes())} (${Intl.DateTimeFormat().resolvedOptions().timeZone}).` };
}

export function drinkPreset(item) {
  const served = item.served > 0 ? roundAmount(item.served) : null;
  return {
    ...item,
    id: crypto.randomUUID(),
    kind: 'drink',
    served,
    consumed: served,
    servingFraction: served == null ? 1 : null,
  };
}

export function applyPortion(item, change) {
  if (change?.kind === 'count' && ['food', 'drink'].includes(item.kind) && ['g', 'mL'].includes(amountUnit(item))) {
    const old = countedFood(item.name);
    if (!old?.name || !(item.served > 0) || !Number.isInteger(change.value) || change.value < 1 || change.value > 99) return null;
    const serving = roundAmount(item.served * change.value / old.count);
    if (!validAmount(serving) || serving <= 0 || serving > 5000) return null;
    return {
      ...scaleServingTo(item, serving),
      ...(validAmount(item.fixedCaffeine) ? { fixedCaffeine: roundAmount(item.fixedCaffeine * change.value / old.count) } : {}),
      name: `${old.name}（${change.value} ${old.unit}）`,
      consumed: serving,
      servingFraction: null,
    };
  }
  if (change?.kind === 'fraction' && validAmount(change.value) && change.value <= 10) {
    const consumed = item.served > 0 ? roundAmount(item.served * change.value) : null;
    const nextServed = item.served > 0 && consumed != null && consumed > item.served ? consumed : item.served;
    return {
      ...item,
      served: nextServed,
      consumed,
      servingFraction: item.served > 0 ? null : roundAmount(change.value),
      nutritionBasis: item.nutritionBasis ?? item.served,
    };
  }
  if (change?.kind === 'amount' && change.unit === amountUnit(item) && validAmount(change.value)) {
    const value = roundAmount(change.value);
    const explicitServed = validAmount(change.served) && change.served > 0 ? roundAmount(change.served) : null;
    const nextServed = item.kind === 'water'
      ? value
      : explicitServed != null
        ? Math.max(explicitServed, value)
        : (item.served != null && value > item.served ? value : item.served);
    return {
      ...item,
      served: nextServed,
      consumed: value,
      servingFraction: null,
      nutritionBasis: item.nutritionBasis ?? item.served,
    };
  }
  return null;
}

export function applyLabelUpdate(item, update) {
  if (!item || !update || !['g', 'mL'].includes(update.basis)) return null;
  const cleaned = Object.fromEntries(
    fields.map(([key]) => [key, amount(update.values?.[key])])
      .filter(([, n]) => validAmount(n)),
  );
  if (!Object.keys(cleaned).length) return null;
  let next = {
    ...item,
    label: { basis: update.basis, values: cleaned },
    source: 'label',
  };
  if (validAmount(update.served) && update.served > 0) {
    next.served = roundAmount(update.served);
  }
  if (validAmount(update.consumed)) {
    const val = roundAmount(update.consumed);
    next.consumed = val;
    next.servingFraction = null;
    if (next.served != null && val > next.served) next.served = val;
  } else if (validAmount(update.servingFraction) && update.servingFraction <= 1) {
    next = applyPortion(next, { kind: 'fraction', value: update.servingFraction }) ?? next;
  }
  return next;
}

// IDs belong to one request. The model never receives storage keys or chooses a record to save.
export function journalContext({
  records,
  allRecords,
  day,
  todayDay,
  settings = {},
  current,
  view,
  pendingItems = [],
  draft = false,
}) {
  const rows = records.filter(row => row.day === day && !row.pending && row.id !== current?.id);
  const facts = dayFacts(rows, day, settings);
  const journalDayFact = facts.find(fact => fact.id === 'journal-day');
  const isHistorical = Boolean(todayDay && todayDay !== day);
  if (isHistorical && journalDayFact) {
    journalDayFact.text = `Selected journal date: ${day} (historical date; today is ${todayDay}). Saved entries on ${day}: ${rows.length}. Do not apply ${day}'s fluid/calorie totals as today's active limit.`;
  }
  if (isHistorical && Array.isArray(allRecords)) {
    facts.push({ id: 'today-totals', text: `Actual today (${todayDay}) recorded summary: ${compactDaySummary(allRecords, todayDay)}.` });
  }
  if (!current && Array.isArray(allRecords) && allRecords.length) {
    const anchor = todayDay || day;
    const summaryText = recentDaysSummary(allRecords, anchor, 7);
    if (summaryText) facts.push({ id: 'recent-7d', text: summaryText });
  }

  const selected = current ? [current] : rows;
  const targets = [];
  for (const row of selected) {
    for (const item of recordItems(row)) {
      targets.push({ row, item, origin: current ? 'current' : 'saved' });
    }
  }
  const drafts = pendingItems.map(item => ({ item, origin: 'proposal' }));
  const tags = (settings.tags ?? []).slice(0, 6);
  if (tags.length) facts.push({ id: 'shortcuts', text: tags.map((tag, i) => `preset-${i + 1}: ${tag.name}`).join('; ').slice(0, 940) });
  for (const kind of Object.keys(supplementNames)) {
    const recipe = settings.sports?.[kind];
    const name = typeof recipe?.name === 'string' ? recipe.name.trim().slice(0, 100) : '';
    const gramsNote = validAmount(amount(recipe?.grams)) && amount(recipe?.grams) > 0 ? ` (${amount(recipe.grams)} g/unit)` : '';
    if (name && hasSupplementNutrition(recipe)) facts.push({ id: `supplement-preset-${kind}`, text: `${name}${gramsNote}` });
    else if (gramsNote && hasSupplementNutrition(recipe)) facts.push({ id: `supplement-preset-${kind}`, text: `${supplementNames[kind].en[0]}${gramsNote}` });
  }
  if (current?.note?.trim()) facts.push({ id: 'note', text: current.note.slice(0, 600) });
  const focusNote = current
    ? `Focused entry: "${current.name}". Unqualified questions or quantities (e.g., "1 litre", "daily", "before bed", "this meal") refer to this focused entry, not plain water.`
    : '';
  const currentStatus = !current ? 'Saved items are included in daily totals.'
    : draft ? 'This is an unsaved photo or meal preview, separate from daily totals.'
      : current.pending ? 'This is a pending drink, separate from daily totals until confirmed.'
        : 'This saved entry is shown separately from the subtotal of the other entries.';
  facts.push(clockFact(), { id: 'view', text: `View: ${view}. ${currentStatus} ${focusNote} Proposed items are excluded from totals.`.trim().slice(0, 940) });
  const available = [...drafts, ...targets].slice(0, Math.max(0, 25 - facts.length));
  const byId = new Map(tags.map((item, i) => [`preset-${i + 1}`, { item, origin: 'preset' }]));
  available.forEach((target, i) => {
    const id = `item-${i + 1}`;
    const { item, origin, row } = target;
    const pending = row?.pending === true;
    const values = pending
      ? intake({ ...item, consumed: item.served ?? null, servingFraction: item.served == null ? 1 : null })
      : intake(item);
    const amounts = nutrients.filter(([key]) => values[key] != null)
      .map(([key, , unit]) => `${key} ${Number(values[key].toFixed(1))} ${unit}`).join(', ');
    const missingKeys = item.kind === 'drink'
      ? ['kcal', 'sugar', 'caffeine'].filter(k => values[k] == null)
      : item.kind === 'food'
        ? ['kcal', 'protein'].filter(k => values[k] == null)
        : [];
    const missingNote = missingKeys.length ? ` Missing fields: ${missingKeys.join(', ')}.` : '';
    const when = row ? new Date(row.created).toTimeString().slice(0, 5) : '';
    const original = item.original?.served != null ? `, original estimate ${item.original.served} ${amountUnit(item)}` : '';
    const label = item.label;
    const labelValues = fields.filter(([key]) => validAmount(label?.values?.[key]))
      .map(([key, , unit]) => `${key} ${label.values[key]} ${unit}`).join(', ');
    const evidence = item.source === 'estimate' ? 'AI estimate' : item.source ?? 'journal';
    const labelEvidence = labelValues && ['g', 'mL'].includes(label.basis)
      ? ` Label on this entry per 100 ${label.basis}: ${labelValues}.`
      : '';
    const consumption = pending ? 'not confirmed' : portion(item);
    const basis = pending ? 'Whole-serving nutrients' : 'Consumed nutrients';
    facts.push({ id, text: `${origin} ${when} ${item.kind} ${item.name}, served ${item.served ?? '?'} ${amountUnit(item)}, consumed ${consumption}${original}. ${evidence}. ${basis}: ${amounts}.${missingNote}${labelEvidence}`.slice(0, 940) });
    byId.set(id, target);
  });
  return { byId, facts };
}

export function estimatedItem(item, sources = []) {
  const estimate = {
    ...item,
    id: crypto.randomUUID(),
    consumed: item.consumed ?? item.served ?? null,
    servingFraction: item.consumed == null && item.served == null ? 1 : null,
    source: item.source ?? 'estimate',
    nutritionBasis: item.served ?? null,
    sources: item.sources ?? sources,
    original: { name: item.name, served: item.served, nutrition: item.nutrition, kind: item.kind },
  };
  if (item.consumed == null && item.servingFraction != null) {
    return applyPortion(estimate, { kind: 'fraction', value: item.servingFraction }) ?? estimate;
  }
  return estimate;
}

export function mealName(items, { lang, previous, title = previous?.name } = {}) {
  const join = (list, separator) => list.map(item => item.name).join(separator).slice(0, 100);
  if (title) {
    if (title !== previous?.name || !items.length) return title;
    const before = recordItems(previous);
    // Older appends left the auto-title one item behind. Recognize it on the next edit.
    const last = before.at(-1).name;
    const loggedLast = previous.conversation?.some(turn => turn.isActionLog &&
      (turn.answer === `已将${last}加入这餐。` || turn.answer === `Added ${last} to this meal.`));
    const separator = ['、', ', '].find(value => join(before, value) === title ||
      (loggedLast && join(before.slice(0, -1), value) === title));
    if (!separator) return title;
    if (before.length > 1) return join(items, separator);
  }
  return join(items, lang === 'zh' ? '、' : ', ');
}

export function revisedRecord(record, updated) {
  const previous = recordItems(record);
  const index = previous.findIndex(item => item.id === updated.id);
  if (index === -1) return null;
  const items = previous.map((item, position) => position === index ? updated : item);
  return {
    ...record,
    items,
    revision: crypto.randomUUID(),
    name: mealName(items, { previous: record }),
    portionHistory: [...(record.portionHistory ?? []), {
      when: Date.now(),
      name: updated.name,
      amount: updated.consumed,
      unit: amountUnit(updated),
      servingFraction: updated.servingFraction,
    }],
  };
}

function scaleServingTo(item, targetServed) {
  if (!validAmount(targetServed) || targetServed <= 0) return item;
  const currentServed = validAmount(item.nutritionBasis) && item.nutritionBasis > 0
    ? item.nutritionBasis
    : (validAmount(item.served) && item.served > 0 ? item.served : null);
  const roundedTarget = roundAmount(targetServed);
  if (!currentServed || currentServed === roundedTarget) {
    return {
      ...item,
      served: roundedTarget,
      nutritionBasis: roundedTarget,
      ...(item.volumeEstimated ? { volumeEstimated: false } : {}),
    };
  }
  const scale = roundedTarget / currentServed;
  const nutrition = Object.fromEntries(
    Object.entries(item.nutrition ?? {}).map(([key, value]) => [
      key,
      validAmount(value) ? roundAmount(value * scale) : value,
    ]),
  );
  return {
    ...item,
    served: roundedTarget,
    nutrition,
    nutritionBasis: roundedTarget,
    ...(item.volumeEstimated ? { volumeEstimated: false } : {}),
  };
}

const defaultVolumeUncertainty = /未说明容量|未标注净液量|默认估算|按常见.*(?:罐装|瓶装|杯型)|assumed\s+\d+\s*mL|default(?:ed)?\s+to\s+\d+\s*mL/i;

export async function resolveAction(reply, targets, estimate, settings = {}, lang = 'en') {
  if (!reply || typeof reply !== 'object') return null;
  const { change, action, labelUpdate, removeItem, deleteEntry } = reply;

  if (deleteEntry) {
    const target = deleteEntry.id ? targets.get(deleteEntry.id) : [...targets.values()].find(t => t.origin === 'current');
    if (!target || target.origin === 'preset') return null;
    return { type: 'delete_entry', items: [target.item], target };
  }

  if (removeItem?.id) {
    const target = targets.get(removeItem.id);
    if (!target || target.origin === 'preset') return null;
    return { type: 'remove_item', items: [target.item], target };
  }

  if (labelUpdate?.id) {
    const target = targets.get(labelUpdate.id);
    const updated = target && target.origin !== 'preset' ? applyLabelUpdate(target.item, labelUpdate) : null;
    if (!updated) return null;
    return { type: 'update', items: [updated], target, before: target.item };
  }

  const target = targets.get(change?.id ?? action?.id);
  if (change) {
    const item = target && applyPortion(target.item, change);
    if (!item || target.origin === 'preset') return null;
    // Pending drink with 0 consumed ("I poured it all out") routes cleanly to delete confirmation.
    if (target.row?.pending && item.consumed === 0) {
      return { type: 'delete_entry', items: [target.item], target };
    }
    return { type: 'update', items: [item], target, before: target.item };
  }

  if (!action || (action.id && !target)) return null;

  if (action.type === 'water' && validAmount(action.ml) && action.ml > 0) {
    return { type: 'log', items: [waterItem(action.ml, lang)] };
  }

  if (action.type === 'supplement' && Object.hasOwn(supplementNames, action.kind)) {
    const hasCount = validAmount(action.count) && action.count > 0 && action.count <= 100;
    const hasGrams = validAmount(action.grams) && action.grams > 0 && action.grams <= 5000;
    if (!hasCount && !hasGrams) return null;
    const preset = settings.sports?.[action.kind];
    const product = action.product?.trim();
    const matchesPreset = !product || preset?.name?.trim().toLowerCase() === product.toLowerCase();
    const saved = matchesPreset ? preset : undefined;
    const recipe = hasSupplementNutrition(saved) ? saved : reply.supplementLabel ?? saved;
    const item = supplementItem(
      action.kind,
      hasCount ? action.count : null,
      lang,
      { ...recipe, ...(product ? { name: product } : {}) },
      { grams: hasGrams ? action.grams : null, useGenericFallback: Boolean(action.useGenericFallback) },
    );
    return { type: 'log', items: [item] };
  }

  if (!['log', 'replace', 'preset', 'append'].includes(action.type)) return null;
  if (action.type === 'replace' && (!target || target.item.kind !== action.kind || target.origin === 'preset')) return null;

  if (target && !['replace', 'append'].includes(action.type)) {
    if (action.type === 'preset' && target.item.kind !== 'drink') return null;
    const item = target.item.kind === 'drink' ? drinkPreset(target.item) : target.item;
    const requested = action.type === 'log' && action.portion ? applyPortion(item, action.portion) : item;
    return requested ? { type: action.type, items: [requested] } : null;
  }

  let description = action.description;
  const userGavePortion = Boolean(action.portion) || hasExplicitPortion(description, action.kind);
  if (action.type === 'replace') {
    const old = target.item;
    if (!userGavePortion && validAmount(old.served) && old.served > 0) {
      description += lang === 'zh'
        ? `。原记录的整份是 ${old.served} ${amountUnit(old)}，用这份量估算更正后的食物或饮品。`
        : `. Estimate the replacement for the originally recorded full serving of ${old.served} ${amountUnit(old)}.`;
    }
  }

  const result = reply.estimate ?? await estimate(action.kind, description);
  let items = (result?.items ?? []).map(item => estimatedItem(item, item.sources ?? result.sources));

  // Category fallback for drink replacement if upstream estimate returned blank nutrition.
  if (action.type === 'replace' && action.kind === 'drink' && items.length === 1) {
    const first = items[0];
    const hasAnyNutrition = Object.values(first.nutrition ?? {}).some(validAmount);
    if (!hasAnyNutrition) {
      const fallback = buildCategoryDrinkEstimate({
        name: first.name,
        text: description,
        volume: first.served ?? (!userGavePortion ? target.item.served : null),
        consumed: first.consumed,
        servingFraction: first.servingFraction,
      }, lang);
      if (fallback) {
        items = [estimatedItem(fallback, [])];
      }
    }
  }

  if (!items.length || (!['log', 'append'].includes(action.type) && items.length !== 1)) return null;

  if (action.type === 'replace') {
    const old = target.item;
    let next = items[0];
    let revised = next;
    let uncertainties = result.uncertainties;
    const sameUnit = amountUnit(old) === amountUnit(next);
    const keepOldServing = !userGavePortion && sameUnit && validAmount(old.served) && old.served > 0;
    if (keepOldServing && next.served !== old.served) {
      next = scaleServingTo(next, old.served);
      if (Array.isArray(uncertainties)) {
        uncertainties = uncertainties.filter(note => !defaultVolumeUncertainty.test(String(note ?? '')));
      }
    }
    if (action.portion) {
      revised = applyPortion(next, action.portion) ?? next;
    } else if (userGavePortion && (validAmount(next.consumed) || validAmount(next.servingFraction))) {
      // User explicitly provided a new size/portion in the replacement request; honor it.
      revised = next;
    } else {
      const ratio = old.served > 0 && old.consumed != null ? old.consumed / old.served : old.servingFraction;
      const measured = validAmount(old.consumed) && sameUnit;
      if (measured && next.served != null && next.served < old.consumed) next = { ...next, served: old.consumed };
      revised = measured
        ? applyPortion(next, { kind: 'amount', value: old.consumed, unit: amountUnit(old) })
        : ratio != null
          ? applyPortion(next, { kind: 'fraction', value: ratio })
          : { ...next, consumed: null, servingFraction: null };
    }
    if (!revised) return null;
    return {
      type: 'update',
      items: [{ ...revised, id: old.id, original: old.original ?? next.original }],
      target,
      before: old,
      uncertainties,
    };
  }

  return { type: action.type, items, uncertainties: result.uncertainties };
}

export async function resolveOperations(reply, targets, estimate, settings = {}, lang = 'en') {
  if (Array.isArray(reply?.operations) && reply.operations.length > 0) {
    const list = [];
    for (const op of reply.operations.slice(0, 4)) {
      const resolved = await resolveAction(op, targets, estimate, settings, lang);
      if (resolved) list.push(resolved);
    }
    return list;
  }
  const single = await resolveAction(reply, targets, estimate, settings, lang);
  return single ? [single] : [];
}
