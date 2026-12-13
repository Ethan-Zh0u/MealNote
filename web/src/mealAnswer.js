import { amountUnit, intake, nutrients, recordItems, summarize } from '../shared/nutrition.js';
import { isNamed } from '../shared/catalog-names.js';
import { projectEdit } from '../shared/journal-context.js';
import { withoutItem } from './mealReference.js';
import { nutrientQuery } from './dayAnswer.js';
import { formatNumber, nutrientLabel, nutrientUnit } from './i18n.js';

// Questions about an edit must use the full meal including the new portions.
// The proposed changes have not been committed and never affect daily totals.
function viewOf(base, preview) {
  if (!preview) return base;
  if (preview.type === 'log') return { items:preview.items };
  if (preview.type === 'append') return { items:[...(base ? recordItems(base) : []), ...preview.items] };
  if (preview.type !== 'update') return null;
  const source = preview.target?.row ?? base;
  if (!source) return { items:preview.items };
  const projected = projectEdit(source,preview.items);
  return projected && {items:projected.items};
}

function portionSubject(text, items, previous) {
  let q = text.replace(/^(?:那么|那(?!天|一?[顿餐杯瓶碗份]))/, '').replace(/呢$/, '');
  const scope = q.match(/^(?:刚才|刚记的|刚刚)?(?:这|那)一?(顿饭?|餐饭?|份|碗|杯|瓶)(?:里|的)?/);
  if (scope) q = q.slice(scope[0].length);
  const cup = /杯|瓶/.test(scope?.[1]);
  const portion = q.match(/^(.*?)(?:我)?(?:刚才|这次)?(?:实际)?(吃了|喝了|还?剩(?:下|了)?|整[份瓶杯])(?:有|是)?多少(克|毫升)?(.*?)$/);
  const left = q.match(/^how much(?: (?:of )?(?:the )?(.+?))? (?:is|was) left$/);
  const actual = q.match(/^how much(?: (?:of )?(?:the )?(.+?))? did i (eat|drink)$/);
  if (!portion && !left && !actual || portion?.[1] && portion[4]) return null;
  const name = (portion?.[1] || portion?.[4] || left?.[1] || actual?.[1] || '').trim();
  const verb = portion?.[2] ?? actual?.[2];
  const whole = /^整/.test(verb);
  const drink = cup || /喝|drink|杯|瓶/.test(verb) || portion?.[3] === '毫升';
  const food = /吃|eat/.test(verb) || portion?.[3] === '克';
  if (food && drink) return null;
  let choices = items.filter(i => {
    const liquid = ['drink','water'].includes(i.kind);
    return (!name || isNamed(i,name)) && (!drink || liquid) && (!food || !liquid) &&
      (!portion?.[3] || amountUnit(i) === (drink ? 'mL' : 'g'));
  });
  if (!name && !scope && previous?.itemId && choices.some(i=>i.id === previous.itemId))
    choices = choices.filter(i=>i.id === previous.itemId);
  if (choices.length !== 1) return null;
  return { item:choices[0], whole, remaining:!!left || /剩/.test(verb) };
}

function portionAnswer({ item, whole, remaining }, pending, lang) {
  const zh = lang === 'zh';
  const n = v => formatNumber(v, lang);
  if (whole) return item.served == null ? (zh ? '还不知道整份有多少。' : 'The serving size is unknown.')
    : item.name + (zh ? ' · 整份 ' : ' · Full serving ') + n(item.served) + ' ' + amountUnit(item);
  if (!remaining) {
    if (pending) return zh ? '这杯还没确认实际饮用量。你喝了多少毫升？'
      : 'The amount is still unconfirmed. How many mL did you drink?';
    if (item.consumed != null) return item.name + ' · ' + n(item.consumed) + ' ' + amountUnit(item);
    if (item.servingFraction != null) return item.name + ' · ' + n(item.servingFraction) +
      (zh ? item.kind === 'drink' ? ' 杯' : ' 份' : ' servings');
    return zh ? '还没有确认实际份量。' : 'No confirmed portion yet.';
  }
  if (item.kind === 'supplement' && item.unit !== 'g') return zh
    ? '日记记录了本次用量。要算剩余量，还需要知道原有多少。'
    : 'The journal has your intake. How much did you start with?';
  if (pending || item.served == null || item.consumed == null) return zh
    ? '这餐还缺整份或实际份量。' : 'The serving size or the amount eaten is missing.';
  const left = n(item.served - item.consumed) + ' ' + amountUnit(item);
  return zh ? '日记里剩下 ' + left + '。' : left + ' left in this entry.';
}

