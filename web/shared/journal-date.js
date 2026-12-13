// A diary day is a local calendar date. Use UTC only to do calendar arithmetic.
// "Last night" specifies a period, not a precise timestamp. Keep it separate
// from the creation clock used for storage and version checks.
const periods = [
  ['morning','早上', /今早|昨早|今晨|早上|早晨|上午|早餐|早饭|\b(?:this morning|morning|breakfast)\b/i],
  ['midday','中午', /中午|午餐|午饭|\b(?:noon|lunch)\b/i],
  ['afternoon','下午', /下午|\bafternoon\b/i],
  ['evening','晚上', /傍晚|晚上|昨晚|今晚|晚餐|晚饭|\b(?:evening|dinner|last night|tonight)\b/i],
  ['night','夜间', /昨夜|深夜|夜宵|夜里|\blate night\b/i],
];

export function logPeriod(question) {
  const matches = periods.filter(([, , pattern]) => pattern.test(question));
  return matches.length === 1 ? matches[0][0] : undefined;
}

export function periodName(value, lang = 'en') {
  return periods.find(([key])=>key === value)?.[lang === 'zh' ? 1 : 0];
}

function statedPeriod(record) {
  if (periodName(record.period)) return record.period;
  // Earlier entries can be named by meal even if they were typed hours later.
  if (/^(?:早餐|早饭|午餐|午饭|晚餐|晚饭|夜宵|breakfast|lunch|dinner)$/i.test(record.name))
    return logPeriod(record.name);
}

// Early morning belongs to the same query as late night, but comes before
// breakfast within the calendar day. No clock time is fabricated on save.
function periodIndex(record) {
  const explicit = statedPeriod(record);
  if (explicit) return periods.findIndex(([key])=>key === explicit);
  if (!Number.isFinite(record.created)) return null;
  const hour = new Date(record.created).getHours();
  return hour < 5 ? -1 : hour < 11 ? 0 : hour < 14 ? 1 : hour < 18 ? 2 : hour < 22 ? 3 : 4;
}

export function inPeriod(record, period) {
  if (!period) return true;
  const index = periodIndex(record);
  return index != null && periods.at(index)[0] === period;
}

export function newestMealFirst(a,b) {
  if (a.day && b.day && a.day !== b.day) return a.day > b.day ? -1 : 1;
  return (periodIndex(b) ?? -2) - (periodIndex(a) ?? -2) || (b.created ?? 0) - (a.created ?? 0);
}

export function validCalendarDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function validJournalDay(value, today) {
  return validCalendarDay(value) && (!today || value <= today);
}

export function dateFor(reference, day, today = day) {
  reference = reference.replace(/^([今昨前])(?:儿个?|个儿?)$/,'$1天');
  if (['今天','今日','今早','今晨','今晚','today','this morning'].includes(reference)) return today;
  if (!['昨天','昨日','前天','昨晚','昨夜','昨早','yesterday','last night'].includes(reference)) return day;
  const d = new Date(today + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - (reference === '前天' ? 2 : 1));
  return d.toISOString().slice(0,10);
}

const reference = /(?<!\d)(?:\d{4}-\d{1,2}-\d{1,2}(?!\d)|(?:\d{4}年)?\d{1,2}月\d{1,2}[日号])|[今昨前](?:儿个?|个儿)|今天|今日|今早|今晨|今晚|昨天|昨日|前天|昨晚|昨夜|昨早|\b(?:today|yesterday|last night|this morning)\b/gi;

function resolveDate(word, day, today) {
  const parts = word.match(/^(?:(\d{4})[-年])?(\d{1,2})[-月](\d{1,2})[日号]?$/);
  if (!parts) return dateFor(word.toLowerCase(), day, today);
  return [parts[1] || today.slice(0,4), parts[2].padStart(2,'0'), parts[3].padStart(2,'0')].join('-');
}

