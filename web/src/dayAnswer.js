import { amountUnit, recordItems, summarize } from '../shared/nutrition.js';
import { isNamed } from '../shared/catalog-names.js';
import { formatNumber, nutrientLabel, nutrientUnit } from './i18n.js';
import { inPeriod, periodName, readScope, validJournalDay } from '../shared/journal-date.js';

const metricNames = {
  kcal:['热量','卡路里','千卡','大卡','卡','能量','calories','kcal'],
  protein:['蛋白质','蛋白','protein'], carbs:['碳水','碳水化合物','carbs','carbohydrates'],
  fat:['脂肪','fat'], sugar:['糖','糖分','糖量','sugar'], fiber:['膳食纤维','纤维','fiber','fibre'],
  sodium:['钠','sodium'], caffeine:['咖啡因','caffeine'], creatine:['肌酸','creatine'],
  fluid:['水','饮水','喝水','饮水量','喝水量','液体','液体摄入','water','fluid','fluids','hydration'],
  plain:['白水','纯水','plain water'],
};
const byName = new Map(Object.entries(metricNames).flatMap(([key, names])=>names.map(name=>[name,key])));

function listRequest(text, period) {
  const q = text.replace(/^(?:请)?(?:帮我|跟我)?(?:查一下|看看|查看|说说|回顾一下)?(?:我)?(?:的)?(?:实际上|实际|到底)?(?:都)?/,'')
    .replace(/(?:来着|呢|啊|呀)$/,'').replace(/\s+/g,' ').trim();
  if (/^(?:还)?有(?:哪些|什么|几杯)?(?:待确认|没确认|未确认)的(?:饮品|饮料)(?:吗)?$/.test(q) ||
      /^(?:are there any|what|which) (?:pending|unconfirmed) drinks(?: are there)?$/.test(q)) return 'pending';
  if (/^(?:喝(?:了|过)|饮用(?:了|过))(?:点|些)?(?:什么|啥|哪些)(?:饮品|饮料|水)?$/.test(q) ||
      /^what (?:did i drink|have i drunk)$/.test(q)) return 'drinks';
  if (/^(?:吃(?:了|过|的)(?:什么|啥)?[,、和]?(?:喝(?:了|过|的))?|吃喝了|记(?:录)?(?:了|过)|有)(?:点|些)?(?:什么|啥|哪些)(?:记录|东西|食物)?$/.test(q) ||
      /^(?:饮食|餐食)?记录(?:清单|明细)$/.test(q) ||
      /^what (?:did i (?:eat|have|log|eat and drink)|have i (?:had|eaten|logged))$/.test(q) ||
      (period && /^(?:吃的什么|what did i have for)$/.test(q))) return 'all';
  return null;
}

function fluidGoal(q) {
  const [first, second, ...rest] = q.split(/\s*[,?。]\s*/);
  if (rest.length || (second !== undefined && nutrientQuery(first)?.join() !== 'fluid')) return null;
  const line = second ?? first;
  const goal = line.match(/^(?:离|距离)?(?:饮水|喝水)?(?:(\d+(?:\.\d+)?)(毫升|ml|升|l)(?:的)?)?目标(?:还)?差多少(?:水|毫升)?$/);
  if (!goal && !/^(?:(?:饮水|喝水)(?:还)?差多少(?:水|毫升)?|还差多少水|还要喝多少水才能(?:达到|完成)(?:饮水)?目标|(?:水喝|喝水|饮水)(?:得)?够了?吗|(?:饮水|喝水)目标(?:达到|完成)了?吗|还差多少到(?:饮水)?目标)$/.test(line) &&
      !/^(?:how much water (?:do i have left|until (?:my )?goal)|water remaining|did i (?:meet|reach) my (?:water|fluid) goal)$/.test(line)) return null;
  const target = goal?.[1] ? Number(goal[1]) * (['升','l'].includes(goal[2]) ? 1000 : 1) : undefined;
  if (target !== undefined && !(target > 0 && target <= 100000)) return null;
  return {keys:second ? ['fluid','remaining'] : ['remaining'],...(target && {goal:target})};
}

