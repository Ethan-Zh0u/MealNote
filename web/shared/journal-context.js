import { amount, amountUnit, fields, intake, nutrients, recordItems, summarize, validAmount } from './nutrition.js';

export const supplementNames = {
  powder: { en: ['Protein powder', 'scoop'], zh: ['蛋白粉', '勺'] },
  creatine: { en: ['Creatine', 'serving'], zh: ['肌酸', '份'] },
  gel: { en: ['Energy gel', 'packet'], zh: ['能量胶', '袋'] },
};

export function supplementItem(kind, count, lang, preset = {}) {
  const [name, unit] = supplementNames[kind][lang];
  const nutrition = Object.fromEntries(fields.map(([key]) => [key, amount(preset.values?.[key])])
    .filter(([, n]) => validAmount(n)));
  return { id: crypto.randomUUID(), name: preset.name?.trim() || name, kind: 'supplement', sportsKind: kind, served: 1,
    consumed: count, unit, nutrition, gramsPerUnit: amount(preset.grams), label: preset.label,
    ...(preset.sources?.length ? { sources: preset.sources, source: 'reference' } : { source: 'manual' }) };
}

export function waterItem(volume, lang) {
  return { id: crypto.randomUUID(), kind: 'water', name: lang === 'zh' ? '白水' : 'Water',
    served: volume, consumed: volume, nutrition: Object.fromEntries(fields.map(([key]) => [key, 0])) };
}

function portion(item) {
  if (item.consumed != null) return `${item.consumed} ${amountUnit(item)}`;
  if (validAmount(item.servingFraction)) return `${item.servingFraction} serving(s), exact size unknown`;
  return 'portion unknown';
}

function hasSupplementNutrition(recipe) {
  return [recipe?.label?.values, recipe?.values].some(values =>
    Object.values(values ?? {}).some(value => validAmount(amount(value))));
}

// The API accepts at most 25 short facts. Totals cover all rows even when the item list is long.
export function dayFacts(records, day, settings = {}) {
  const rows = records.filter(row => row.day === day && !row.pending);
  const total = summarize(rows);
  const facts = [{ id: 'day-totals', text: nutrients.map(([key, , unit]) => {
    const { value, known, total: count } = total[key];
    return `${key}: ${known ? Number(value.toFixed(1)) + ' ' + unit : 'unknown'} (${known}/${count} counted items)`;
  }).join('; ') }];
  const items = rows.flatMap(row => recordItems(row).map(item => {
    const clock = new Date(row.created).toTimeString().slice(0, 5);
    return `${clock} ${item.name || row.name} (${portion(item)})`;
  }));
  // Pack names across facts so large mixed meals do not displace the daily totals.
  const groups = [];
  for (const item of items) {
    const last = groups.length - 1;
    if (last >= 0 && groups[last].length + item.length < 940) groups[last] += '; ' + item;
    else if (groups.length < 6) groups.push(item.slice(0, 940));
    else break;
  }
  facts.push({ id: 'journal-day', text: `Selected journal date: ${day}. Saved entries: ${rows.length}. Items: ${items.length}. Unlogged intake is unknown. Items without amounts may have no nutrient subtotal.` });
  groups.forEach((text, i) => facts.push({ id: `day-foods-${i + 1}`, text }));
  if (settings.waterGoal > 0) facts.push({ id: 'water-goal', text: `User's fluid goal: ${settings.waterGoal} mL` });
  return facts;
}

export function clockFact(now = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return { id: 'device-time', text: `Current device date and time: ${date} ${pad(now.getHours())}:${pad(now.getMinutes())} (${Intl.DateTimeFormat().resolvedOptions().timeZone}).` };
}

export function drinkPreset(item) {
  const served = item.served > 0 ? item.served : null;
  return { ...item, id: crypto.randomUUID(), kind: 'drink', served, consumed: served,
    servingFraction: served == null ? 1 : null };
}

export function applyPortion(item, change) {
  if (change?.kind === 'fraction' && validAmount(change.value) && change.value <= 1) {
    return { ...item, consumed: item.served > 0 ? item.served * change.value : null,
      servingFraction: item.served > 0 ? null : change.value };
  }
  if (change?.kind === 'amount' && change.unit === amountUnit(item) && validAmount(change.value) &&
      (['supplement', 'water'].includes(item.kind) || item.served == null || change.value <= item.served)) {
    return { ...item, consumed: change.value, servingFraction: null,
      ...(item.kind === 'water' ? { served: change.value } : {}) };
  }
  return null;
}

