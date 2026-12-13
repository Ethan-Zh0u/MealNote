import { inPeriod, periodName, readScope, validJournalDay } from '../shared/journal-date.js';
import { isNamed } from '../shared/catalog-names.js';
import { validPreviewItem } from '../shared/conversation.js';
import { amountUnit, intake, recordItems, summarize } from '../shared/nutrition.js';
import { formatNumber, nutrientLabel, nutrientUnit } from './i18n.js';

const clean = question => question.normalize('NFKC').toLowerCase().trim().replace(/[?。!.]+$/,'');
const answer = text => ({contextual:true,ids:[],answer:text});

// An edit is tied to one record. A question about other days must never
// switch the target, even if the same product appears on both days.
export function scopeOfEdit(q,{preview,current,day,todayDay,lang}) {
  if (preview?.type!=='update') return null;
  const row = preview.target?.row ?? current;
  if (!row?.day || !/跟着(?:变|改)|也会(?:变|改)|会不会(?:也)?影响|会影响|will (?:this|that|it) (?:also )?(?:affect|change)/i.test(q)) return null;
  const other = readScope(q,day,todayDay);
  if (!other || (!other.explicit && !other.period)) return null;
  if (!other.explicit) other.day = row.day;
  if (other.day===row.day && (!other.period || !row.period || other.period===row.period)) return null;
  const when = ref=>ref.day+(periodName(ref.period,lang) ? ' '+periodName(ref.period,lang) : '');
  const before = recordItems(row);
  if (!preview.items?.length || preview.items.some(i=>!before.some(old=>old.id===i.id))) return null;
  const names = preview.items.map(i=>{
    const old = before.find(item=>item.id===i.id);
    return old.name===i.name ? i.name : old.name+' → '+i.name;
  }).join(lang==='zh'?'、':', ');
  return answer(lang==='zh' ? '确认后只会改 '+when(row)+' 那笔（'+names+'）。'+when(other)+' 的记录保持不变。'
    : 'Only the '+when(row)+' entry will change on confirmation ('+names+'). Entries for '+when(other)+' stay unchanged.');
}

// Subtract the actual amount in the open review, not a full serving.
export function withoutItem(q,items,lang) {
  const zh = q.match(/^(?:那)?(?:如果|要是|假如)(?:去掉|不算|不吃|不喝)([^,?]+?),?\s*(?:能|会)?少多少(热量|卡路里|大卡|卡|蛋白质|咖啡因|糖)$/);
  const en = q.match(/^if i (?:skipped|removed|left out) (?:the )?(.+?),? how (?:many|much) (calories|protein|caffeine|sugar) would (?:that take off|i save)(?:\? just curious,? (?:leave it in|keep it))?$/);
  if (!zh && !en) return null;
  const [,name,metric] = zh ?? en;
  const matches = items.filter(i=>isNamed(i,name));
  if (matches.length!==1) return null;
  const key = ({蛋白质:'protein',protein:'protein',咖啡因:'caffeine',caffeine:'caffeine',糖:'sugar',sugar:'sugar'})[metric] ?? 'kcal';
  const [item] = matches;
  const amount = intake(item)[key];
  if (amount==null) return null;
  const value = formatNumber(amount,lang)+' '+nutrientUnit(key,lang);
  const label = nutrientLabel(key,lang);
  return answer(lang==='zh' ? '去掉'+item.name+'，'+label+'会少 '+value+'。预览保持不变。'
    : 'Leaving out '+item.name+' would reduce '+label.toLowerCase()+' by '+value+'. The preview is unchanged.');
}

// Exact repeats copy the items that were just read. The old entry's photos,
// notifications, edit history, and storage keys do not belong to the new one.
export function repeatFromList(q,{last,records,day,todayDay=day,lang}) {
  const read = last?.dayRead;
  if (read?.list !== 'all' || !validJournalDay(read.target,todayDay) || /[?？]/.test(q)) return null;
  const dest = readScope(clean(q),day,todayDay);
  if (!dest || !/^(?:(?:请)?(?:帮|给)?我?(?:再)?(?:记|记录|来)(?:上|一下)?(?:一份|一顿|一笔)?(?:和|跟|照|按)?(?:那个|这个|刚才|[这那][顿餐份])(?:一样|相同)(?:的)?(?:[, ]*(?:吃的|喝的))?|(?:log|record) (?:the same (?:meal|thing)|that again)(?: for)?)$/.test(dest.text)) return null;
  const rows = records.filter(r=>!r.pending && r.day===read.target && inPeriod(r,read.period));
  if (rows.length !== 1 || (last.listEntryId && rows[0].id !== last.listEntryId)) {
    return {answer:answer(lang==='zh' ? '刚才的清单没法对应到一餐。请说一下要重复的餐食。'
      : 'Which meal from the list should I repeat?')};
  }
  const lines = recordItems(rows[0]);
  if (!lines.length || lines.length > 8 || lines.some(i=>!validPreviewItem(i) || !(i.consumed > 0))) return null;
  const items = lines.map(({id,original,...item})=>({...item,id:crypto.randomUUID()}));
  return {proposal:{type:'log',day:dest.day,period:dest.period,items}};
}

