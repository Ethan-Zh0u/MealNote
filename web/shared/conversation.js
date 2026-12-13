import { amountForTask, changeUnitWeight, findRecipe, productKey, supplementTypes, unitWeight, withUnitValues } from './supplements.js';
import { logDate, logPeriod, validJournalDay } from './journal-date.js';
import { continuesWaterTask } from './action-plan.js';
import { applyLabelUpdate, revisedRecord } from './journal-context.js';
import { isHypothetical, plausibleItem, readLabel, proposedChange, recordItems, validAmount } from './nutrition.js';
import { isNamed } from './catalog-names.js';

export const presetTypes = new Set(['preset', 'supplement_preset']);

// A clarification belongs to the original intake. A read-only interruption
// can have a different subject and day without changing that intake.
export function taskAfterTurn(previous, reply, question, day, today) {
  if (reply.cancel) return null;
  const task = reply.task;
  if (!task) return reply.isActionLog ||
    (previous?.intent === 'recipe_saved' && !reply.dayRead && !reply.mealRead) ? null : previous;
  if (!['water_amount','choose_recipe','identify'].includes(task.intent)) return task;
  if (task.intent==='water_amount' && !task.mix && continuesWaterTask(question,previous,day,today)) {
    return {...previous,...task,day:previous.day ?? day};
  }
  const requested = logDate(question, day, today);
  if (requested.issue) return null;
  const date = !requested.explicit && validJournalDay(task.day, today ?? day) ? task.day : requested.day;
  const period = logPeriod(question) ?? (!requested.explicit && previous?.intent === task.intent ? previous.period : undefined);
  const options = task.intent === 'choose_recipe' && Array.isArray(reply.quickReplies)
    ? reply.quickReplies.slice(0,4) : null;
  return { ...task, day:date, ...(period && {period}),
    ...(options?.length && options.every(name=>typeof name === 'string' && name.trim()) && {options}) };
}

export function savedRecipeChoice(question, task, settings) {
  if (task?.intent === 'identify') {
    const amount = amountForTask(question,task);
    if (!amount || !findRecipe(settings,task.kind,task.product)) return null;
    const { route, ...details } = amount;
    return { action:{ type:route, ...details } };
  }
  if (task?.intent !== 'choose_recipe' || !Object.hasOwn(supplementTypes, task.kind)) return null;
  // A list can be reordered by another device after the question appears.
  // Bind ordinals to the names actually shown, then verify the recipe still exists.
  const options = Array.isArray(task.options) ? task.options : [];
  const position = options.length ? choiceNumber(question,options.length) : null;
  const name = position ? options[position-1] : question.trim().replace(/^(?:就)?(?:选|用|就是|我用的是)/,'').replace(/[吧。!.]+$/,'');
  const recipe = typeof name === 'string' && name && findRecipe(settings, task.kind, name);
  if (position === 0 || (position && !recipe)) return {invalidChoice:true};
  if (!recipe || !(task.count > 0 || task.grams > 0)) return null;
  return { recipeChoice:true, action:{ type:'supplement', kind:task.kind,
    product:recipe.name, count:task.count, grams:task.grams } };
}

export function continuedLogDay(question, task, reply, day, today = day) {
  if (!validJournalDay(task?.day, today) || logDate(question,day,today).explicit) return null;
  if (task.intent === 'choose_recipe' && reply.recipeChoice) return task.day;
  if (task.intent === 'water_amount' && reply.waterChoice) return task.day;
  const action = reply.action;
  if (task.intent === 'identify' && action?.type === 'supplement' && action.kind === task.kind &&
      productKey(task.product) === productKey(action.product) && amountForTask(question,task)) return task.day;
  return null;
}

