import { dayReply, nutrientQuery } from './dayAnswer.js';
import { recordItems } from '../shared/nutrition.js';
import { mealReply } from './mealAnswer.js';
import { projectEdit } from '../shared/journal-context.js';
import { rangeReply } from './rangeAnswer.js';
import { scenarioReply, scopeOfEdit } from './mealReference.js';

// The open editor and the subject of a question are independent. In particular,
// "and protein?" after a daily total still means the day, even during review.
export function journalAnswer(question, { last, current, preview, recent, draft, day, todayDay,
  rows, allRecords, settings, lang, focused }) {
  const records = allRecords?.length ? allRecords : rows ?? [];
  const effect = scopeOfEdit(question,{preview,current,day,todayDay,lang});
  if (effect) return effect;
  const scenario = scenarioReply(question,{records,day,todayDay,lang,last});
  if (scenario) return scenario;
  const range = rangeReply(question,{today:todayDay ?? day,records,lang,previous:last?.rangeRead});
  if (range) return range;
  const previous = last?.mealRead ?? (last?.isActionLog && !current && {entryId:last.entryId});
  if (!preview && previous?.entryId) {
    const target = current ?? recent;
    const follow = question.normalize('NFKC').trim().toLowerCase().replace(/[?。!.]+$/,'')
      .replace(/^(?:那么?|what about |how about )/,'');
    const refers = /^(?:这|那)(?:一)?(?:杯|瓶|顿|餐|条)|^刚才|^this (?:meal|drink)|^that (?:meal|drink)/.test(question);
    if ((refers || nutrientQuery(follow)) && (target?.id !== previous.entryId ||
        (previous.itemId && !recordItems(target).some(item => item.id === previous.itemId)))) {
      return { contextual:true, ids:[], mealRead:previous, answer:lang === 'zh'
        ? '找不到刚才那一项了，请重新选择记录。' : 'I can’t find that item anymore. Select the entry again.' };
    }
  }
  const daily = () => {
    const edited = preview?.type === 'update' && (preview.target?.row ?? current);
    const saved = edited && records.find(row=>row.id===edited.id && !row.pending);
    const projection = saved && saved.revision===edited.revision && projectEdit(saved,preview.items);
    return dayReply(question, { day, todayDay, settings, lang, focused,
      records, previous:last?.dayRead, projection });
  };
  const meal = () => mealReply(question, { current, preview, recent, draft, lang, day,
    previous });
  return last?.dayRead ? daily() ?? meal() : meal() ?? daily();
}
