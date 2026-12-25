import { journalAnswer } from './journalAnswer.js';
import { mealReply } from './mealAnswer.js';
import { repeatFromList } from './mealReference.js';
import { applyPortion, drinkPreset, estimateItems, supplementNames } from '../shared/journal-context.js';
import { inPeriod, previewDate, readScope } from '../shared/journal-date.js';
import { isNamed } from '../shared/catalog-names.js';
import { productKey } from '../shared/supplements.js';
import { recordItems } from '../shared/nutrition.js';
import { journalIntent } from '../shared/intent.js';
import { waterQuestion } from '../shared/action-plan.js';
import { drinkCorrection } from '../shared/entry-input.js';
import { appendToPreview, quickLog, separateMeals } from '../shared/quick-log.js';
import { mixedCorrections, portionCorrections, readChange, removalReview, removeFromPreview, restoreCorrections, unfinishedPortion } from '../shared/portion-correction.js';
import { labelCorrection, localChange, pendingDecision, revisePreview, savedRecipeChoice, unscaledServing, validPreviewItem } from '../shared/conversation.js';

function servingCount(q, item) {
  const match = q.match(/^(?:(?:1|一)\s*份\s*(?:是|等于|=)?\s*)?(\d+(?:\.\d+)?|一|两|二|半)\s*(勺|袋|scoops?|packets?)[。！!.]?$/i);
  if (!match || match[2].toLowerCase().replace(/s$/, '') !== item.unit) return null;
  const count = ({ 一:1, 两:2, 二:2, 半:.5 })[match[1]] ?? Number(match[1]);
  return count > 0 && count <= 20 ? count : null;
}

// An answer to “which one?” may use the meal time on the button. A
// conflicting date must leave the options open, not pick the only name.
export function describedChoice(question, choices, day, today) {
  const text = question.normalize('NFKC').toLowerCase().trim()
    .replace(/^(?:选|用|就是|我用的是|就要|就选|the one (?:at|from) |the )/,'').replace(/[。!.]+$/,'');
  if (!text || /[?？]/.test(text)) return null;
  const scope = choices.some(c=>c.target?.row) && readScope(text,day,today);
  const timed = scope && (scope.explicit || scope.period);
  const name = timed ? scope.text.replace(/^的?(?:那|这)?一?(?:杯|份|瓶|笔|条|个)?/,'').replace(/^one$/,'').trim() : text;
  const matches = choices.filter(match=>{
    const item = match.before ?? match.items[match.choiceIndex ?? 0];
    return !name || isNamed(item,name) || productKey(item.name)===productKey(name);
  });
  if (!matches.length) return null;
  const eligible = timed ? matches.filter(({target})=>target?.row &&
    (!scope.explicit || target.row.day===scope.day) && inPeriod(target.row,scope.period)) : matches;
  return eligible.length === 1 ? eligible[0] : false;
}

function singleItemTurn(q, item, label, preview, current) {
  const serving = preview && unscaledServing(q, item);
  if (serving) return { proposal:{ ...preview, unscaledServing:serving } };
  const units = preview?.unscaledServing && servingCount(q, item);
  if (units) return { units };
  const change = localChange(q, item, preview?.type, label) ?? drinkCorrection(item,q);
  if (change) {
    const type = current?.pending && pendingDecision(change) === 'delete_entry' ? 'delete_entry' : 'update';
    return { proposal:{ ...preview, type:type === 'delete_entry' ? type : preview?.type ?? type,
      unscaledServing:null, items:[change], before:preview?.before ?? item } };
  }
  if (item.kind !== 'water' && /^(?:把这[杯份餐顿个])?(?:设为常用|存为常用(?:饮品|餐食)?|保存(?:常用|标签)|save (?:as )?(?:a )?(?:drink |meal )?(?:shortcut|preset|usual))[。!.]?$/i.test(q)) {
    return { proposal: { type: 'preset', items: [item.kind === 'drink' ? drinkPreset(item) : { ...item, id: crypto.randomUUID() }] } };
  }
  return null;
}

// Only materialize an existing estimate or an exact local name. Do not
// reinterpret a brand, a stored entry ID or a recipe as an intake here.
function companionItems({items,others},options) {
  if (items) return items;
  if (!Array.isArray(others) || others.length>2) return null;
  const result = [];
  for (const part of others) {
    const {action,estimate} = part ?? {};
    if (action?.type!=='log' || action.id || typeof action.description!=='string') return null;
    const lines = estimate ? estimateItems(estimate,action) : quickLog(action.description,options)?.items;
    if (lines?.length!==1 || lines[0].kind!==action.kind) return null;
    const item = !estimate && action.portion ? applyPortion(lines[0],action.portion) : lines[0];
    if (!validPreviewItem(item) || !(item.consumed>0)) return null;
    result.push(item);
  }
  return result;
}