// Keep an identity rather than a stale calorie value. Follow-ups always
// re-read both the referenced serving and the actual confirmed day.
export function scenarioReply(question,{records,day,todayDay=day,lang,last}) {
  const q = clean(question);
  const start = q.match(/^(?:要是|假如|如果)(?:我)?(?:再)?(?:喝|吃)(一|半|整)([杯瓶份碗])(?:跟|和)(.{1,12}?)(?:一样|相同)的([^,?。]+)[, ]*(今天|昨天|今日)(?:的)?(?:总)?(热量|蛋白质|咖啡因|糖)(?:会)?(?:变成?|多|增加|到|有|是)多少(?:[?。, ]*(?:先别记|不用记|我就问问|只问问))*$/);
  const follow = q.match(/^(?:那|那么)?(?:如果|要是|换成|改成)?(?:我)?(?:只|就)?(?:吃|喝)?(半|一|整)([杯瓶份碗])(?:的话)?(?:呢|会怎样)?$/);
  const zh = lang==='zh';
  let ref = last?.scenarioRead;
  if (start) {
    const [, ,unit,when,name,date,nutrient] = start;
    const source = readScope(when,day,todayDay);
    const target = readScope(date,day,todayDay);
    if (!source || source.text || !target) return null;
    const matches = records.filter(r=>!r.pending && r.day===source.day && inPeriod(r,source.period))
      .flatMap(r=>recordItems(r).filter(i=>isNamed(i,name)).map(i=>({entryId:r.id,itemId:i.id})));
    if (matches.length !== 1) return answer(zh ? '没法确定你指的是哪一份。请告诉我具体的份量。'
      : 'Which serving do you want to use for this estimate?');
    ref = {...matches[0],target:target.day,unit,key:({热量:'kcal',蛋白质:'protein',咖啡因:'caffeine',糖:'sugar'})[nutrient]};
  } else if (!follow || !ref || ref.unit!==follow[2]) return null;
  if (!validJournalDay(ref.target,todayDay) || !['kcal','protein','caffeine','sugar'].includes(ref.key)) return null;
  const source = records.find(r=>!r.pending && r.id===ref.entryId);
  const item = source && recordItems(source).find(i=>i.id===ref.itemId);
  const size = item?.portionSize ?? item?.served;
  if (!(size>0) || amountUnit(item)!==(/[杯瓶]/.test(ref.unit) ? 'mL' : 'g')) {
    return answer(zh ? '找不到原来的整份用量了，请告诉我具体份量。' : 'I need the original serving size to estimate this.');
  }
  const portion = (start ?? follow)[1]==='半' ? size/2 : size;
  const extra = intake(item,portion)[ref.key];
  const saved = summarize(records.filter(r=>!r.pending && r.day===ref.target))[ref.key];
  const label = nutrientLabel(ref.key,lang);
  if (extra==null || saved.value==null) return answer(zh ? label+'数据不全，暂时算不出合计。' : 'There is not enough data to total '+label+'.');
  const known = saved.known<saved.total ? zh ? '已知' : 'known ' : '';
  const what = item.name+' '+formatNumber(portion,lang)+' '+amountUnit(item);
  const value = n=>formatNumber(n,lang)+' '+nutrientUnit(ref.key,lang);
  const math = value(saved.value)+' + '+value(extra)+' ≈ '+value(saved.value+extra);
  return {...answer(ref.target+' · '+known+label+' '+math+(zh ? '。其中 '+what+' 只是试算，未计入日记。'
    : '. '+what+' is hypothetical and has not been logged.')),scenarioRead:ref};
}