// Accept an exact journal name or catalogue alias, never a substring of
// another drink or a product the user is only asking about hypothetically.
function productQuery(q, rows, target, previous) {
  const exact = (name,unit) => !!name && rows.some(row=>row.day===target &&
    recordItems(row).some(i=>isNamed(i,name) && (!unit || amountUnit(i)===unit)));
  const other = previous?.product && previous.keys && q.replace(/呢$/,'');
  if (other && exact(other)) return {product:other,keys:previous.keys};
  const portion = q.match(/^(?:一共|总共)?(?:喝|吃|用)了多少(?:克|毫升)?(.+?)呢?$/)
    ?? q.match(/^(.+?)(?:一共|总共)?(?:吃|喝|用)了多少(?:克|毫升)?呢?$/)
    ?? q.match(/^how much (.+?) did i (?:eat|drink|have)$/);
  const unit = /多少克/.test(q) ? 'g' : /多少毫升/.test(q) ? 'mL' : null;
  if (portion && exact(portion[1],unit)) return {product:portion[1],keys:['amount']};
  const inItem = q.match(/^(.+?) (?:in|for) (?:the |my )?(.+)$/);
  if (inItem && exact(inItem[2]) && nutrientQuery(inItem[1])) {
    return {product:inItem[2],keys:nutrientQuery(inItem[1])};
  }
  for (let end=Math.min(q.length-1,100);end>0;end--) {
    const keys = nutrientQuery(q.slice(end).trim().replace(/^(?:的|里|含)/,''));
    if (!keys || keys.includes('plain') || keys.includes('fluid')) continue;
    const product = q.slice(0,end).trim();
    if (exact(product)) return {product,keys};
  }
  return null;
}