function companionTurn(q,task,options,last,intent) {
  if (task?.intent !== 'water_amount' || !task.mix) return null;
  const scope = readScope(q,options.day,options.todayDay);
  if (!scope || (scope.explicit && scope.day!==task.day) || (scope.period && scope.period!==task.period)) return null;
  const request = !intent.suppressLogOffer && readChange(scope.text);
  // A dated question about the diary still reads the saved day. Only refer
  // to the unfinished meal for a named item or a direct follow-up about it.
  const read = !scope.explicit && !scope.period && /多少|热量|蛋白质|大卡|千卡|咖啡因|碳水|脂肪|几克|都有啥|calories|protein|how (?:much|many)/i.test(q);
  if (!request && !read) return null;
  const { index } = task.mix;
  const items = companionItems(task.mix,options);
  const ask = ()=>({answer:{contextual:true,ids:[],answer:options.lang==='zh'
    ? '这顿还在等你补水量。请先告诉我喝了多少毫升水，再核对这顿的食物。'
    : 'How much water did you drink? You can check the food in this meal next.'}});
  if (!Array.isArray(items) || !items.length || items.length > 7 ||
      !Number.isInteger(index) || index < 0 || index > items.length ||
      !items.every(i=>i?.id && typeof i.name==='string' && validPreviewItem(i)) ||
      new Set(items.map(i=>i.id)).size!==items.length) return request?.foodOnly ? ask() : null;
  const preview = {type:'log',day:task.day,period:task.period,items};
  if (!request) {
    const text = q.replace(/^(?:那会儿|刚才|刚刚)(?:说的|的)/,'').replace(/(?:大概|差不多|大约)(?=多少)/,'');
    const waiting = last?.mealRead?.itemId && items.some(i=>i.id===last.mealRead.itemId);
    const reply = mealReply(text,{...options,preview,previous:waiting ? last.mealRead : null});
    if (!reply || (!reply.mealRead?.itemId && !/这顿|这餐|刚才|那会儿|this meal/i.test(q))) return null;
    const mix = {index,items};
    const zh = options.lang==='zh';
    const prompt = waterQuestion(zh,mix);
    const prefix = task.day ? task.day+' · ' : '';
    return {answer:{...reply,answer:prefix+reply.answer+(zh ? '。白水的用量还没确认。' : '. The water amount is still unconfirmed.'),
      task:{...task,mix},quickReplies:prompt.quickReplies}};
  }
  const changes = portionCorrections(q,{...options,preview});
  if (changes.length !== 1) return changes.length>1 || (request.foodOnly && !request.name) ? ask() : null;
  const [change] = changes;
  const mix = {index,items:items.map(i=>i.id === change.before.id ? change.items[0] : i)};
  const answer = waterQuestion(options.lang === 'zh',mix);
  return {answer:{...answer,task:{...task,mix}}};
}

// Leave an imprecise remainder open for clarification, but retain other
// independent corrections in the same sentence.
function unfinishedMeal(q,context) {
  const {preview,lang} = context;
  const parts = q.replace(/^(?:等一下|等下|等等|不对)[，,]\s*/,'').split(/\s*[，,、]\s*/);
  if (parts.length<2 || parts.length>8 || /[?？]/.test(q) || journalIntent(q).readOnly) return null;
  let missing;
  const edits = new Map();
  for (const part of parts) {
    const wait = unfinishedPortion(part,preview,lang);
    if (wait?.missingAmount && !missing && !edits.has(wait.missingAmount)) {
      missing = wait;
      continue;
    }
    const changes = portionCorrections(part,context);
    if (changes.length!==1 || edits.has(changes[0].before.id) || changes[0].before.id===missing?.missingAmount) return null;
    edits.set(changes[0].before.id,changes[0].items[0]);
  }
  if (!missing) return null;
  const items = preview.items.map(i=>i.id===missing.missingAmount ? {...i,consumed:null,servingFraction:null} : edits.get(i.id) ?? i);
  return {...missing,revisedPreview:{...preview,items,question:q}};
}

