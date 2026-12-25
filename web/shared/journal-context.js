import { resumeMix } from './action-plan.js';
import { isNamed } from './catalog-names.js';
import { inPeriod, periodName, readScope, validJournalDay } from './journal-date.js';
import { buildCategoryDrinkEstimate } from './drink.js';
import { countedFood, foodCountName, hasExplicitPortion } from './portion-text.js';
import { amount, amountUnit, fields, intake, nutrients, plausibleItem, recordItems, roundAmount, summarize, validAmount } from './nutrition.js';

import { supplementTypes as supplementNames, supplementItem, changeUnitWeight, withUnitValues, detectSupplement, recipesFor, findRecipe, productKey } from './supplements.js';
export { supplementNames, supplementItem };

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

// Never add an edited drink on top of its original. Use the same projected
// meal for deterministic answers, model evidence, and the current review.
export function projectEdit(saved,changes) {
  const items = recordItems(saved);
  if (!changes?.length || !changes.every(next=>items.some(old=>old.id===next.id))) return null;
  return {...saved,items:items.map(old=>changes.find(next=>next.id===old.id) ?? old)};
}

function editEvidence(preview, current, rows, day, changes) {
  if (preview?.type!=='update' || !changes.length) return null;
  const target = preview.target?.row ?? current;
  const saved = current ?? rows.find(row=>row.id===target?.id);
  if (!saved || saved.pending || saved.day!==day || target?.revision!==saved.revision) return null;
  const proposed = projectEdit(saved,changes);
  if (!proposed) return null;
  const before = current ? [...rows,current] : rows;
  const after = before.map(row=>row.id===saved.id ? proposed : row);
  const diff = changes.map(next=>{
    const old = recordItems(saved).find(i=>i.id===next.id);
    return old.name+' '+portion(old)+' -> '+next.name+' '+portion(next);
  }).join(', ').slice(0,330);
  const when = periodName(saved.period) ?? (saved.created ? new Date(saved.created).toTimeString().slice(0,5) : '');
  const text = 'A specific '+day+' '+when+' entry is selected. Pending replacement (not saved): '+diff+
    '. Saved day: '+compactDaySummary(before,day)+'. If confirmed instead: '+compactDaySummary(after,day)+'.';
  return {id:'review-impact',text:text.slice(0,940)};
}

function plainWaterVolume(rows) {
  return rows.filter(row => !row.pending).flatMap(recordItems)
    .filter(item => item.kind === 'water' && validAmount(item.consumed))
    .reduce((sum, item) => sum + item.consumed, 0);
}