function parseRead(question, day, today, focused, previous, records) {
  let q = question.normalize('NFKC').trim().toLowerCase().replace(/[?.。!]+$/, '').trim();
  q = q.replace(/^(?:算了|其实)?(?:我)?没(?:有)?[吃喝],\s*(?=(?:今天|昨天|昨晚|今早|前天))/,'');
  // The period in “add that to the morning cup” is a reference, not
  // a filter on the requested daily total.
  const combined = q.match(/^(?:跟|和|加上)(?:早上|下午|中午|晚上|上午)(?:的)?那杯(?:一起|加起来|合起来)?[, ]*(今天|昨天|前天)(.+)$/);
  if (combined) q = combined[1]+combined[2];
  const zh = /[\u3400-\u9fff]/.test(q);
  const scope = readScope(q,day,today);
  if (!scope) return null;
  const relative = scope.text.match(/当天|这一天|全天|那一?天|那一?整天|\bthat day\b/)?.[0];
  if (relative && scope.explicit) return null;
  const date = scope.explicit || !!relative;
  const followUp = previous && (/^(?:那(?:么)?|how about |what about )|呢$/.test(q) ||
    (!date && (scope.period || nutrientQuery(q))));
  if (!date && !scope.period && focused && !followUp) return null;
  const refersBack = date ? /^(?:那一?(?:整)?天|that day|全天)$/.test(relative) : followUp;
  const target = refersBack && validJournalDay(previous?.target, today) ? previous.target : scope.day;
  const period = scope.period ?? (!date && followUp ? previous.period : undefined);
  const anchor = { target, ...(period && {period}) };
  q = relative ? scope.text.replace(relative,'').trim() : scope.text;
  if (followUp) {
    q = q.replace(/^(?:那么?|how about|what about)\s*/, '');
    if ((date || scope.period) && /^(?:的?呢)?$/.test(q)) {
      if (previous.list) return { ...anchor, list:previous.list };
      const product = relative !== '全天' && previous.product;
      if (previous.keys?.length && previous.keys.every(key => Object.hasOwn(metricNames,key) || key === 'remaining' || (product && key==='amount')))
        return { ...anchor, keys:previous.keys, ...(previous.goal && {goal:previous.goal}), ...(product && {product}) };
    }
  }
  const list = listRequest(q,period);
  if (list) return { ...anchor, list };
  q = zh ? q.replace(/\s+/g,'').replace(/^(?:请)?(?:帮我)?(?:查一下|看看|查看)?(?:我)?(?:的)?(?:到底|实际(?:上)?|从早到现在)?/,'')
    : q.replace(/\s+/g,' ').replace(/^my /,'');
  const cups = q.match(/^这([一两二三四五\d])杯(?:一共|总共)?(?:有)?多少(咖啡因|热量|糖|蛋白质)了?$/);
  if (cups) {
    const count = ({一:1,两:2,二:2,三:3,四:4,五:5})[cups[1]] ?? Number(cups[1]);
    const drinks = records.filter(r=>!r.pending && r.day===target && inPeriod(r,period)).flatMap(recordItems)
      .filter(i=>['drink','water'].includes(i.kind));
    if (drinks.length === count) return {...anchor,drinksOnly:true,keys:nutrientQuery(cups[2])};
    return null;
  }
  const goal = !period && fluidGoal(q);
  if (goal) return { target, ...goal };
  if (zh) {
    if (/(?:记|喝|吃|摄入)(?:录|入)?了?/.test(q) &&
      !/多少|几克|几毫升|总量|饮水量|喝水量|摄入量|呢$/.test(q)) return null;
  }
  const keys = nutrientQuery(q);
  if (!keys && (date || scope.period || followUp || !focused)) {
    const named = productQuery(q,records,target,followUp && previous);
    if (named) return { ...anchor,...named };
  }
  if (keys && !date && followUp && previous.product && !keys.includes('plain') && !keys.includes('fluid')) {
    return { ...anchor,keys,product:previous.product };
  }
  const drinksOnly = !date && followUp && (previous.list === 'drinks' || previous.drinksOnly);
  return keys ? { ...anchor, keys, ...(drinksOnly && {drinksOnly:true}) } : null;
}

// Shared vocabulary for the journal, a selected entry and an unsaved review.
// The caller resolves the date or item first, so no scope gets silently lost.
export function nutrientQuery(text) {
  const q = text.replace(/^(?:一共|总共|共|已经|累计|总计)?(?:摄入|记录|喝|吃|吃下|喝下|有)?了?(?:多少|几克|几毫升)?/,'')
    .replace(/(?:一共|总共|共|总计|总量|摄入量|摄入了|摄入|有)?(?:是|有)?(?:多少|几克|几毫升)?(?:呢|啊|呀)?$/,'')
    .replace(/^how (?:much|many) /,'').replace(/^(?:total|logged) /,'')
    .replace(/ (?:did i (?:drink|log|eat|have|consume)|have i (?:logged|eaten|had|consumed|drunk)|intake|total)$/,'');
  const keys = q.split(/\s*(?:和|与|、|,|及|\band\b)\s*/).map(name=>byName.get(name));
  if (!keys.length || keys.some(k=>!k)) return null;
  return [...new Set(keys)];
}

function cupReference(question,day,today,records,lang) {
  const scope = readScope(question.normalize('NFKC').trim().replace(/[?.。!]+$/,''),day,today);
  if (!scope || (!scope.explicit && !scope.period) ||
      !/^(?:那|那么)?的?(?:还是原来)?[这那]一?[杯瓶](?:呢|吧|吗|是什么|喝了多少|是什么来着)$/.test(scope.text)) return null;
  const list = records.filter(row=>!row.pending && row.day===scope.day && inPeriod(row,scope.period))
    .flatMap(row=>recordItems(row).filter(i=>i.kind==='drink'||i.kind==='water').map(item=>({row,item})));
  const title = scope.day+(scope.period ? ' '+periodName(scope.period,lang) : '');
  const read = {target:scope.day,period:scope.period,list:'drinks'};
  if (list.length !== 1) return {contextual:true,ids:[],dayRead:read,answer:describe(read,records,{},lang)};
  const [{row,item}] = list;
  const amount = item.consumed != null ? formatNumber(item.consumed,lang)+' '+amountUnit(item)
    : lang==='zh' ? '份量未知' : 'portion unknown';
  return {contextual:true,ids:[],mealRead:{entryId:row.id,itemId:item.id},answer:title+' · '+item.name+' '+amount};
}

