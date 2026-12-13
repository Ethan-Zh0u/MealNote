import { validJournalDay } from '../shared/journal-date.js';
import { recordItems, roundAmount, summarize } from '../shared/nutrition.js';
import { formatNumber, nutrientLabel, nutrientUnit } from './i18n.js';
import { nutrientQuery } from './dayAnswer.js';

// Only answer closed factual comparisons. Advice, meal names and extra
// actions must never be discarded when extracting the requested metric.
function readRange(question, today, previous) {
  const q = question.normalize('NFKC').toLowerCase().trim().replace(/[?。!.]+$/,'').trim();
  const text = /[\u3400-\u9fff]/.test(q) ? q.replace(/\s+/g,'') : q;
  if (previous && validJournalDay(previous.end,today) && previous.days >= 2 && previous.days <= 31 &&
      /^(?:那(?:么)?|how about |what about )|呢$/.test(text)) {
    const keys = nutrientQuery(text.replace(/^(?:那(?:么)?|how about |what about )/,''));
    if (keys) return {...previous,keys};
  }
  const pair = text.match(/^(?:比较一下|对比一下)?(今天|昨天)(?:和|跟|与|比)(今天|昨天)(?:比,?|相比,?)?(?:哪天)?(?:的)?(.+)$/);
  const separate = text.match(/^(今天|昨天)的?(.+?)(?:比|,)(今天|昨天)(?:多|少|高|低|差)?(?:多少|吗|呢)$/);
  const english = text.match(/^compare (.+) (?:today and yesterday|yesterday and today)$/);
  let subject;
  if (pair && pair[1] !== pair[2]) subject = pair[3].replace(/^(?:多|少)(?=喝了|吃了|摄入了)/,'')
    .replace(/(?:差多少|更高|更多|更低|更少|多多少|少多少)$/,'');
  else if (separate && separate[1] !== separate[3]) subject = separate[2];
  else if (english) subject = english[1];
  if (subject) {
    const keys = nutrientQuery(subject);
    return keys && {mode:'compare',end:today,days:2,keys};
  }
  const recent = text.match(/^(?:最近|近|过去)(\d{1,2}|三|七|两|十四|三十)天(?:的)?(平均每天|平均每日|日均|平均|总计|合计|总共|总)?(.+)$/);
  const en = text.match(/^(average|total) (.+) (?:over|in|for) the (?:last|past) (\d{1,2}) days$/);
  if (!recent && !en) return null;
  const count = recent?.[1] ?? en[3];
  const days = ({两:2,三:3,七:7,十四:14,三十:30})[count] ?? Number(count);
  const keys = nutrientQuery(recent?.[3] ?? en[2]);
  if (!keys || !(days >= 2 && days <= 31)) return null;
  const average = /平均|日均|average/.test(recent?.[2] ?? en?.[1]);
  return {mode:average ? 'average' : 'total',end:today,days,keys};
}

function valuesFor(rows) {
  const items = rows.flatMap(recordItems);
  return {...summarize(rows),plain:summarize(items.filter(i=>i.kind === 'water')).fluid};
}

export function rangeReply(question, {today,records,lang,previous}) {
  if (!validJournalDay(today)) return null;
  const read = readRange(question,today,previous);
  if (!read) return null;
  const zh = lang === 'zh';
  const dates = new Map();
  const end = Date.parse(read.end+'T12:00:00Z');
  for (let offset=0;offset<read.days;offset++) {
    dates.set(new Date(end-offset*86400000).toISOString().slice(0,10),[]);
  }
  for (const row of records) if (!row.pending) dates.get(row.day)?.push(row);
  const days = [...dates].map(([date,rows])=>({date,values:valuesFor(rows)}));
  const lines = read.keys.map(key=>{
    const label = key === 'plain' ? zh ? '白水' : 'Plain water' : nutrientLabel(key,lang);
    const amount = value=>formatNumber(value,lang)+' '+nutrientUnit(key==='plain'?'fluid':key,lang);
    const data = days.map(({date,values})=>({date,...values[key]}));
    const full = data.filter(m=>m.known && m.known===m.total);
    const partial = data.some(m=>m.known<m.total);
    if (read.mode === 'compare') {
      const items = data.map(m=>m.date+' '+(!m.total ? zh ? '没有记录' : 'no record' :
        !m.known ? zh ? '未知' : 'unknown' : (m.known<m.total ? zh ? '已知 ' : 'known ' : '')+amount(m.value)));
      let result = zh ? '数据不全，无法比较' : 'Not enough data to compare';
      if (full.length===2) {
        const diff = roundAmount(roundAmount(full[0].value)-roundAmount(full[1].value));
        result = !diff ? zh ? '两天相同' : 'No change'
          : zh ? (diff>0 ? '今天多了 ' : '今天少了 ')+amount(Math.abs(diff))
            : amount(Math.abs(diff))+(diff>0 ? ' more today' : ' less today');
      }
      return [label,...items,result].join(' · ');
    }
    const known = data.filter(m=>m.known);
    const average = read.mode==='average';
    const included = average ? full : known;
    if (!included.length) return label+(zh ? ' · 缺少可用记录' : ' · No usable data');
    const sum = included.reduce((n,m)=>n+m.value,0);
    const coverage = zh ? '按 '+included.length+' 天的记录' : 'Based on '+included.length+' recorded days';
    const mode = average ? zh ? '日均 ' : 'daily average ' : zh ? '合计 ' : 'total ';
    const note = partial ? zh ? ' · 部分日期数据不完整' : ' · Some days have incomplete data' : '';
    return label+' · '+coverage+' · '+mode+amount(average ? sum/included.length : sum)+note;
  });
  if (read.mode!=='compare') lines.unshift(days.at(-1).date+' – '+read.end);
  return {answer:lines.join('\n'),rangeRead:read,ids:[],contextual:true};
}