function readSubject(text, items, previous) {
  const follow = /^(?:那么|那(?!天|一?[顿餐杯瓶碗份])|what about |how about )|呢$/.test(text);
  let q = text.replace(/^(?:那么|那(?!天|一?[顿餐杯瓶碗份])|what about |how about )/,'').trim();
  const full = /整[杯瓶份]|\b(?:whole|full) (?:drink|cup|bottle|serving)\b/.test(q);
  const actual = /实际|吃了|喝了|did i|have i/.test(q);
  if (full && actual) return null;
  if (full) q = q.replace(/([这那][杯瓶份])?整([杯瓶份])(?:的)?/,(_,scope,unit)=>scope || '这'+unit)
    .replace(/ (?:is )?in (?:(?:this|that|the) )?(?:full|whole) (?:cup|drink|bottle)\b/,' in this drink')
    .replace(/ (?:is )?in (?:(?:this|that|the) )?(?:full|whole) serving\b/,' in this meal');
  q = q.replace(/^(?:我)?(?:实际)?(?=喝了|吃了|摄入)/,'');
  const whole = /^(?:刚才|刚记的|刚刚)?(?:这|那)一?(?:顿饭?|餐饭?|份|碗|条记录)| (?:in|for) (?:this|that|my last) meal$/;
  const cup = /^(?:刚才|刚记的|刚刚)?(?:这|那)一?(?:杯|瓶)| (?:in|for) (?:this|that) (?:drink|cup)$/;
  const explicit = whole.test(q) || cup.test(q);
  const drink = cup.test(q);
  q = q.replace(whole,'').replace(cup,'').replace(/^(?:里面?|的)/,'').trim();
  const inItem = q.match(/^(.+?) (?:in|for) (?:the |my )?(.+)$/);
  let matches;
  if (inItem) {
    matches = items.filter(item => isNamed(item, inItem[2]));
    q = inItem[1];
  } else if (!nutrientQuery(q)) {
    // Use the same nutrient names and item aliases as corrections. A partial
    // brand or an extra instruction must not become a confident local answer.
    for (let end = Math.min(q.length, 100); end > 0; end--) {
      const rest = q.slice(end).trim().replace(/^(?:的|里|含)/,'');
      if (!nutrientQuery(rest) && !(follow && /^(?:呢)?$/.test(rest))) continue;
      const name = q.slice(0, end).replace(/^the /,'').trim();
      if (!name) continue;
      const candidates = items.filter(item => isNamed(item, name));
      if (candidates.length) {
        matches = candidates;
        q = rest;
        break;
      }
    }
  }
  if (!matches && drink) matches = items.filter(item => item.kind === 'drink' || item.kind === 'water');
  if (!explicit && !matches && previous?.itemId && (follow || nutrientQuery(q))) {
    matches = items.filter(i => i.id === previous.itemId);
  }
  const keys = !q.replace(/呢$/,'') && follow && (matches || explicit) ? previous?.keys : nutrientQuery(q);
  if (!keys?.length || keys.some(key => !nutrients.some(([name]) => key === name))) return null;
  if (matches && matches.length !== 1) return null;
  const entire = full || (!explicit && !actual && previous?.whole && matches?.[0]?.id === previous.itemId);
  const item = matches?.[0] ?? (entire && items.length === 1 ? items[0] : undefined);
  if (entire && !item) return null;
  return { keys, item, whole:entire, explicit:explicit || !!matches || follow };
}

function mealBreakdown(q,items,preview,lang) {
  const actual = /^(?:那|所以)?(?:我)?实际(?:上)?(?:吃进去|吃下去|吃|喝|摄入)了?多少(?:呢)?$/.test(q);
  const detail = q.match(/^(?:我想知道|帮我算算|现在)?(?:这[顿餐]|这些)?(?:加起来|一共|合计|总共)?(?:大概|约)?(?:有)?多少(蛋白质?|热量|大卡|千卡|卡|咖啡因|糖|碳水|脂肪)(?:[, ]*(?:分别|每项|每样|各自)(?:怎么|咋)(?:算|算出来)的|[, ]*([^,]+?)(?:算上了没(?:有)?|算上没有|算进去了吗|有没有算进去))$/);
  if (!actual && !detail) return null;
  const key = actual ? 'kcal' : nutrientQuery(detail[1])?.[0];
  if (!key) return null;
  const asked = detail?.[2];
  if (asked && !items.some(i=>isNamed(i,asked) || (asked==='牛奶' && /^(?:全脂|纯|脱脂)?牛奶(?:\s*\d+\s*(?:ml|毫升))?$/i.test(i.name)))) return null;
  const zh = lang==='zh';
  const summary = summarize([{items}])[key];
  const partial = summary.known < summary.total || items.some(i=>i.consumed==null && i.servingFraction==null);
  const known = partial && summary.known ? zh ? '已知' : 'known ' : '';
  const metric = value=>value==null ? (zh ? '未知' : 'unknown') : formatNumber(value,lang)+' '+nutrientUnit(key,lang);
  const title = preview ? zh ? '这餐预览' : 'Meal preview' : zh ? '这餐' : 'This meal';
  const total = title+' · '+known+nutrientLabel(key,lang)+' '+metric(summary.known ? summary.value : null);
  const lines = items.map(i=>portionAnswer({item:i},false,lang)+' · '+metric(intake(i)[key]));
  return {contextual:true,ids:[],answer:[total,...lines].join('\n'),mealRead:{keys:[key]}};
}