// IDs belong to one request. The model never receives storage keys or chooses a record to save.
export function journalContext({ records, day, settings = {}, current, view, pendingItems = [], draft = false }) {
  const rows = records.filter(row => row.day === day && !row.pending && row.id !== current?.id);
  const facts = dayFacts(rows, day, settings);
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
    if (name && hasSupplementNutrition(recipe)) facts.push({ id: `supplement-preset-${kind}`, text: name });
  }
  if (current?.note?.trim()) facts.push({ id: 'note', text: current.note.slice(0, 600) });
  const currentStatus = !current ? 'Saved items are included in daily totals.'
    : draft ? 'This is an unsaved photo or meal preview, separate from daily totals.'
    : current.pending ? 'This is a pending drink, separate from daily totals until confirmed.'
    : 'This saved entry is shown separately from the subtotal of the other entries.';
  facts.push(clockFact(), { id: 'view', text: `View: ${view}. ${currentStatus} Proposed items are excluded from totals.` });
  const available = [...drafts, ...targets].slice(0, 25 - facts.length);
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
    facts.push({ id, text: `${origin} ${when} ${item.kind} ${item.name}, served ${item.served ?? '?'} ${amountUnit(item)}, consumed ${consumption}${original}. ${evidence}. ${basis}: ${amounts}.${labelEvidence}`.slice(0, 940) });
    byId.set(id, target);
  });
  return { byId, facts };
}

export function estimatedItem(item, sources = []) {
  const estimate = {
    ...item, id: crypto.randomUUID(), consumed: item.consumed ?? item.served ?? null,
    servingFraction: item.consumed == null && item.served == null ? 1 : null,
    source: 'estimate', nutritionBasis: item.served ?? null, sources,
    original: { name: item.name, served: item.served, nutrition: item.nutrition, kind: item.kind },
  };
  if (item.consumed == null && item.servingFraction != null) {
    return applyPortion(estimate, { kind: 'fraction', value: item.servingFraction }) ?? estimate;
  }
  return estimate;
}

export function revisedRecord(record, updated) {
  const previous = recordItems(record);
  const index = previous.findIndex(item => item.id === updated.id);
  if (index === -1) return null;
  const items = previous.map((item, position) => position === index ? updated : item);
  const name = items.length === 1 && record.name === previous[index].name ? updated.name : record.name;
  return {
    ...record, items, revision: crypto.randomUUID(), name,
    portionHistory: [...(record.portionHistory ?? []), {
      when: Date.now(), name: updated.name, amount: updated.consumed, unit: amountUnit(updated), servingFraction: updated.servingFraction,
    }],
  };
}

export async function resolveAction(reply, targets, estimate, settings = {}, lang = 'en') {
  const { change, action } = reply;
  const target = targets.get(change?.id ?? action?.id);
  if (change) {
    const item = target && applyPortion(target.item, change);
    if (!item || target.origin === 'preset') return null;
    return { type: 'update', items: [item], target };
  }
  if (!action || (action.id && !target)) return null;
  if (action.type === 'water' && validAmount(action.ml) && action.ml > 0) {
    return { type: 'log', items: [waterItem(action.ml, lang)] };
  }
  if (action.type === 'supplement' && Object.hasOwn(supplementNames, action.kind) &&
      validAmount(action.count) && action.count > 0 && action.count <= 100) {
    const preset = settings.sports?.[action.kind];
    const product = action.product?.trim();
    const matchesPreset = !product || preset?.name?.trim().toLowerCase() === product.toLowerCase();
    const saved = matchesPreset ? preset : undefined;
    const recipe = hasSupplementNutrition(saved) ? saved : reply.supplementLabel ?? saved;
    const item = supplementItem(action.kind, action.count, lang, { ...recipe, ...(product ? { name: product } : {}) });
    return { type: 'log', items: [item] };
  }
  if (!['log', 'replace', 'preset'].includes(action.type)) return null;
  if (action.type === 'replace' && (!target || target.item.kind !== action.kind || target.origin === 'preset')) return null;
  if (target && action.type !== 'replace') {
    if (action.type === 'preset' && target.item.kind !== 'drink') return null;
    const item = target.item.kind === 'drink' ? drinkPreset(target.item) : target.item;
    const requested = action.type === 'log' && action.portion ? applyPortion(item, action.portion) : item;
    return requested ? { type: action.type, items: [requested] } : null;
  }
  let description = action.description;
  if (action.type === 'replace') {
    const old = target.item;
    if (validAmount(old.served) && old.served > 0) {
      description += lang === 'zh'
        ? `。原记录的整份是 ${old.served} ${amountUnit(old)}，用这份量估算更正后的食物或饮品。`
        : `. Estimate the replacement for the originally recorded full serving of ${old.served} ${amountUnit(old)}.`;
    }
  }
  const result = reply.estimate ?? await estimate(action.kind, description);
  const items = result.items.map(item => estimatedItem(item, item.sources ?? result.sources));
  if (!items.length || (action.type !== 'log' && items.length !== 1)) return null;
  if (action.type === 'replace') {
    const old = target.item;
    let next = items[0];
    const ratio = old.served > 0 && old.consumed != null ? old.consumed / old.served : old.servingFraction;
    const measured = validAmount(old.consumed) && amountUnit(old) === amountUnit(next);
    if (measured && next.served != null && next.served < old.consumed) next = { ...next, served: null };
    const revised = measured ? applyPortion(next, { kind: 'amount', value: old.consumed, unit: amountUnit(old) }) :
      ratio != null ? applyPortion(next, { kind: 'fraction', value: ratio }) :
        { ...next, consumed: null, servingFraction: null };
    if (!revised) return null;
    return { type: 'update', items: [{ ...revised, id: old.id, original: old.original ?? next.original }], target, uncertainties: result.uncertainties };
  }
  return { type: action.type, items, uncertainties: result.uncertainties };
}