// Confirmation and cancellation belong to the visible review, never to the
// network router. A typed confirmation cannot authorize removing an entry.
export function reviewCommand(question) {
  const q = question.normalize('NFKC').trim().replace(/[。!. ]+$/,'')
    .replace(/^算了[, ]+(?=不记|取消|不改)/,'')
    .replace(/^(?:嗯嗯?|好的?|行|可以|对|那就这样吧|就这样吧|ok(?:ay)?|yep|yes|looks good)[, ]+/i,'');
  if (/^(?:那)?(?:就)?(?:按(?:这个|这份|这版|这样|刚才的|现在的)|这样|这么)(?:记|存|保存)(?:下|一下|下来|上)?(?:吧|就行)?$/.test(q)) return 'confirm';
  if (/^(?:确认(?:保存|记录|修改|添加|饮用量)?|确定(?:保存|记录|修改)?|就这样(?:记)?|保存(?:到日志)?|记吧|记上吧|confirm|save(?: it)?|log it)$/i.test(q)) return 'confirm';
  if (/^(?:先?取消(?:这次)?(?:记录|修改|保存)?|算了|先不(?:记|改|存)(?:这顿|这笔|这餐)?了?|放弃(?:这次修改)?|不记了|cancel(?: it| that)?|never mind|discard)$/i.test(q)) return 'cancel';
  if (/^(?:保留记录|不删了|不要删(?:除)?|先别删|跳过(?:这步)?|keep (?:it|the entry)|skip(?: this step)?)$/i.test(q)) return 'skip';
  return null;
}

// “Don't save yet” leaves the review open. Only a completed cancellation
// followed by a separate question should close it and continue reading.
export function afterCancellation(question) {
  const match = question.normalize('NFKC').trim().match(/^(?:(?:那就|那|还是)?(?:先)?不(?:改|记|存)(?:这次|这顿|这笔)?了|取消(?:这次)?(?:修改|记录|操作)|放弃这次修改|cancel(?: that| it)?|never mind)[,。!]\s*(.+)$/i);
  return match?.[1];
}

// Confirming “keep the version without X” requires a visible new meal
// and the immediately preceding what-if about exactly that extra item.
export function confirmsOriginal(question,preview,last) {
  if (preview?.type!=='log' || !preview.items?.length || !last?.question || last.isActionLog || !isHypothetical(last.question)) return false;
  const match = question.normalize('NFKC').trim().match(/^(?:还是|就)?按(?:没加|没有加|不加)([^,?。]{1,20})的(?:那份|这份)?(?:存|保存|记)(?:吧|下来)?[。!.]?$/);
  // A change to the recipe (e.g. unsweetened latte) needs its own review.
  // Only a separate, counted addition can be left out without recalculating.
  const extra = last.question.normalize('NFKC').match(/(?:加|多喝|多吃)(?:上)?(?:一|两|半|\d+)[杯瓶罐盒碗份个根片袋块]([^,?。 ]+)/)?.[1];
  if (!match || !extra?.startsWith(match[1]) || !/^(?:会|要|呢|的话|有|多|大概|能|是|怎么算|怎么样|$)/.test(extra.slice(match[1].length))) return false;
  return !preview.items.some(i=>i.name.includes(match[1]) || isNamed(i,match[1]));
}

// Only interpret an ordinal while an explicit list of choices is on screen.
export function choiceNumber(question, count) {
  const q = question.normalize('NFKC').trim().toLowerCase().replace(/[。!.]+$/, '')
    .replace(/^(?:就)?(?:选|用|要|是)(?=第|最后)/,'').replace(/吧$/,'');
  if (/^(?:最后一[项杯个条款种]|(?:the )?last(?: one)?)$/.test(q)) return count;
  // “一杯” is a quantity. Only “第一杯” or a bare index selects a row.
  if (/^([一二两三四五六七八九十]|\d{1,2})(个|项|杯|条|种|款)$/.test(q)) return 0;
  const hit = q.match(/^(?:选|就是|用)?第?([一二三四五六七八九十]|\d{1,2})(?:个|项|杯|条|种|款)?$/) ??
    q.match(/^(?:the )?(first|second|third|fourth)(?: one)?$/);
  if (!hit) return null;
  const value = Number(hit[1]) || '一二三四五六七八九十'.indexOf(hit[1]) + 1 ||
    ['first','second','third','fourth'].indexOf(hit[1]) + 1;
  return value > 0 && value <= count ? value : 0;
}