export function mealReply(question, { current, preview, recent, previous, draft, lang, day }) {
  const base = current ?? (preview ? null : recent);
  const target = viewOf(base, preview);
  if (!target) return null;
  let q = question.normalize('NFKC').trim().toLowerCase().replace(/[?。!.]+$/,'').trim();
  if (preview) q = q.replace(/^(?:先别保存[, ]*)?(?:(?:按|照)(?:现在|目前|刚才)?(?:这个|这份|这样|这么)(?:来)?算(?:一下|下)?|算(?:一下|下)?(?:现在)?(?:这样|这份|这顿))[, ]*/,'这餐');
  if (/今天|今日|昨天|昨日|前天|当天|那天|这一天|全天|\b(?:today|yesterday|that day)\b/.test(q)) return null;
  const items = recordItems(target);
  const zh = lang === 'zh';
  const hypothetical = preview && withoutItem(q,items,lang);
  if (hypothetical) return hypothetical;
  const details = !target.pending && (preview || current) && mealBreakdown(q,items,preview || draft,lang);
  if (details) return details;
  const reply = { contextual:true, ids:[] };
  if (preview && /^(?:(?:请)?(?:帮我)?(?:看看|看一下|说说)?(?:现在|目前)?(?:都)?(?:有)?(?:哪些|什么|啥)(?:东西|项目|记录)?(?:还没|待|要|准备)保存|(?:这顿|这餐|草稿)(?:里)?(?:现在)?(?:都)?有(?:什么|哪些|啥)|what(?:'s| is) (?:in (?:my |the )?(?:draft|preview)|pending|waiting to be saved))$/.test(q)) {
    const lines = items.map(i=>i.name + ' ' + (i.consumed != null ? formatNumber(i.consumed,lang)+' '+amountUnit(i)
      : zh ? '份量待确认' : 'portion unconfirmed'));
    return {...reply,answer:(zh ? '待保存的这餐有' : 'Meal preview · ') + lines.join(zh ? '、' : ', ')};
  }
  const sameEntry = !previous?.entryId || previous.entryId === target.id;
  const portion = portionSubject(q, items, sameEntry ? previous : null);
  if (portion) return { ...reply, answer:portionAnswer(portion,target.pending,lang),
    mealRead:{ entryId:target.id, itemId:portion.item.id, ...(portion.whole && {whole:true}) } };
  const read = readSubject(q, items, sameEntry ? previous : null);
  if (!read || (!read.explicit && !current && !preview && !previous)) return null;
  const { item, keys, whole } = read;
  const mealRead = { keys, itemId:item?.id, entryId:target.id, ...(whole && {whole:true}) };
  if (target.pending && !whole) return { ...reply, mealRead, answer:zh ? '这杯还没确认用量。你实际喝了多少？' : 'How much of this drink did you have?' };
  const total = summarize(whole ? [{...item,pending:false,consumed:item.served,servingFraction:1}] : item ? [item] : [target]);
  const label = (item?.name ?? (zh ? '这餐' : 'This meal')) +
    (whole ? zh ? ['water','drink'].includes(item.kind) ? '整杯' : '整份' : ' (full serving)' : '');
  const title = draft || preview ? (zh ? label + '预览' : label + ' (preview)')
    : target.day && target.day !== day ? target.day + ' · ' + label : label;
  const values = keys.map(key => {
    const metric = total[key];
    const name = nutrientLabel(key,lang);
    if (!metric.known) return name + (zh ? '未知' : ' unknown');
    const incomplete = !item && items.some(i=>i.consumed==null && i.servingFraction==null);
    const prefix = metric.known < metric.total || incomplete ? (zh ? '已知' : 'Known ') : '';
    return prefix + name + ' ' + formatNumber(metric.value,lang) + ' ' + nutrientUnit(key,lang);
  });
  if (target.pending) values.push(zh ? '实际饮用量待确认，未计入日记' : 'Intake unconfirmed and excluded from totals');
  return { ...reply, answer:[title,...values].join(' · '), mealRead };
}
