import { applyPortion, drinkPreset, waterItem } from './journal-context.js';
import { canSaveDrink, hasIntake } from './entry-input.js';
import { detectSupplement, genericKind, productKey, readyRecipe, recipesFor, supplementItem, supplementKinds, supplementTypes } from './supplements.js';
import { isHypothetical, roundAmount } from './nutrition.js';
import { logDate, readScope, validJournalDay } from './journal-date.js';
import { measuredItem } from './catalog-entry.js';
import { containerIntake, measuredNumbers } from './portion-text.js';
import { continuesWaterTask, waterQuestion } from './action-plan.js';
import { journalIntent } from './intent.js';

const counts = { 半:.5, 一:1, 两:2, 二:2, 三:3, half:.5, one:1, two:2, three:3, a:1 };
const units = { '勺':'scoop', '份':'serving', '袋':'packet', '杯':'cup', '瓶':'bottle', '克':'g', '毫升':'ml', '升':'l' };
const amountFirst = /^(半|一|两|二|三|\d+(?:\.\d+)?|half(?: a)?|one|two|three|a)\s*(勺|份|袋|杯|瓶|克|毫升|升|个|颗|只|片|根|条|slices?|scoops?|servings?|packets?|cups?|bottles?|ml|l|g)(半)?\s*(?:of )?(.*)$/i;
const nameFirst = /^(.+?)\s*(半|一|两|二|三|\d+(?:\.\d+)?)\s*(勺|份|袋|杯|瓶|克|毫升|升|个|颗|只|片|根|条|scoops?|servings?|packets?|cups?|bottles?|ml|l|g)(半)?$/i;
const water = /^(?:水|白水|白开水|温水|凉白开|温开水|冰水|纯净水|矿泉水|饮用水|(?:plain |mineral )?water)$/i;

function readServing(text) {
  text = text.replace(/枚(?=鸡蛋|水煮蛋|煮鸡蛋|白煮蛋|$)/,'个')
    .replace(/^((?:一|1)[瓶杯])\s*(\d+(?:\.\d+)?)\s*(ml|毫升)\s*的?\s*([^,()]+)$/, '$1$4($2$3)')
    .replace(/^a glass of water$/,'a cup of water');
  // Only one explicitly sized container. With two bottles the stated mL
  // might be the total or the size of each bottle.
  const sized = text.match(/^(?:一|1)(杯|瓶)(.+?)\s*(?:\((\d+(?:\.\d+)?)\s*(ml|毫升)\)|(\d+(?:\.\d+)?)\s*(ml|毫升))$/);
  if (sized && (sized[1] === '杯' || water.test(sized[2].trim()))) {
    const value = Number(sized[3] ?? sized[5]);
    if (!(value > 0 && value <= 5000)) return null;
    return { product:sized[2].trim(), value, unit:'ml', fullContainer:true };
  }
  const first = text.match(amountFirst);
  const last = !first && text.match(nameFirst);
  if (!first && !last) {
    const count = text.match(/^(a|an|one|two|three|\d+)\s+((?:boiled )?eggs?|apples?|bananas?)$/);
    return count ? { value:count[1] === 'an' ? 1 : counts[count[1]] ?? Number(count[1]), unit:'item', product:count[2] } : null;
  }
  const [, raw, nameUnit, half, product] = first ?? [null, last[2], last[3], last[4], last[1]];
  const value = (counts[raw.replace(/ a$/, '')] ?? Number(raw)) + (half ? .5 : 0);
  if (!(value > 0)) return null;
  const unit = units[nameUnit] ?? nameUnit.replace(/s$/, '');
  return { value, unit, product:product.trim().replace(/^的\s*/, '') };
}

function askVolume(lang, day, mix) {
  const reply = waterQuestion(lang === 'zh', mix);
  return { ...reply, task:{ ...reply.task, day } };
}