function compactDaySummary(records, targetDay, columns = false) {
  const rows = records.filter(row => row.day === targetDay && !row.pending);
  if (!rows.length) return `${targetDay}: 0 entries`;
  const total = summarize(rows);
  if (columns) {
    const value = metric => !metric.known ? '?' : roundAmount(metric.value) +
      (metric.known < metric.total ? '[' + metric.known + '/' + metric.total + ']' : '');
    return [targetDay, value(total.kcal), value(total.protein), value(total.caffeine),
      value(total.fluid), roundAmount(plainWaterVolume(rows))].join(' ');
  }
  const parts = [];
  const coverage = metric => metric.known < metric.total ? ' [' + metric.known + '/' + metric.total + ' known]' : '';
  if (total.kcal.known) parts.push(roundAmount(total.kcal.value) + ' kcal' + coverage(total.kcal));
  if (total.protein.known) parts.push('protein ' + roundAmount(total.protein.value) + ' g' + coverage(total.protein));
  if (total.caffeine.known && total.caffeine.value > 0) parts.push('caffeine ' + roundAmount(total.caffeine.value) + ' mg' + coverage(total.caffeine));
  if (total.fluid.known && total.fluid.value > 0) {
    const water = plainWaterVolume(rows);
    parts.push('fluid ' + roundAmount(total.fluid.value) + ' mL' + coverage(total.fluid) + ' (plain water ' + roundAmount(water) + ' mL)');
  }
  return `${targetDay}: ${parts.length ? parts.join(', ') : 'entries without nutrition totals'} (${rows.length} ${rows.length === 1 ? 'entry' : 'entries'})`;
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
    entries.push({rows,key});
  }
  if (!entries.length) return `Recent ${days}-day summary ending ${anchorDay}: no saved entries.`;
  const title = 'Recent ' + days + '-day summary ending ' + anchorDay + ' (' + entries.length + '/' + days + ' days logged)';
  const describe = columns => entries.map(({rows,key}) => compactDaySummary(rows,key,columns)).join('; ') + '.';
  const full = title + ': ' + describe(false);
  if (full.length <= 940) return full;
  // Use one column heading for dense weeks, never slice off a date or the
  // coverage of a partial total. A missing measurement stays unknown.
  return title + ': date, kcal, protein g, caffeine mg, fluid mL, plain water mL [known/total], ? unknown. ' + describe(true);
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
      const extra = key === 'fluid' && known ? `, plain water ${roundAmount(waterMl)} mL` : '';
      return `${key}: ${known ? roundAmount(value) + ' ' + unit : 'unknown'} (${known}/${count} counted items${extra})`;
    }).join('; '),
  }];
  const items = rows.flatMap(row => recordItems(row).map(item => {
    const clock = periodName(row.period) ?? new Date(row.created).toTimeString().slice(0, 5);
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
  if (validAmount(settings.kcalGoal) && settings.kcalGoal > 0) {
    facts.push({ id: 'kcal-goal', text: `Daily calorie target: ${settings.kcalGoal} kcal.` });
  }
  if (validAmount(settings.proteinGoal) && settings.proteinGoal > 0) {
    facts.push({ id: 'protein-goal', text: `Daily protein target: ${settings.proteinGoal} g.` });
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
  const size = item.portionSize ?? item.served;
  const served = size > 0 ? roundAmount(size) : null;
  return {
    ...item,
    id: crypto.randomUUID(),
    kind: 'drink',
    served,
    consumed: served,
    servingFraction: served == null ? 1 : null,
  };
}

export function mealPreset(items, name, lang = 'en') {
  const cleaned = (items ?? []).filter(item => item && item.kind !== 'water').map(item => ({
    ...item,
    id: crypto.randomUUID(),
  }));
  const title = (name?.trim() || mealName(cleaned, { lang })).slice(0, 100);
  return {
    id: crypto.randomUUID(),
    name: title,
    items: cleaned,
    updatedAt: Date.now(),
  };
}

export function applyPortion(item, change) {
  if (item.kind === 'supplement' && item.unit !== 'g' && change) {
    item = { ...item, measuredGrams:change.kind === 'amount' && change.unit === 'g' ? change.value : undefined };
  }
  if (item.kind === 'supplement' && change?.kind === 'amount' && change.unit === 'g' && item.unit !== 'g') {
    if (!(item.gramsPerUnit > 0) || !validAmount(change.value) || change.value > 500) return null;
    change = { ...change, unit: item.unit, value: change.value / item.gramsPerUnit, served: undefined };
  }
  if (change?.kind === 'amount' && change.value > (['g', 'mL'].includes(change.unit) ? 5000 : 20)) return null;
  if (validAmount(item.fixedCaffeine) && !item.caffeineBasis && change?.kind !== 'count') {
    item = { ...item, caffeineBasis: item.served };
  }
  if (change?.kind === 'count' && ['food', 'drink'].includes(item.kind) && ['g', 'mL'].includes(amountUnit(item))) {
    const old = countedFood(item.name);
    if (!(item.served > 0) || !validAmount(change.value) || !Number.isInteger(change.value*2) || change.value < .5 || change.value > 99) return null;
    if (!old?.name) {
      // Catalogue counts are stored as a reference weight, not in the name.
      const reference = item.kind === 'drink' ? item.recipe?.served : item.gramsPerPortion;
      if (!item.presetId || !(reference > 0) || (item.portionSize ?? item.served) !== reference) return null;
      return applyPortion(item, {kind:'fraction', value:change.value});
    }
    const serving = roundAmount(item.served * change.value / old.count);
    if (!validAmount(serving) || serving <= 0 || serving > 5000) return null;
    return {
      ...scaleServingTo(item, serving),
      ...(validAmount(item.fixedCaffeine) ? { fixedCaffeine: roundAmount(item.fixedCaffeine * change.value / old.count) } : {}),
      name: foodCountName(old.name,change.value,old.unit),
      consumed: serving,
      servingFraction: null,
    };
  }
  if (change?.kind === 'fraction' && validAmount(change.value) && change.value <= 10) {
    const size = item.portionSize ?? item.served;
    const consumed = size > 0 ? roundAmount(size * change.value) : null;
    const nextServed = size > 0 && consumed > size ? consumed : size;
    if (nextServed > 5000) return null;
    return {
      ...item,
      ...(size > 0 && nextServed > size ? { portionSize: size } : {}),
      served: item.kind === 'supplement' && item.unit !== 'g' ? 1 : nextServed,
      consumed,
      servingFraction: size > 0 ? null : roundAmount(change.value),
      nutritionBasis: item.nutritionBasis ?? item.served,
    };
  }
  if (change?.kind === 'amount' && change.unit === amountUnit(item) && validAmount(change.value)) {
    const value = item.kind === 'supplement' ? change.value : roundAmount(change.value);
    const explicitServed = validAmount(change.served) && change.served > 0 ? roundAmount(change.served) : null;
    const size = explicitServed ?? item.portionSize ?? item.served;
    const nextServed = item.kind === 'water'
      ? value
      : size != null ? Math.max(size, value) : null;
    return {
      ...item,
      ...(item.kind !== 'supplement' && size > 0 && nextServed > size ? { portionSize: size }
        : explicitServed != null ? { portionSize: undefined } : {}),
      served: item.kind === 'supplement' && item.unit !== 'g' ? 1 : nextServed,
      consumed: value,
      servingFraction: null,
      nutritionBasis: item.nutritionBasis ?? item.served,
    };
  }
  return null;
}

export function applyLabelUpdate(item, update, replace = false) {
  if (!item || !update || !['g', 'mL'].includes(update.basis)) return null;
  const cleaned = Object.fromEntries(
    fields.map(([key]) => [key, amount(update.values?.[key])])
      .filter(([, n]) => validAmount(n)),
  );
  if (!Object.keys(cleaned).length) return null;
  const supplement = item.kind === 'supplement' && amountUnit(item) !== 'g';
  if (update.basis !== (supplement ? 'g' : amountUnit(item))) return null;
  if (supplement && (validAmount(update.consumed) || validAmount(update.served))) {
    if (!(item.gramsPerUnit > 0)) return null;
    if (validAmount(update.consumed)) item = { ...item, measuredGrams:update.consumed };
    update = { ...update, consumed: validAmount(update.consumed) ? update.consumed / item.gramsPerUnit : undefined,
      served: validAmount(update.served) ? update.served / item.gramsPerUnit : undefined };
  }
  // A fully populated manual form can explicitly clear fields. A short chat
  // correction or a partial scan only changes the nutrients it mentions.
  const existing = !replace && item.label?.basis === update.basis ? item.label : null;
  let next = {
    ...item,
    label: {
      basis: update.basis,
      values: { ...existing?.values, ...cleaned },
      ...(typeof update.text === 'string' ? { text: update.text.slice(0, 1000) }
        : existing?.servingSize ? { servingSize:existing.servingSize } : {}),
      ...(update.servingSize > 0 && update.servingSize <= 5000 ? { servingSize: update.servingSize } : {}),
    },
    source: 'label',
    ...(item.referenceFields ? { referenceFields: item.referenceFields.filter(k => !(k in cleaned)) } : {}),
  };
  if (validAmount(update.served) && update.served > 0) {
    next.served = roundAmount(update.served);
  }
  if (validAmount(update.consumed)) {
    const val = supplement ? update.consumed : roundAmount(update.consumed);
    next.consumed = val;
    next.servingFraction = null;
    if (next.served != null && val > next.served) next.served = val;
  } else if (validAmount(update.servingFraction) && update.servingFraction <= 1) {
    next = applyPortion(next, { kind: 'fraction', value: update.servingFraction }) ?? next;
  }
  if (supplement) next.served = 1;
  return plausibleItem(next) ? next : null;
}

// A read may temporarily leave an open review. Keep its date and item
// targets separate from the day the user happens to have open on screen.
function questionScope(question, day, today, last, records, current, preview) {
  const q = question.normalize('NFKC').trim().toLowerCase();
  const read = readScope(q,day,today);
  const follow = /^(?:那(?:么)?|刚才|刚记|刚刚|这(?:[一二两三四五几]|\d+)?(?:餐|顿|杯|瓶|份|条)|what about |how about |that |this |what (?:was|is) in (?:this|that) )|呢[?。!]*$/.test(q)
    && !/(?:帮我|给我|再|另|又)(?:记|加|来)|(?:吃了|喝了|用了)[一二两三\d]|\b(?:log|record|add) /.test(q);
  const previous = !read?.explicit && follow && last?.dayRead;
  const back = previous && validJournalDay(previous.target,today);
  const active = preview?.day ?? preview?.target?.row?.day ?? current?.day;
  const priorId = !active && !read?.explicit && !back && follow &&
    (last?.mealRead?.entryId ?? (last?.isActionLog && last.entryId));
  const recent = priorId && records.find(row=>row.id===priorId && !row.pending);
  const target = read?.explicit ? read.day : back ? previous.target : recent?.day ?? active ?? day;
  // “How should I pair this with afternoon tea?” still refers to the
  // selected item. A suggested future meal isn't a diary filter.
  const planning = active && !read?.explicit && !back && /搭配|推荐|建议|应该|打算|计划|\b(?:pair|suggest|recommend|should|plan)\b/.test(q);
  const period = planning ? undefined :
    read?.period ?? (back && !/那一?(?:整)?天|\bthat day\b/.test(q) ? previous.period : undefined);
  const outside = (active && active !== target) || (period && (current && !inPeriod(current,period) ||
    preview?.period && preview.period !== period));
  const daily = (read?.explicit || back || period) && (!active || outside);
  const product = back && previous.product && !active ? previous.product : null;
  return {target, period, outside, recent, ...(daily && {dayRead:{target,...(period && {period}),...(product && {product})}})};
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
  question = '',
  task,
  last,
  preview,
}) {
  const scope = questionScope(question,day,todayDay ?? day,last,allRecords?.length ? allRecords : records,current,preview);
  const requestedPeriod = scope.period;
  if (scope.target !== day && allRecords?.length) records = allRecords;
  day = scope.target;
  if (scope.outside) {
    current = null;
    pendingItems = [];
    task = null;
  }
  const rows = records.filter(row => row.day === day && !row.pending && (!current || row.id !== current.id));
  const selected = current ? [current] : rows.filter(row=>inPeriod(row,requestedPeriod) &&
    (!scope.recent || row.id === scope.recent.id));
  const wider = /全天|一天|当日|整天|目标|近.{0,3}天|这周|比较|对比|占比|搭配|推荐|建议|应该|计划|怎么吃|怎么喝|\b(?:whole day|daily|week|goal|compare|pair|suggest|recommend|should|plan)\b/i.test(question);
  const product = !wider && scope.dayRead?.product;
  if (wider && scope.dayRead) delete scope.dayRead.product;
  const focus = !current && !pendingItems.length && !wider && !!(requestedPeriod || scope.recent || product);
  const lines = row => product ? recordItems(row).filter(item=>isNamed(item,product)) : recordItems(row);
  // Restrict evidence without replacing the original row used to apply edits.
  const focusedRows = product ? selected.map(row=>({...row,items:lines(row)})).filter(row=>row.items.length) : selected;
  const facts = dayFacts(focus ? focusedRows : rows,day,focus ? {} : settings);
  const impact = !draft && editEvidence(preview,current,rows,day,pendingItems);
  if (impact) facts.push(impact);
  const journalDayFact = facts.find(fact => fact.id === 'journal-day');
  const isHistorical = Boolean(todayDay && todayDay !== day);
  if (isHistorical && journalDayFact) {
    journalDayFact.text = `Selected journal date: ${day} (historical date; today is ${todayDay}). Saved entries on ${day}: ${rows.length}. Do not apply ${day}'s fluid/calorie totals as today's active limit.`;
  }
  if (focus) {
    // The daily summary contains item names as well as numbers. Limit all
    // supporting facts, not just the editable targets, to the requested meal.
    for (const fact of facts) fact.id = fact.id.replace(/^day-/,'focus-');
    journalDayFact.text = 'Selected journal date: '+day+(isHistorical ? ' (historical date)' : '')+
      '. Requested '+(requestedPeriod ? 'period: '+requestedPeriod : 'entry only')+
      '. Confirmed entries: '+focusedRows.length+'. Answer only for this selection. No other meals are included.';
  } else if (requestedPeriod) {
    const subset = rows.filter(row => inPeriod(row,requestedPeriod));
    journalDayFact.text += ' Requested period: ' + requestedPeriod + '. Day totals cover the full date. ' +
      'For this period only: ' + compactDaySummary(subset,day) + '.';
  }
  if (!focus && isHistorical && Array.isArray(allRecords)) {
    facts.push({ id: 'today-totals', text: `Actual today (${todayDay}) recorded summary: ${compactDaySummary(allRecords, todayDay)}.` });
  }
  if (!focus && !current && Array.isArray(allRecords) && allRecords.length) {
    const anchor = todayDay || day;
    const summaryText = recentDaysSummary(allRecords, anchor, 7);
    if (summaryText) facts.push({ id: 'recent-7d', text: summaryText });
  }

  if (task) {
    const { mix, sourceTurn, options, ...contextTask } = task;
    // The product resolver parses this fact as JSON. Keep the identity and
    // variant names intact even when a quoted request expands after escaping.
    let text = JSON.stringify(contextTask);
    for (const field of ['request', 'candidates']) {
      if (text.length <= 940) break;
      delete contextTask[field];
      text = JSON.stringify(contextTask);
    }
    if (text.length <= 940) facts.push({ id:'active-task', text });
  }
  const targets = [];
  for (const row of selected) {
    for (const item of lines(row)) {
      if (preview?.type === 'update' && (preview.target?.row ?? current)?.id === row.id &&
        pendingItems.some(next=>next.id === item.id)) continue;
      targets.push({ row, item, origin: current ? 'current' : 'saved' });
    }
  }
  const drafts = pendingItems.map(item => ({ item, origin: 'proposal' }));
  const rank = value => {
    const key = productKey(value.name ?? value.item?.name);
    return key && productKey(question).includes(key) ? key.length : 0;
  };
  const relevant = entries => [...entries].sort((a,b) => rank(b) - rank(a));
  const tags = relevant(settings.tags ?? []).slice(0, 12);
  const meals = relevant((settings.meals ?? []).filter(m => m?.name && m?.items?.length)).slice(0, 12);
  const shortcutParts = [
    ...tags.map((tag, i) => `preset-${i + 1}: ${tag.name}`),
    ...meals.map((meal, i) => `meal-${i + 1}: ${meal.name}`),
  ];
  if (shortcutParts.length) facts.push({ id: 'shortcuts', text: shortcutParts.join('; ').slice(0, 940) });
  for (const kind of Object.keys(supplementNames)) {
    const recipes = relevant(recipesFor(settings, kind).filter(r => !r.draft));
    if (!recipes.length) continue;
    const entries = recipes.map(r => {
      const sample = supplementItem(kind, 1, 'en', r);
      const values = intake(sample);
      const details = fields.filter(([key]) => values[key] != null)
        .map(([key,,unit]) => key + ' ' + Number(values[key].toFixed(2)) + ' ' + unit);
      return { name: sample.name, grams: sample.gramsPerUnit, perUnit: details.join(', ') };
    });
    const visible = [];
    for (const entry of entries) {
      if (JSON.stringify([...visible, entry]).length > 900) break;
      visible.push(entry);
    }
    facts.push({ id: 'supplement-preset-' + kind, text: JSON.stringify({ total: recipes.length, entries: visible }) });
  }
  if (current?.note?.trim()) facts.push({ id: 'note', text: current.note.slice(0, 600) });
  const focusNote = current
    ? `Focused entry: "${current.name}". Unqualified questions or quantities (e.g., "1 litre", "daily", "before bed", "this meal") refer to this focused entry, not plain water.`
    : '';
  const currentStatus = !current ? 'Saved items are included in daily totals.'
    : draft ? 'This is an unsaved photo or meal preview, separate from daily totals.'
      : current.pending ? 'This is a pending drink, separate from daily totals until confirmed.'
        : 'This saved entry is shown separately from the subtotal of the other entries.';
  facts.push(clockFact(), { id: 'view', text: `View: ${view}. Journal date: ${day}${requestedPeriod ? ' ' + requestedPeriod : ''}. ${currentStatus} ${focusNote} Proposed items are excluded from totals.`.trim().slice(0, 940) });
  if (current && !draft && !current.pending) {
    facts.push({ id: 'day-including-current', text: 'Full saved day including this entry: ' + compactDaySummary([...rows, current], day) });
  }
  const available = [...drafts, ...relevant(targets)].slice(0, Math.max(0, 25 - facts.length));
  const byId = new Map([
    ...tags.map((item, i) => [`preset-${i + 1}`, { item, origin: 'preset' }]),
    ...meals.map((meal, i) => [`meal-${i + 1}`, { meal, items: meal.items, origin: 'meal-preset' }]),
  ]);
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
    const when = row ? periodName(row.period) ?? new Date(row.created).toTimeString().slice(0, 5)
      : origin==='proposal' ? periodName(preview?.period ?? preview?.target?.row?.period ?? current?.period) ?? '' : '';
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
  return { byId, facts, scope:current ? 'meal' : 'day', dayRead:scope.dayRead,
    mealRead:scope.recent ? last.mealRead ?? {entryId:scope.recent.id} : undefined };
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
  if (item.needsPortion && item.consumed==null) {
    delete estimate.needsPortion;
    return {...estimate,consumed:null,servingFraction:null};
  }
  return estimate;
}

// Use the same serving and source rules when a user corrects an estimate
// while the rest of a mixed meal is still awaiting clarification.
export function estimateItems(result, action) {
  if (!Array.isArray(result?.items) || result.items.length > 8 ||
      result.items.some(item=>!item || typeof item.name !== 'string' || !item.name.trim() || !['food','drink'].includes(item.kind))) return null;
  const items = result.items.map(item => estimatedItem(item, item.sources ?? result.sources));
  if (!action.portion || !['log','append'].includes(action.type)) return items;
  const adjusted = items.length === 1 && applyPortion(items[0],action.portion);
  return adjusted ? [adjusted] : null;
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

const writeFields = ['action','change','labelUpdate','removeItem','deleteEntry'];

// One operation must name one action and a target from this request. Check
// the whole batch before asking for any additional product estimates.
function validOperation(op, targets) {
  if (!op || typeof op !== 'object' || op.operations?.length || op.cancel) return false;
  const fields = writeFields.filter(field=>op[field] != null);
  if (fields.length !== 1) return false;
  const key = fields[0];
  const value = op[key];
  if (!value || typeof value !== 'object' || (value.id && !targets.has(value.id))) return false;
  if (key !== 'action') return key === 'deleteEntry' || !!value.id;
  if (value.type === 'water') return !value.id && validAmount(value.ml) && value.ml > 0 && value.ml <= 5000;
  if (['supplement','supplement_preset'].includes(value.type)) {
    return !value.id && Object.hasOwn(supplementNames,value.kind) &&
      (value.product == null || typeof value.product === 'string') && !(value.grams > 0 && value.count > 0);
  }
  if (!['log','append','replace','preset'].includes(value.type) || (!value.id && value.type === 'replace')) return false;
  if (value.portion && (!['amount','fraction'].includes(value.portion.kind) ||
      !validAmount(value.portion.value) || !value.portion.value)) return false;
  return !!value.id || !!op.estimate || (typeof value.description === 'string' && !!value.description.trim());
}

const isShortcut = target => target?.origin === 'preset' || target?.origin === 'meal-preset';

export async function resolveAction(reply, targets, estimate, settings = {}, lang = 'en') {
  if (!validOperation(reply,targets)) return null;
  const { change, action, labelUpdate, removeItem, deleteEntry } = reply;

  if (deleteEntry) {
    const target = deleteEntry.id ? targets.get(deleteEntry.id) : [...targets.values()].find(t => t.origin === 'current');
    if (!target || isShortcut(target)) return null;
    return { type: 'delete_entry', items: [target.item], target };
  }

  if (removeItem?.id) {
    const target = targets.get(removeItem.id);
    if (!target || isShortcut(target)) return null;
    return { type: 'remove_item', items: [target.item], target };
  }

  if (labelUpdate?.id) {
    const target = targets.get(labelUpdate.id);
    const updated = target && !isShortcut(target) ? applyLabelUpdate(target.item, labelUpdate) : null;
    if (!updated) return null;
    return { type: 'update', items: [updated], target, before: target.item };
  }

  const target = targets.get(change?.id ?? action?.id);
  if (change) {
    const item = target && !isShortcut(target) ? applyPortion(target.item, change) : null;
    if (!item) return null;
    // Pending drink with 0 consumed ("I poured it all out") routes cleanly to delete confirmation.
    if (target.row?.pending && item.consumed === 0) {
      return { type: 'delete_entry', items: [target.item], target };
    }
    return { type: 'update', items: [item], target, before: target.item };
  }

  if (!action || (action.id && !target)) return null;

  if (action.type === 'water' && validAmount(action.ml) && action.ml > 0 && action.ml <= 5000) {
    const item = waterItem(action.ml, lang);
    if (action.served != null) {
      if (!validAmount(action.served) || action.served < action.ml || action.served > 5000) return null;
      item.served = roundAmount(action.served);
    }
    return { type:'log', items:[item] };
  }

  if (['supplement', 'supplement_preset'].includes(action.type) && Object.hasOwn(supplementNames, action.kind)) {
    const presetOnly = action.type === 'supplement_preset';
    const product = action.product?.trim();
    const kind = detectSupplement(product) ?? action.kind;
    const hasCount = validAmount(action.count) && action.count > 0 && action.count <= 20;
    const hasGrams = validAmount(action.grams) && action.grams > 0 && action.grams <= 500;
    if (!presetOnly && !hasCount && !hasGrams) return null;
    const saved = presetOnly && !product ? null : findRecipe(settings, kind, product);
    const recipe = reply.supplementLabel ?? saved;
    let item = supplementItem(kind, presetOnly ? 1 : hasCount ? action.count : null, lang,
      { ...recipe, ...(product ? { name: product } : {}),
        ...(presetOnly && validAmount(action.gramsPerUnit) && action.gramsPerUnit > 0 && action.gramsPerUnit <= 500 ? {grams:action.gramsPerUnit} : {}) },
      { grams: !presetOnly && hasGrams ? action.grams : null });
    if (reply.unitLabel && !presetOnly && hasCount) {
      const {grams,values} = reply.unitLabel;
      if (!(validAmount(grams) && grams>0 && grams<=500) || !values || !Object.values(values).every(validAmount)) return null;
      item = withUnitValues(changeUnitWeight(item,grams),values);
      if (!plausibleItem(item)) return null;
    }
    return { type: presetOnly ? 'supplement_preset' : 'log', items: [item], lookupStatus: reply.lookupStatus, candidates: reply.candidates };
  }

  if (!['log', 'replace', 'preset', 'append'].includes(action.type)) return null;
  if (action.type === 'replace' && (!target || isShortcut(target) || target.item.kind !== action.kind)) return null;

  if (target && !['replace', 'append'].includes(action.type)) {
    if (target.origin === 'meal-preset') {
      if (action.type === 'preset') return { type: 'preset', items: target.items.map(i => ({ ...i, id: crypto.randomUUID() })) };
      const copies = target.items.map(i => {
        const copy = { ...i, id: crypto.randomUUID() };
        return action.type === 'log' && action.portion ? applyPortion(copy, action.portion) : copy;
      });
      return copies.every(Boolean) ? { type: action.type, items: copies } : null;
    }
    const item = target.item.kind === 'drink' ? drinkPreset(target.item) : { ...target.item, id: crypto.randomUUID() };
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

  const result = reply.estimate ?? await estimate?.(action.kind, description);
  let items = estimateItems(result,action);
  if (!items) return null;
  if (action.type === 'replace' && items[0]?.kind !== target.item.kind) return null;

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

  if (!items.length || (!['log', 'append', 'preset'].includes(action.type) && items.length !== 1)) return null;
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
      revised = applyPortion(next, action.portion);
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

export async function resolveOperations(message, targets, estimate, settings = {}, lang = 'en', task) {
  const reply = resumeMix(message, task);
  if (!reply) return [];
  if (Array.isArray(reply?.operations) && reply.operations.length > 0) {
    const list = [];
    const latest = new Map(targets);
    if (reply.operations.length > 4 || writeFields.some(key=>reply[key] != null) ||
      reply.operations.some(op=>!validOperation(op, targets))) return [];
    for (const op of reply.operations) {
      const resolved = await resolveAction(op, latest, estimate, settings, lang);
      if (!resolved) return [];
      list.push(resolved);
      // A label correction followed by an amount change must keep both edits.
      const id = op.change?.id ?? op.labelUpdate?.id ?? op.action?.id ?? op.removeItem?.id;
      if (resolved.type === 'update') latest.set(id, { ...resolved.target, item:resolved.items[0] });
      if (resolved.type === 'remove_item') latest.delete(id);
    }
    if (reply.combine === true && list.length && list.every(op => op.type === 'log')) {
      if (list.reduce((count,op)=>count+op.items.length,0) > 8) return [];
      return [{ type: 'log', items: list.flatMap(op => op.items),
        uncertainties: list.flatMap(op => op.uncertainties ?? []) }];
    }
    return list;
  }
  const single = await resolveAction(reply, targets, estimate, settings, lang);
  return single ? [single] : [];
}