export function dayReply(question, { day, todayDay = day, records, settings = {}, lang, focused = false, previous, projection }) {
  const cup = cupReference(question,day,todayDay,records,lang);
  if (cup) return cup;
  const together = projection && readScope(question.normalize('NFKC').replace(/[?!.。]+$/,''),day,todayDay);
  const pair = together?.period && (!together.explicit || together.day===projection.day) &&
    /^(?:算上|加上|连同)(?:的?那杯)?[, ]*(?:合计|一共|总共|加起来)(?:有|喝了)?多少(?:毫升|ml|水)$/i.test(together.text);
  const drinks = pair && records.filter(row=>!row.pending && row.day===projection.day)
    .flatMap(row=>recordItems(row).filter(i=>i.kind==='drink'||i.kind==='water').map(()=>row));
  const exactPair = pair && drinks.length===2 && drinks.some(row=>row.id===projection.id) &&
    drinks.some(row=>row.id!==projection.id && inPeriod(row,together.period));
  const read = exactPair ? {target:projection.day,keys:['fluid'],drinksOnly:true}
    : parseRead(question, day, todayDay, focused, previous, records);
  if (!read) return null;
  let answer = describe(read, records, settings, lang);
  if (projection?.day === read.target && read.keys && inPeriod(projection,read.period) &&
      !/已(?:经)?(?:保存|记录|计入)|实际记|(?:actually )?(?:saved|logged)/i.test(question)) {
    const projected = describe(read,records.map(r=>r.id===projection.id ? projection : r),settings,lang);
    if (projected !== answer) answer = lang==='zh' ? '已保存 · '+answer+'\n确认后 · '+projected
      : 'Saved · '+answer+'\nAfter confirmation · '+projected;
  }
  const listed = read.list==='all' && records.filter(r=>r.day===read.target && !r.pending && inPeriod(r,read.period));
  return { answer, dayRead: read, contextual:true, ids:[], ...(listed.length===1 && {listEntryId:listed[0].id}) };
}

export function answerDayQuestion(question, options) {
  return dayReply(question, options)?.answer ?? null;
}