// Split only an explicit mixing instruction. Each side still needs an exact
// independent match, so unrecognized products and partial shakes stay intact.
function shakeParts(text) {
  if (!detectSupplement(text)) return text;
  return text.replace(/^(?:我)?(?:刚刚|刚才|刚)?用(?=[半一两二三\d])/,'')
    .replace(/(.+?)用(.+?)冲(?:泡)?的$/, '$1、$2')
    .replace(/(?:兑(?:了|上)?|加了?|冲(?:泡)?了?|混合)(?=[半一两二三\d])/g,'、')
    .replace(/\s+(?:mixed|blended) with\s+/g,'、');
}

function finishWater(task, item) {
  const { mix, day, period } = task;
  if (mix?.others) return { waterChoice:true, ...(item ? {action:{type:'water',ml:item.consumed,
    ...(item.served > item.consumed && {served:item.served})}} : {skipWater:true}) };
  const { items = [], index = 0 } = mix ?? {};
  if (!Array.isArray(items) || items.length > 7 || (mix && !items.length) || !Number.isInteger(index) ||
      index < 0 || index > items.length || !items.every(i=>i?.id && hasIntake(i)) ||
      new Set(items.map(i=>i.id)).size !== items.length) return null;
  const meal = [...items];
  if (item) meal.splice(index,0,item);
  return { type:'log', items:meal, day, ...(period && { period }), ...(task.sourceTurn && {sourceTurn:task.sourceTurn}) };
}

// An explicit container size alone is not an intake. Require either how
// much was drunk or the amount left, and keep both figures on the review.
function partialWater(text,lang) {
  const volume = containerIntake(text);
  return volume && {...waterItem(volume.consumed,lang),served:volume.served};
}

// The model may decode a verbose volume as a new water action. Bind it to
// the previous intake only when the user actually supplied the measurement.
export function resumeWaterAnswer(question,task,reply,{day,todayDay,lang}) {
  const action = reply?.action;
  if (action?.type!=='water' || reply.waterChoice || reply.operations?.length ||
      !continuesWaterTask(question,task,day,todayDay) || !validJournalDay(task.day,todayDay ?? day) ||
      !(Number.isFinite(action.ml) && action.ml>0 && action.ml<=5000) || journalIntent(question).suppressLogOffer) return null;
  const text = measuredNumbers(question.normalize('NFKC').toLowerCase());
  if (/没喝|剩|容量|瓶身|牛奶|拿铁|可乐|咖啡|果汁|茶|\b(?:left|coffee|milk|capacity)\b/.test(text)) return null;
  const amounts = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(毫升|ml|升|l\b)/g)];
  if (amounts.length!==1 || roundAmount(Number(amounts[0][1]) * (/^(?:升|l)$/.test(amounts[0][2]) ? 1000 : 1))!==action.ml) return null;
  return finishWater(task,waterItem(action.ml,lang));
}