export function taskFor(preview) {
  if (!preview) return null;
  const item = preview.items[0];
  return { intent: preview.type, kind: item.sportsKind ?? item.kind, product: item.name,
    ...(item.kind === 'supplement' && preview.candidates?.length && preview.items.length === 1
      ? { candidates: preview.candidates.slice(0, 3).map(name => name.slice(0, 100)) } : {}),
    request: (preview.initialQuestion ?? preview.question)?.slice(0, 300), gramsPerUnit: item.gramsPerUnit };
}

// A variant lookup can replace the label, never the user's intake or command.
export function variantReply(preview, name, reply) {
  const item = preview.items[0];
  if (!['supplement_preset', 'supplement'].includes(reply.action?.type) ||
      reply.action.kind !== item.sportsKind || reply.operations?.length) return null;
  const recipeOnly = preview.type === 'supplement_preset';
  const portion = item.unit === 'g' ? { grams: item.consumed } : { count: item.consumed };
  return {
    action: { type: recipeOnly ? 'supplement_preset' : 'supplement', kind: item.sportsKind, product: name,
      ...(!recipeOnly && portion) },
    supplementLabel: reply.supplementLabel, candidates: reply.candidates, lookupStatus: reply.lookupStatus,
  };
}

// A package serving is not necessarily the user's scoop or packet.
export function unscaledServing(question, item) {
  const spec = supplementTypes[item?.sportsKind];
  if (!spec || item.unit === 'g' || spec.zh[1] === '份' || /[?？]|多少|如何|如果|假如|能否|应该|how (?:many|much)/i.test(question)) return null;
  if (!/^(?:包装上写着|标签上写着|营养表|the label says )?\s*(?:每份|per serving\b)/i.test(question) ||
      /(?:每\s*|per\s*)100/i.test(question)) return null;
  const parsed = readLabel(question);
  return !parsed.invalid && !parsed.confirmed && Object.keys(parsed.values).length > 0 ? parsed.values : null;
}

export function labelCorrection(question, item) {
  if (/[?？]|如果|假如|多少|几克|建议|是否|怎么样|可能|how (?:many|much)|should/i.test(question) ||
      !/^(?:包装上写着|标签上写着|营养表|每|一[勺袋份]|1\s*(?:勺|袋|份|scoop|packet|serving)|per |serving size|the label says )/i.test(question)) return null;
  const parsed = readLabel(question);
  if (parsed.invalid) return { invalid:true };
  if (!item || !Object.keys(parsed.values).length) return null;
  const spec = supplementTypes[item.sportsKind];
  const weight = spec && unitWeight(question, item.sportsKind);
  const weighed = weight && item.unit !== 'g' ? changeUnitWeight(item, weight) : item;
  if (parsed.confirmed) {
    const next = applyLabelUpdate(weighed, parsed);
    return next ? { item:next } : { invalid:true };
  }
  const unit = question.match(/^(?:每一?|一|1\s*|per )(勺|份|袋|scoop|serving|packet)/i)?.[1]?.toLowerCase();
  if (spec && item.unit !== 'g' && [spec.zh[1],spec.en[1]].includes(unit) && !/(?:每|per\s*)100/i.test(question)) {
    const next = withUnitValues(weighed, parsed.values);
    return plausibleItem(next) ? { item:next } : { invalid:true };
  }
  return null;
}