// Decide what one non-command turn means without network or storage access.
// A preview takes precedence over a saved item. A question can read either
// without committing the preview or abandoning an outstanding clarification.
export function planLocalTurn(q, { current, preview, task, last, rows, allRecords, draft, ...options }) {
  const { day, todayDay, settings, view } = options;
  const items = preview?.items ?? (current ? recordItems(current) : []);
  const item = items.length === 1 ? items[0] : null;
  const intent = journalIntent(q);
  // A pause leaves the draft and any later steps intact. Do not hand an
  // isolated refusal to the model as a request for a deletion or a new log.
  if ((preview || task?.intent==='water_amount') && /^(?:(?:我再想想|等一下|等等|hold on|wait)[, ]*)?(?:先别(?:记|存|保存|记录|提交)|暂时不要(?:记|存|保存)|(?:don['’]t|do not) (?:save|log|record)(?: it| this)?(?: yet)?)[。!.]*$/i.test(q.normalize('NFKC').trim())) {
    if (!preview) return {answer:{contextual:false,ids:[],answer:options.lang==='zh'
      ? '已保留这次记录，补上水量后再确认。' : 'I’ll keep this open until you add the water amount.'}};
    return {answer:{contextual:false,ids:[],answer:options.lang==='zh'
      ? '已保留预览，日记没有变动。' : 'The preview is still open. Your journal is unchanged.'}};
  }
  if (!preview && !current) {
    const companion = companionTurn(q,task,options,last,intent);
    if (companion) return companion;
    const repeat = !task && !intent.suppressLogOffer && repeatFromList(q,{...options,last,records:allRecords?.length ? allRecords : rows ?? []});
    if (repeat) return repeat;
  }
  const label = !intent.suppressLogOffer && labelCorrection(q, item);
  if (label?.invalid) return { invalidLabel:true };
  if (!item && items.length > 1 && !intent.suppressLogOffer &&
      /^(?:每(?:一)?|一|1\s*|per )(?:勺|袋|scoop|packet)/i.test(q)) {
    const dry = items.filter(i=>i.kind==='supplement');
    if (dry.length === 1) {
      const before = dry[0];
      const patch = labelCorrection(q,before);
      if (patch?.invalid) return {invalidLabel:true};
      const revised = localChange(q,before,preview?.type,patch);
      if (revised) return {correction:{type:'update',before,items:[revised],
        target:preview ? {origin:'proposal'} : {origin:'current',row:current}}};
    }
  }
  if (preview) {
    const unfinished = unfinishedPortion(q,preview,options.lang);
    if (unfinished) return unfinished;
    const revised = preview.type === 'log' && previewDate(q, preview.day ?? day, todayDay ?? day);
    if (revised) return revised.issue ? { dateIssue:revised.issue } :
      { proposal:{ ...preview, day:revised.day, period:revised.period ?? preview.period, changedDay:true } };
    const removed = removeFromPreview(q, preview);
    if (removed) {
      const proposal = revisePreview(preview, {type:'remove_item',items:[removed]}, q);
      return proposal ? { proposal } : { discard:true };
    }
  }
  if (!intent.suppressLogOffer && (preview || (current && !current.pending))) {
    const open = preview ?? { type:'append',items:[] };
    const appended = appendToPreview(q,open,options);
    if (appended) return { proposal:{ ...open, items:appended } };
  }

  const recentId = last?.isActionLog ? last.entryId : last?.mealRead?.entryId;
  const recent = !current && recentId && (allRecords?.length ? allRecords : rows)?.find(row => row.id === recentId);
  const context = { preview, current, rows, recentId, recent, allRecords, last, day, todayDay, settings, lang:options.lang };
  if (preview && /剩|没吃完|没喝完|口|finish|sips?|bites?/i.test(q)) {
    const clarification = unfinishedMeal(q,context);
    if (clarification) return clarification;
  }
  const removal = !preview && !draft && removalReview(q,context);
  if (removal) return removal;
  const changes = mixedCorrections(q, context);
  if (changes) return { changes };
  const restore = restoreCorrections(q, context);
  if (restore && !restore.length) return { unavailableVersion:true };
  const matches = restore ?? portionCorrections(q, context);
  if (matches.length === 1) return { correction:matches[0] };
  if (matches.length > 1) return { choices:matches };
  if (!current && !preview && recentId && !recent && readChange(q)) {
    return {answer:{ contextual:true, ids:[], mealRead:{entryId:recentId}, answer:options.lang === 'zh'
      ? '找不到刚才那条记录了，请重新选择要改的记录。'
      : 'I can’t find that entry anymore. Select the entry you want to change.' }};
  }
  if (item && !intent.suppressLogOffer) {
    const edit = singleItemTurn(q, item, label, preview, current);
    if (edit) return edit;
  }
  if (!preview && !current) {
    const meals = separateMeals(q,options);
    if (meals) return {meals};
    const local = quickLog(q, { ...options, task });
    if (local?.waterChoice) return { choice:local };
    if (local?.type === 'log') return { proposal:local };
    if (local?.options) return { choices:local.options, logging:true };
    if (local?.answer) return { answer:local };
  }
  const choice = !preview && savedRecipeChoice(q, task, settings);
  if (choice?.invalidChoice) return { answer:{contextual:true,ids:[],answer:options.lang==='zh'
    ? '找不到你选的配方，请发一下配方全名。' : 'I can’t find that recipe. What’s its full name?'} };
  if (choice) return { choice };
  return { answer:journalAnswer(q, {
    ...options, last, current, preview, recent, draft, rows, allRecords,
    focused:!!(current || preview || task || supplementNames[view]),
  }) };
}