// Offer a picker only for a new intake. The user still chooses every item.
export function manualLogRequest(question, view) {
  if (!['day', 'food', 'drink'].includes(view) || journalIntent(question).suppressLogOffer || detectSupplement(question) ||
      /[?？]|没吃|没喝|不记|别记|取消|多少|怎么|吗|改成|改为|删除|快捷|标签|常用|\b(?:what|which|how|not|didn't|change|remove|shortcut)\b/i.test(question)) return null;
  if (!/^(?:请)?(?:再)?(?:帮我|给我)?(?:补记|记)|吃了|喝了|\b(?:log|record|i ate|i had|i drank)\b/i.test(question)) return null;
  return view === 'drink' || (/喝|饮品|\b(?:drink|drank)\b/i.test(question) && !/吃|餐|饭|\bate\b/i.test(question)) ? 'drink' : 'food';
}

// Closed phrases only. Never infer intake from a label, a question or a
// partial brand match. Keep an understood meal intact during a clarification.
export function quickLog(question, { settings = {}, day, todayDay, task, lang, view = 'day', localOnly = false }) {
  let text = question.normalize('NFKC').trim().toLowerCase().replace(/[。!.]+$/,'');
  if (task?.intent === 'water_amount' && task.mix && validJournalDay(task.day,todayDay ?? day) &&
      /^(?:(?:白?水)(?:不(?:用|要)?记|别记|算了)了?|(?:不记|不要记|别记)(?:白?水)了?|(?:skip|leave out) (?:the )?water)$/.test(text)) {
    return finishWater(task);
  }
  if (!text || isHypothetical(text) || /[?？]|每(?:勺|袋|份|杯|100)|净含量|多少|不记|不要|别记|还剩|\b(?:per|not|don't|how|can i)\b/.test(text)) return null;
  const dated = logDate(text, day, todayDay);
  if (dated.issue) return null;
  const continuesWater = task?.intent === 'water_amount' && !dated.explicit &&
    !/^(?:请)?(?:(?:帮|给)?我)?(?:再|又|还|另|刚|补记|记)|\b(?:log|record|add|another|just)\b/.test(dated.text);
  if (continuesWater && task.day && !validJournalDay(task.day, todayDay ?? day)) return null;
  const waterDay = continuesWater ? task.day ?? dated.day : dated.day;
  text = dated.text;
  if (continuesWater) {
    text = text.replace(/(?:左右|吧|上下| of it)$/,'').trim();
    const partial = partialWater(measuredNumbers(text),lang);
    if (partial) return finishWater({...task,day:waterDay},partial);
  }
  text = measuredNumbers(text, continuesWater).replace(/[, ]*(?:请)?(?:帮|给)我(?:记录|补记|记)(?:一下|下来|下)?$/,'')
    .replace(/^(?:请)?再?(?:(?:帮|给)我)?(?:记录|记一下|记下|补记|记)\s*|^(?:log|record|add) /,'')
    .replace(/^(?:我)?(?:早餐|午餐|晚餐|早饭|午饭|晚饭|加餐|夜宵|早上|中午|晚上|上午|下午)[ :，,]*/,'')
    .replace(/(吃了)(?=[个颗只根条片])/g, '$1一').replace(/(喝了)(?=[杯瓶])/g, '$1一')
    .replace(/([^\s我刚才还又再际和、,+])\s*((?:还|又)?(?:吃了|喝了))(?=[半一两二三\d])/g, '$1、$2');
  const parts = shakeParts(text).split(/\s*(?:[、,+]|和|以及|还有|\band\b)\s*/);
  if (parts.length > 1) {
    if (parts.length > 8) return null;
    const items = [];
    let missing = -1;
    let choice;
    for (const part of parts) {
      const match = oneIntake(part, { settings, dated, lang, view, localOnly });
      if (match?.options && !choice && missing === -1 && localOnly) {
        choice = { index:items.length, options:match.options };
        continue;
      }
      if (match?.task?.intent === 'water_amount' && missing === -1) {
        missing = items.length;
        continue;
      }
      if (match?.type !== 'log' || match.items.length !== 1) return null;
      items.push(match.items[0]);
    }
    if (choice) {
      if (missing !== -1) return null;
      return { options:choice.options.map(option=>{
        const meal = [...items];
        meal.splice(choice.index,0,...option.items);
        return { ...option, items:meal, choiceIndex:choice.index };
      }) };
    }
    if (missing !== -1) return askVolume(lang,dated.day,{index:missing,items});
    return { type:'log', items, day:dated.day };
  }
  // A reply can repeat the noun ("330 mL of water"). A new entry, an
  // explicit date or an unrelated drink must not inherit an old water date.
  const active = continuesWater || task?.intent === 'recipe_saved' ? task : null;
  const result = oneIntake(text, { settings, dated, task:active, lang, view, localOnly, waterDay });
  if (continuesWater && result?.items?.[0]?.kind === 'water') return finishWater({ ...task, day:waterDay },result.items[0]);
  if (continuesWater && result?.task?.intent === 'water_amount' && task.mix) return askVolume(lang,waterDay,task.mix);
  return result;
}

function oneIntake(raw, { settings, dated, task, lang, view, localOnly, waterDay = dated.day }) {
  let text = raw.replace(/^(?:(?:我)?(?:刚刚|刚才|刚)?(?:又|还|实际)?(?:喝了|喝下了|喝完了?|吃了|吃完了?|用了|喝(?=水))|i (?:just )?(?:drank|had|ate|took) )\s*/,'');
  if (water.test(text) || text === '喝水') return askVolume(lang, waterDay);
  if (task?.intent === 'water_amount') text = text.replace(/^(?:大概|大约|差不多|about )\s*/,'');
  if (text !== raw && text.startsWith('杯')) text = '一' + text;
  if (task?.intent === 'water_amount' && /^\d+(?:\.\d+)?$/.test(text)) text += ' ml';
  const parsed = readServing(text);
  if (!parsed) return null;
  const { value, unit, product } = parsed;
  if (water.test(product) || (!product && (view === 'water' || task?.intent === 'water_amount'))) {
    const ml = unit === 'ml' ? value : unit === 'l' ? value * 1000 : 0;
    return roundAmount(ml) > 0 && ml <= 5000
      ? { type:'log', items:[waterItem(ml, lang)], day:waterDay }
      : ['ml','l','cup','bottle'].includes(unit) ? askVolume(lang, waterDay) : null;
  }
  const sized = item => parsed.fullContainer && item?.kind === 'drink'
    ? { ...item, served:item.consumed, portionSize:undefined } : item;
  if (['cup','bottle','ml','l'].includes(unit)) {
    if (!product) return null;
    const tags = (settings.tags ?? []).filter(tag=>productKey(tag.name) === productKey(product) && canSaveDrink(tag));
    const matches = tags.map(tag=>applyPortion(drinkPreset(tag), unit === 'ml' || unit === 'l'
      ? { kind:'amount', value:unit === 'l' ? value * 1000 : value, unit:'mL' }
      : { kind:'fraction', value })).map(sized).filter(item=>item && hasIntake(item));
    if (tags.length) return resolveMatches(matches, dated.day);
  }
  if (['serving', 'item', 'cup'].includes(unit) && product) {
    const savedMeals = (settings.meals ?? []).filter(meal => meal?.name && meal?.items?.length && productKey(meal.name) === productKey(product));
    if (savedMeals.length === 1) {
      const scaled = savedMeals[0].items.map(entry => {
        const copy = { ...entry, id: crypto.randomUUID() };
        return value === 1 ? copy : applyPortion(copy, { kind: 'fraction', value });
      });
      if (scaled.every(i => i && hasIntake(i))) return { type: 'log', items: scaled, day: dated.day };
    }
  }
  const item = sized(measuredItem(parsed, lang));
  if (item) return { type:'log', items:[item], day:dated.day };
  if (!['g','scoop','packet','serving'].includes(unit)) return null;
  const active = task?.intent === 'recipe_saved' ? task : null;
  if (!product && !active) return null;
  const generic = genericKind(product);
  if (unit === 'g' ? value > 500 : value > 20) return null;
  const matches = [];
  for (const kind of supplementKinds) {
    if (unit !== 'g' && unit !== supplementTypes[kind].en[1]) continue;
    if (generic && generic !== kind) continue;
    const named = (!product || (active && generic === active.kind)) ? active?.product : generic ? null : product;
    if (!product && active?.kind !== kind) continue;
    for (const recipe of recipesFor(settings,kind)) {
      if (recipe.draft || (named && productKey(recipe.name) !== productKey(named))) continue;
      const item = supplementItem(kind, unit === 'g' ? null : value, lang, recipe, unit === 'g' ? {grams:value} : {});
      const complete = unit === 'g' && item.unit === 'g' ? item.label?.values?.kcal != null : readyRecipe(item);
      if (complete && hasIntake(item)) matches.push(item);
    }
  }
  // A plain dose can still use the manual label form without a connection.
  // Never guess a brand, mix it into a partial meal or invent a serving unit.
  if (!matches.length && localOnly && generic && !active && !recipesFor(settings,generic).length &&
    (unit === 'g' || unit === supplementTypes[generic].en[1])) {
    const pending = supplementItem(generic, unit === 'g' ? null : value, lang, {}, unit === 'g' ? {grams:value} : {});
    return { type:'log', items:[pending], day:dated.day };
  }
  return resolveMatches(matches, dated.day);
}

function resolveMatches(items, day) {
  if (!items.length) return null;
  if (items.length === 1) return { type:'log', items, day };
  return { options:items.map(item=>({ type:'log', items:[item], day })) };
}

// Keep explicitly separated meals in order. Unmarked clauses stay with
// their meal, and a period without a new date inherits the preceding date.
export function separateMeals(question, options) {
  const {day,todayDay=day}=options;
  const parts=question.normalize('NFKC').split(/\s*[,;。]\s*/).filter(Boolean);
  if (parts.length < 2 || journalIntent(question).suppressLogOffer) return null;
  const groups=[];
  for (const part of parts) {
    const previous=groups.at(-1);
    const scope=readScope(part,previous?.day ?? day,todayDay);
    if (!scope) return null;
    if (previous && !scope.explicit && !scope.period) {
      previous.initialQuestion+='，'+part;
      continue;
    }
    if (!scope.explicit && !scope.period) return null;
    if (previous && previous.day===scope.day && previous.period===scope.period) return null;
    groups.push({day:scope.day,period:scope.period,initialQuestion:part});
  }
  if (groups.length<2) return null;
  const logs=[];
  for (const group of groups) {
    const log=quickLog(group.initialQuestion,{...options,day:group.day,todayDay});
    if (log?.type !== 'log' || log.day!==group.day) return null;
    logs.push({...log,...group});
  }
  return logs;
}

// The open review owns missing amounts. Keep the unmeasured water editable
// with the rest of its meal, without creating another independent entry.
export function appendToPreview(question, preview, options) {
  if (!preview || !['log','append'].includes(preview.type)) return null;
  const missing = preview.items.filter(i=>i.kind==='water' && i.consumed == null);
  const dated = logDate(question,options.day,options.todayDay);
  if (dated.explicit || dated.issue) return null;
  if (missing.length === 1 && !/^(?:我)?(?:还|又|再|另)/.test(question)) {
    const more = quickLog(question,{ ...options,task:{intent:'water_amount',day:preview.day ?? options.day} });
    const item = more?.items?.[0];
    if (more?.items?.length === 1 && item.kind==='water') {
      return preview.items.map(i=>i === missing[0]
        ? { ...i, served:Math.max(i.served ?? 0,item.served), consumed:item.consumed } : i);
    }
  }
  const text = question.trim().replace(/^(?:(?:我)?(?:[还又再][吃喝]了|还有|再加上?|加上|补上|再来|加个|再记)|(?:also add|add|plus) )\s*/i,'');
  if (!text || text === question.trim()) return null;
  const result = quickLog(text.replace(/^(?=[个杯瓶根枚颗片])/,'一'), options);
  let additions = result?.items;
  if (result?.task?.intent === 'water_amount' && !missing.length) {
    const mix = result.task.mix;
    additions = [...(mix?.items ?? [])];
    additions.splice(mix?.index ?? 0,0,{ ...waterItem(0,options.lang),served:null,consumed:null });
  }
  if (!additions?.length || additions.length + preview.items.length > 8) return null;
  return [...preview.items, ...additions];
}