export function localChange(question, item, type, label = labelCorrection(question,item)) {
  if (label) return label.item ?? null;
  if (type === 'supplement_preset' || item.kind === 'supplement') {
    if (/[?？]|如果|假如|多少|几克|建议|是否|怎么样|可能|how (?:many|much)|should/i.test(question)) return null;
    const weight = unitWeight(question, item.sportsKind);
    const weighed = weight && item.unit !== 'g' ? changeUnitWeight(item, weight) : item;
    if (/^(?:包装上写着|标签上写着|营养表|每|一[勺袋份]|1\s*(?:勺|袋|份|scoop|packet|serving)|per |serving size)/i.test(question)) {
      if (weight && !/味|品牌|牌子|系列|记录|喝了|吃了/.test(question)) return weighed;
    }
  }
  if (presetTypes.has(type)) return null;
  return proposedChange(question, item);
}

export function revisePreview(preview, operation, question) {
  const removed = ['delete_entry', 'remove_item'].includes(operation.type);
  // Model IDs refer to lines. A mistaken whole-entry route for an individual
  // dish must never clear the rest of a mixed draft or the next review.
  if (operation.type === 'delete_entry' && operation.target?.origin !== 'proposal') return null;
  const item = operation.items[0];
  // A follow-up can edit a second line of the same saved meal. Keep both
  // changes on this review so one confirmation updates the original row.
  if (preview.type === 'update' && !removed && operation.before &&
      !preview.items.some(old => old.id === item.id) && operation.target?.origin === 'proposal') {
    const beforeItems = preview.beforeItems ?? [preview.before];
    return { ...preview, question, items:[...preview.items, item], beforeItems:[...beforeItems, operation.before] };
  }
  const items = removed ? preview.items.filter(old => old.id !== item.id)
    : preview.items.map(old => old.id === item.id ? item : old);
  if (!items.length) return null;
  const prior = preview.items.find(old=>old.id===item.id);
  const amountChanged = prior && (prior.consumed!==item.consumed || prior.served!==item.served);
  const notes = preview.uncertainties?.filter(note=>
    !(removed && note.includes(item.name)) &&
    !(amountChanged && /剩|吃了|喝了|半份|一半|半杯|半碗|分之|left over|half|quarter/i.test(note)));
  return { ...preview, question, items, before: preview.before ?? operation.before,
    uncertainties: operation.uncertainties ?? notes };
}

// Group changes by entry so two fields of the same meal never compete with
// each other for the version the user opened. Unrelated actions stay ordered.
export function groupUpdates(operations) {
  const steps = [];
  for (const op of operations) {
    const row = op.type === 'update' && op.target?.row;
    const prior = row && steps.find(step => step.type === 'update' && step.target?.origin === op.target.origin &&
      step.target.row?.id === row.id);
    if (!prior) {
      steps.push({ ...op });
      continue;
    }
    const item = op.items[0];
    if (prior.items.some(i => i.id === item.id)) {
      prior.items = prior.items.map(i => i.id === item.id ? item : i);
    } else {
      prior.beforeItems = [...(prior.beforeItems ?? [prior.before]), op.before];
      prior.items = [...prior.items, item];
    }
    prior.uncertainties = [...(prior.uncertainties ?? []), ...(op.uncertainties ?? [])];
  }
  return steps;
}

// "Just the banana" can narrow the pending selection, never add an item
// to it or authorize a write. An ambiguous restriction withdraws the review.
export function narrowRemoval(question,preview) {
  if (!['delete_entry','remove_item'].includes(preview?.type)) return null;
  const q = question.normalize('NFKC').trim().toLowerCase().replace(/[。!.]+$/,'');
  const match = q.match(/^(?:不对[, ]*)?(?:请|帮我)?只(?:要)?(?:删[掉除]?|移除|去掉)(.+)$/u) ??
    q.match(/^(?:(?:just|only) (?:remove|delete)|(?:remove|delete) (?:just|only)) (?:the )?(.+)$/);
  if (!match) return null;
  const name = match[1].replace(/[, ]*(?:(?:别|不要)(?:把)?(?:这笔|这一笔|整笔|这餐|其他的?|其它的?)?(?:都|全)?(?:删掉?|删除|移除)了?|(?:其[他它]的?|剩下的)(?:都)?(?:留着|保留|别动)|keep the rest|not the (?:whole|entire) (?:meal|entry))$/,'').trim();
  const items = name ? preview.items.filter(item=>isNamed(item,name)) : [];
  if (items.length!==1 || (preview.type==='delete_entry' && preview.items.length===1)) return {cancel:true};
  return {preview:{...preview,type:'remove_item',items,question,
    target:preview.target && {...preview.target,item:items[0]}}};
}