export function logDate(question, day, today = day) {
  const line = question.normalize('NFKC').trim();
  const matches = [...line.matchAll(reference)].filter(hit =>
    !/^(?:一样|相比|相同)/.test(line.slice(hit.index + hit[0].length)));
  if (!matches.length) return { day, text:line };
  const dates = new Set(matches.map(hit => resolveDate(hit[0], day, today)));
  if (dates.size > 1) return { day, text:line, issue:'multiple' };
  const [target] = dates;
  if (!validJournalDay(target, today)) return { day, text:line, issue:'invalid' };
  const [hit] = matches;
  const prefix = line.slice(0,hit.index).trim();
  const suffix = line.slice(hit.index + hit[0].length).trim();
  let text = line;
  if (/^(?:(?:请)?(?:(?:帮|给)我)?(?:补记|记一下|记录|记下|记)?(?:在|到)?|我|(?:log|record|add)(?: for)?)$/i.test(prefix)) {
    text = suffix.replace(/^[,，]\s*/,'').replace(/^(吃|喝|用)的/,'$1了');
  } else if (!suffix && /(?:记在|记到|计入|算在|算到|[a-z])$/i.test(prefix)) {
    text = prefix.replace(/(?:[,，]?\s*(?:记在|记到|计入|算在|算到)|\s+for)$/i,'').trim();
  }
  return { day:target, text, explicit:true };
}

// Reads can put a date in the middle of a sentence, unlike new entries.
// Remove only one date and one period. Comparisons need their own handling.
export function mentionsMultipleMeals(question) {
  return periods.filter(([, ,pattern])=>pattern.test(question)).length > 1 ||
    [...question.matchAll(reference)].length > 1;
}

export function readScope(question, day, today = day) {
  const dated = logDate(question, day, today);
  const periodsFound = periods.filter(([, , pattern])=>pattern.test(question));
  if (dated.issue || periodsFound.length > 1 || [...question.matchAll(reference)].length > 1) return null;
  const [period, , pattern] = periodsFound[0] ?? [];
  const text = dated.explicit ? question.replace(reference,'') : question;
  return { ...dated, period, text:(pattern ? text.replace(pattern,'') : text).trim() };
}

// A date-only follow-up corrects the open intake. Questions about a day and
// commands with food or quantity details still take their normal paths.
export function previewDate(question, day, today = day) {
  let line = question.normalize('NFKC').trim().replace(/[。!.]+$/,'');
  const clarified = line.match(/^(?:(?:等一下|等下|等等|噢对|哦对)[, ]*)?我(?:刚才)?说的(.+?)(?:其实|实际|应该)是([^,]+?)(?:[, ]*(?:请)?(?:帮我)?(?:挪|移|改)过去)?$/);
  if (clarified) {
    const before = readScope(clarified[1],day,today);
    if (!before || before.text || before.day!==day) return null;
    line = clarified[2];
  }
  const corrected = line.match(/^不是(.+?)\s*,?\s*(?:而是|是)(.+)$/);
  if (corrected) {
    const previous = readScope(corrected[1],day,today);
    if (!previous || previous.text.replace(/的$/,'')) return null;
    line = corrected[2].trim();
  }
  const matches = [...line.matchAll(reference)];
  const period = logPeriod(line);
  if (matches.length > 1 || (!matches.length && !period)) return null;
  let rest = line.replace(reference,'#');
  if (period) rest = rest.replace(periods.find(([key])=>key===period)[2],'#').replace(/#\s*的?\s*#/,'#');
  if (!/^(?:(?:请)?(?:帮我)?(?:把)?(?:这(?:一?(?:顿饭?|笔|条|餐|杯))?|日期)?(?:其实)?(?:是|改(?:到|成|为|在)|记(?:在|到)|算(?:到|在)|补记到)?\s*#(?:的|吃的|喝的|的记录)?|(?:(?:change|move|log)(?: it| this)? (?:to|for) |this was )?#(?: instead)?)$/i.test(rest)) return null;
  return { ...logDate(line,day,today), period };
}