function describe(read, records, settings, lang) {
  const { target, keys, period, list } = read;
  const zh = lang === 'zh';
  let title = target + (period ? ' ' + periodName(period,lang) : '');
  let rows = records.filter(row=>row.day === target && !!row.pending === (list === 'pending') && inPeriod(row,period));
  if (read.product) {
    rows = rows.flatMap(recordItems).filter(item=>isNamed(item,read.product));
    title += ' · ' + (rows[0]?.name ?? read.product);
    if (!rows.length) return title + (zh ? ' 没有已确认的记录。' : ' · No confirmed entries.');
    if (keys.includes('amount')) {
      const unit = amountUnit(rows[0]);
      if (rows.some(item=>item.consumed == null || amountUnit(item)!==unit)) {
        return title + (zh ? ' 份量不全或单位不同，无法合计。' : ' · Missing amounts or mixed units. No total available.');
      }
      return title + ' · ' + formatNumber(rows.reduce((sum,item)=>sum+item.consumed,0),lang) + ' ' + unit;
    }
  }
  if (list === 'pending') {
    const drinks = rows.flatMap(recordItems).filter(i=>i.kind==='drink'||i.kind==='water').map(i=>i.name);
    if (!drinks.length) return title + (zh ? ' 没有待确认的饮品。' : ' · No pending drinks.');
    return title+' · '+drinks.join(zh?'、':', ')+(zh ? ' 待确认，未计入饮水量。' : ' pending, excluded from fluid totals.');
  }
  const drinksOnly = list === 'drinks' || read.drinksOnly;
  if (drinksOnly) rows = rows.map(row=>({items:recordItems(row).filter(i=>i.kind==='drink'||i.kind==='water')}))
    .filter(row=>row.items.length);
  if (!rows.length) return drinksOnly
    ? (zh ? title+' 还没有已确认的饮水或饮品记录。' : 'No confirmed water or drinks for '+title+'.')
    : (zh ? title+' 还没有已确认的记录。' : 'No confirmed entries for '+title+'.');
  if (list) {
    const entries = rows.flatMap(recordItems).map(item=>{
      const portion = item.consumed != null ? formatNumber(item.consumed,lang)+' '+amountUnit(item)
        : item.servingFraction != null ? formatNumber(item.servingFraction,lang)+(zh?' 份':' servings')
        : zh ? '份量未知' : 'portion unknown';
      return item.name+' '+portion;
    });
    return title+' · '+entries.join(zh?'、':', ');
  }
  const metrics = summarize(rows);
  const volume = n => formatNumber(n, lang)+' mL';
  const goal = read.goal ?? settings.waterGoal;
  const combined = keys.includes('fluid') && keys.includes('remaining');
  const liquids = rows.flatMap(recordItems);
  const plain = summarize(liquids.filter(item=>item.kind==='water')).fluid;
  const drinks = summarize(liquids.filter(item=>item.kind==='drink')).fluid;
  const result = keys.map(key => {
    if (key === 'plain') return (zh ? '白水 ' : 'Plain water ') + (plain.value == null ? (zh?'未知':'unknown') : volume(plain.value));
    if (key === 'fluid' || key === 'remaining') {
      const { value, known, total } = metrics.fluid;
      if (key === 'remaining' && !(goal > 0))
        return zh ? '还没设置饮水目标。可以到饮水记录里设置。' : 'No goal set yet. You can set one in the water log.';
      if (key === 'remaining' && combined && (!known || known < total)) return null;
      if (!known) return total ? (zh ? '水量未知，有饮品还没填容量。' : 'Fluid volume is unknown. A drink is missing its volume.')
        : (zh ? '还没有记录白水或饮品。' : 'No water or drinks logged.');
      const partial = known < total;
      if (key === 'remaining' && !partial) {
        const left = Math.max(0,goal-value);
        if (!left) return zh ? '已达到饮水目标。' : 'You’ve reached your fluid goal.';
        if (combined) return zh ? '离目标还差 '+volume(left)+'。' : volume(left)+' to your goal.';
        return zh ? '已记录 '+volume(value)+'，离目标还差 '+volume(left)+'。'
          : volume(value)+' logged, '+volume(left)+' to your goal.';
      }
      const split = (zh ? '白水 ' : 'plain water ') + volume(plain.value ?? 0) + (zh?'，饮品 ':', drinks ') +
        (drinks.value == null ? (zh?'未知':'unknown') : volume(drinks.value));
      return (zh ? '饮水合计 ' : 'Fluids ') + volume(value) + (zh ? '（'+split+'）' : ' ('+split+')') +
        (partial ? (zh?'，另有水量未知的记录。':' · Some volumes are unknown.') : '');
    }
    const { value, known, total } = metrics[key];
    const label = nutrientLabel(key,lang);
    if (!known) return label + (zh ? '未知' : ' unknown');
    const prefix = known < total ? (zh ? '已知' : 'Known ') : '';
    return prefix + label+' '+formatNumber(value,lang)+' '+nutrientUnit(key,lang);
  });
  return title+' · '+result.filter(Boolean).join(zh ? '，' : ', ');
}