// The last item can only be removed with an explicit whole-entry confirmation.
// Do not schedule edits and a deletion for the very same entry.
export function reviewSteps(operations, current) {
  const steps = [];
  for (const step of groupUpdates(operations)) {
    const row = step.target?.row ?? current;
    if (step.type !== 'remove_item' || !row) {
      steps.push(step);
      continue;
    }
    const previous = steps.find(s => s.type === 'remove_item' && s.target?.row?.id === row.id);
    if (previous) previous.items = [...previous.items, ...step.items];
    else steps.push(step);
  }
  for (const step of steps) {
    const row = step.target?.row ?? current;
    if (!row || !['delete_entry','remove_item'].includes(step.type)) continue;
    const items = recordItems(row);
    if (step.type === 'remove_item' && items.every(i => step.items.some(r => r.id === i.id))) step.type = 'delete_entry';
    if (step.type === 'delete_entry') step.items = items;
    if (steps.some(other => other !== step && (
      other.type === 'append' ? row.id === current?.id && step.type === 'delete_entry' :
        ['update','delete_entry','remove_item'].includes(other.type) &&
        (other.target?.row ?? current)?.id === row.id && other.items.some(i => step.items.some(r => r.id === i.id))
    ))) return null;
  }
  // Deleting a focused entry closes its detail view. Confirm any independent
  // work (e.g. saving its recipe) before leaving that screen.
  const closes = step => step.type === 'delete_entry' && current && (!step.target?.row || step.target.row.id === current.id);
  return [...steps.filter(step => !closes(step)), ...steps.filter(closes)];
}

// After our own edit, the following step must use the version we just wrote.
// Changes from another device must still fail the normal version check.
export function rebaseSteps(steps, entry) {
  if (!entry?.id) return steps;
  return steps.map(step => {
    if (step.target?.row?.id !== entry.id) return step;
    const byId = new Map(recordItems(entry).map(item => [item.id, item]));
    const target = { ...step.target, row:entry, item:byId.get(step.target.item?.id) ?? step.target.item };
    return {
      ...step, target,
      ...(step.before && { before:byId.get(step.before.id) ?? step.before }),
      ...(step.beforeItems && { beforeItems:step.beforeItems.map(i => byId.get(i.id) ?? i) }),
    };
  });
}

export function applyUpdates(row, items) {
  return items.reduce((current, item) => current && revisedRecord(current, item), row);
}

export function validPreviewItem(item) {
  if (!item?.name?.trim() || ![item.served, item.consumed, item.gramsPerUnit]
    .every(n => n == null || validAmount(n)) || !plausibleItem(item)) return false;
  if (item.kind === 'supplement') {
    return item.consumed > 0 && item.served > 0 && item.consumed <= (item.unit === 'g' ? 500 : 20)
      && (item.gramsPerUnit == null || (item.gramsPerUnit > 0 && item.gramsPerUnit <= 500));
  }
  return !(item.consumed > 5000 || item.served > 5000 ||
    (item.served != null && item.consumed > item.served));
}

export function pendingDecision(item) {
  if (item.consumed === 0 || item.servingFraction === 0) return 'delete_entry';
  if (item.label && !(item.consumed > 0)) return 'pending';
  return item.consumed > 0 || item.servingFraction > 0 ? 'confirm' : 'pending';
}

// A retry of the same confirmation should reuse earlier successful effects.
export function confirmationSteps() {
  const results = new Map();
  return (name, run) => {
    if (!results.has(name)) {
      const attempt = Promise.resolve().then(run).catch(error => {
        results.delete(name);
        throw error;
      });
      results.set(name, attempt);
    }
    return results.get(name);
  };
}
