import { isNamed } from './catalog-names.js';
import { amountUnit, isHypothetical, recordItems, roundAmount } from './nutrition.js';
import { containerIntake, countedFood, measuredNumbers, partOfWhole } from './portion-text.js';
import { countedItem, namedFood } from './catalog-entry.js';
import { quickLog } from './quick-log.js';
import { journalIntent } from './intent.js';
import { applyPortion } from './journal-context.js';
import { alternativeFor } from './record-sync.js';
import { adjustDrink, changeRecipe, hasIntake, recipeChange, servingInput } from './entry-input.js';
import { estimatedShots } from './drink.js';
import { inPeriod, newestMealFirst, readScope, validJournalDay } from './journal-date.js';

const clean = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const quantities = { 半:.5, 一:1, 两:2, 二:2, 三:3, 一半:.5, half:.5, full:1, whole:1, 全:1, 整:1 };
const units = { 克:'g', 毫升:'mL', ml:'mL', g:'g', 勺:'scoop', 袋:'packet', 份:'serving' };
const subject = name => clean(name).replace(/^(?:这杯|这份|那个|这碗|那杯|这瓶|那瓶)/,'');

// Informal names are scoped to portion edits on the visible preview. They
// must not broaden a removal or a search through unrelated saved meals.
function previewName(item,name) {
  if (isNamed(item,name)) return true;
  const base = clean(item.name).replace(/\s*\(\s*\d+(?:\.\d+)?\s*(?:ml|毫升|克|g)\s*\)$/,'');
  if (item.kind==='drink' && /茶$/.test(base)) {
    return name==='茶' || name===base.replace(/^(?:无糖|不加糖|纯)/,'') || name===base;
  }
  return item.kind==='food' && (name==='卷' || name==='堡') && base.endsWith(name);
}

function relativeChange(text) {
  const line = text.replace(/^(?:请)?(?:帮我)?(?:把)?(?:(?:刚才|刚记|刚刚)的?)?/,'');
  const shared = line.match(/^([^,]*?)(?:我)?(?:跟|和)(?:朋友|同事|同学|室友|别人|他|她)(?:一人一半|对半分了?|平分了?)$/);
  if (shared) return {name:subject(shared[1]),unit:'',value:.5};
  const remaining = line.match(/^(.*?)(?:我)?(?:才是|是)?(?:只|还)?剩(?:下)?了?\s*(?:大概|差不多|约)?(\d+(?:\.\d+)?)\s*(克|毫升|ml|g)$/);
  if (remaining) return { name:subject(remaining[1]), unit:units[remaining[3]], left:Number(remaining[2]) };
  const leftovers = line.match(/^(.*?)(?:我)?(?:才是|是)?(?:只|还)?剩(?:下)?了?\s*(?:大概|差不多|约)?([^,]+)$/);
  const left = leftovers && partOfWhole(leftovers[2]);
  if (left && left<1) return {name:subject(leftovers[1]),unit:'',value:1-left};
  const complete = line.match(/^(.*?)(?:我)?(?:剩下的)?(?:倒是|也)?(?:全|都)?(吃|喝)(?:完|光)了?$/);
  if (complete) return { name:subject(complete[1]), unit:'', value:1, drinkOnly:complete[2]==='喝', foodOnly:complete[2]==='吃' };
  const ratio = line.match(/^(.*?)(?:我)?(?:其实|实际(?:上)?)?(?:只|就)?(吃|喝)了\s*([^杯碗份瓶]+)$/);
  if (!ratio) return null;
  const value = partOfWhole(ratio[3]);
  if (value == null) return null;
  return { name:subject(ratio[1]), unit:'', value, drinkOnly:ratio[2]==='喝', foodOnly:ratio[2]==='吃' };
}

// Read the second quantity in “鸡蛋不是两个，是一个”. Do not make a
// substitution or a unit conversion out of two different foods or measures.
function correctedTotal(line) {
  const hit = line.match(/^(.*?)不是\s*(?:\d+(?:\.\d+)?|半|一|两|二|三)\s*(个|颗|枚|片|根|条|只|克|g|毫升|ml|杯|瓶|碗|份|勺|袋)([^,]*?)\s*,?\s*(?:而?是|应该是)\s*(半|一|两|二|三|\d+(?:\.\d+)?)\s*(个|颗|枚|片|根|条|只|克|g|毫升|ml|杯|瓶|碗|份|勺|袋)$/);
  if (!hit || (hit[1] && hit[3])) return line;
  const equivalent = unit => units[unit] ?? (['个','颗','枚'].includes(unit) ? '个' : unit);
  if (equivalent(hit[2]) !== equivalent(hit[5])) return line;
  return (hit[1] || hit[3]) + '改成' + hit[4] + hit[5];
}

// A comparison refers to the original size, not the amount left in a cup.
// A qualification about the *other* cup only applies to this closed form.
function sizeCorrection(line) {
  const match = line.match(/^(?:不是(?:那杯)?([大小])的(?:那杯)?(?:哈|啊)?,\s*)?([大小])的?(?:那|这)?[杯瓶](?:我)?(?:只|就)?喝了([^,]+?)(?:,\s*(?:另外|另)(?:一|那)?[个杯瓶](?:别动|不变|不用改))?$/);
  if (!match || match[1] === match[2]) return null;
  const value = partOfWhole(match[3]);
  return value ? {name:'',unit:'',value,drinkOnly:true,size:match[2]} : null;
}

// Only match an explicit correction and a single amount. Defer open questions,
// additional foods, labels and hypothetical choices to the normal router.
export function readChange(raw) {
  const line = correctedTotal(measuredNumbers(clean(raw)).replace(/[。!.]+$/,'').trim())
    .replace(/^(?:其实|实际上)(?=.+?剩)/,'')
    .replace(/^(?:等下|等一下|等等|哦对|噢对|actually)[, ]+/,'')
    .replace(/^[这那](?:[一两二三]|\d+)[个颗枚根片](?=.+?(?:其实|实际|只|就|改成))/,'')
    .replace(/([一二两三\d])([个根颗枚片勺袋杯瓶份碗])半$/,(_,n,unit)=>String((quantities[n] ?? Number(n))+.5)+unit)
    .replace(/^(?:我)?(?:刚才)?(?:说|记)?错了[, ]*(?:其实)?是/,'改成')
    .replace(/^(?:我)?没(?:有)?([吃喝])完[, ]*(?=(?:我)?(?:只|就)\1了)/,'')
    .replace(/^(?:其实|实际上)(?=.+?(?:只|就)[吃喝用])/,'')
    .replace(/(?:其实|实际(?:上)?)就(?=[吃喝用])/,'其实只').replace(/枚$/,'个');
  if (isHypothetical(line) || /[?？]|每|再加|还喝|又喝|还吃|又吃|再喝|再吃/.test(line)) return null;
  const sized = sizeCorrection(line);
  if (sized) return sized;
  if (/另外/.test(line)) return null;
  const mine = line.match(/^([^,]+?)(?:有)?(?:[一两二三\d])[个枚颗]是[^,]+吃的,\s*我(?:就|只)吃了([一二两三\d])[个枚颗]$/);
  if (mine) return {name:subject(mine[1]),unit:'个',value:quantities[mine[2]] ?? Number(mine[2]),foodOnly:true};
  const owned = line.match(/^(?:only )?(one|two|three|\d+) ((?:boiled )?eggs?) (?:was|were) mine$/);
  if (owned) return {name:owned[2],unit:'个',value:({one:1,two:2,three:3})[owned[1]] ?? Number(owned[1]),foodOnly:true};
  const relative = relativeChange(line);
  if (relative) return relative;
  const first = line.match(/^(?:我)?(?:(?:其实|实际(?:上)?)只?|只)(?:吃了?|喝了?|用了?)\s*(半|一|两|二|三|\d+(?:\.\d+)?)\s*(个|颗|片|根|条|只|克|g|毫升|ml|杯|瓶|碗|份|勺|袋)\s*(.+)$/u);
  const zh = first ? [first[0], first[3], first[1], first[2]]
    : line.replace(/^(?:请)?(?:帮我)?(?:把)?(?:(?:刚才|刚记|刚刚)的?)?/,'').match(
      /^(.*?)(?:我)?(?:(?:改成|改为|调整为|调整成|改到|更正为)|(?:(?:其实|实际(?:上)?)只?|只)(?:吃了?|喝了?|用了?|是))\s*(一半|半|全|整|一|两|二|三|\d+(?:\.\d+)?)\s*(个|颗|片|根|条|只|克|g|毫升|ml|杯|瓶|碗|份|勺|袋)?$/u);
  const en = line.match(/^(?:please )?(?:change|adjust|update|correct) (?:the )?(.*?) to (half|full|whole|\d+(?:\.\d+)?)\s*(g|ml|cups?|scoops?|packets?|servings?)?$/);
  const half = line.match(/^i (?:only )?(?:ate|drank) half(?: of it)?$/);
  const match = zh ?? en ?? (half ? [line,'','half'] : null);
  if (!match) return null;
  const [, name, rawValue, rawUnit = ''] = match;
  const value = quantities[rawValue] ?? Number(rawValue);
  const unit = units[rawUnit] ?? rawUnit.replace(/s$/,'');
  if (!(value > 0) || (!unit && !['一半','half','full','whole'].includes(rawValue))) return null;
  return { name: subject(name), value, unit,
    drinkOnly: /喝|杯|瓶|cup|\bdrank\b/.test(line), foodOnly: /吃|碗|\bate\b/.test(line) };
}

// A substitution has to name both sides. Resolve only an exact product or
// an explicitly measured replacement. Brand lookups stay with the AI.
function readReplacement(text, context) {
  const line = clean(text).replace(/[。!.]+$/,'').replace(/^(?:请)?(?:帮我)?(?:把)?(?:(?:刚才|刚记|刚刚)的?)?/,'')
    .replace(/^[这那][杯瓶](?=不是)/,'');
  const direct = line.match(/^(.+?)\s*(?:换成|换为|替换成|改成|改为|更正为)\s*(.+)$/) ??
    line.match(/^不是(.+?)\s*,?\s*(?:而是|是)\s*(.+)$/) ??
    line.match(/^(?:please )?(?:replace|change) (?:the )?(.+?) (?:with|to) (?:a |the )?(.+)$/);
  const reverse = !direct && line.match(/^(?:我)?(?:喝|吃)的是(.+?)\s*,?\s*不是(.+)$/);
  const corrected = !direct && !reverse && line.match(/^(?:我)?(?:刚才)?(?:说|记)?错了[, ]*(?:其实)?是(.+)$/);
  if ((!direct && !reverse && !corrected) || journalIntent(line).suppressLogOffer || /[?？]/.test(line)) return null;
  const original = direct?.[1] ?? reverse?.[2] ?? '';
  const name = subject(original);
  const product = (direct?.[2] ?? reverse?.[1] ?? corrected[1]).trim();
  if (name === product || /[,、]|以及|还有|再加/.test(product)) return null;
  const {day,todayDay,lang='zh',settings} = context;
  const read = q=>quickLog(q,{day,todayDay,lang,settings});
  const sized = read(product);
  const cup = !sized && read('一杯'+product);
  const item = sized ? sized.items?.length === 1 && sized.items[0] :
    (cup?.items?.length === 1 && cup.items[0]) || namedFood(product,lang);
  if (!item || !['food','drink'].includes(item.kind)) return null;
  if (/^[这那][杯瓶]/.test(original) && item.kind !== 'drink') return null;
  if (!name && !corrected && !/^[这那][杯瓶]$/.test(original)) return null;
  return {name, replacement:item, keepServing:!sized};
}

function readRecipeChange(question) {
  const line = clean(question).replace(/^(?:请)?(?:帮我)?(?:把)?(?:(?:刚才|刚记|刚刚)的?)?/,'');
  if (journalIntent(question).suppressLogOffer || /[?？]/.test(line)) return null;
  const unnamed = recipeChange(line);
  if (unnamed) return { name:'', recipe:unnamed };
  const named = line.match(/^(.{1,50}?)((?:用的是|用的|是|换成|改成|改为|用|多加|少加|再加|加|减).+)$/);
  const recipe = named && recipeChange(named[2]);
  return recipe ? { name:subject(named[1]), recipe } : null;
}

// Keep the size of a cup and the amount drunk together. Interpreting the
// two clauses as separate edits can halve the reference size twice.
function readContainer(question, preview) {
  if (journalIntent(question).suppressLogOffer || /[?？]/.test(question)) return null;
  const text = clean(question).replace(/[。!.]+$/,'');
  if (preview && ['log','append','update'].includes(preview.type)) {
    const container = containerIntake(text);
    if (container) return {name:/^白?水/.test(text) ? '水' : '',container};
    const size = text.match(/^(?:(?:瓶身|包装|杯子上?|瓶子上?|标签上?)(?:写着|标着|写的(?:是)?|是|标的(?:是)?)|(?:整|一)[杯瓶罐](?:的?容量)?(?:是|有|为)?|(?:the )?(?:bottle|cup|can|label) (?:says|is|was|holds) )\s*(\d+(?:\.\d+)?)\s*(ml|毫升|升|l)$/);
    if (size) {
      const capacity = roundAmount(Number(size[1]) * (['升','l'].includes(size[2]) ? 1000 : 1));
      if (capacity > 0 && capacity <= 5000) return {name:'',capacity};
    }
  }
  const match = text.match(/^(.*?)(?:一共|总共|容量|整杯|整瓶)?(?:是|有|为)?\s*(\d+(?:\.\d+)?)\s*(?:ml|毫升)?[,\s]*(?:不过|但是|但)?(?:我)?(?:只|就)?(喝了|还剩|剩下|剩了)(一半|半[杯瓶]|\d+(?:\.\d+)?)\s*(?:ml|毫升)?$/);
  if (!match) return null;
  const served = Number(match[2]);
  const quantity = /半/.test(match[4]) ? served / 2 : Number(match[4]);
  const consumed = match[3] === '喝了' ? quantity : served - quantity;
  if (!(served > 0 && served <= 5000 && consumed > 0 && consumed <= served)) return null;
  return {name:subject(match[1]), container:{served,consumed}};
}

function substitute(old, {replacement, keepServing}) {
  if (old.kind !== replacement.kind || amountUnit(old) !== amountUnit(replacement)) return null;
  let next = { ...replacement, id:old.id };
  if (keepServing) {
    if (!(old.served > 0 && old.consumed > 0)) return null;
    next = { ...next, served:old.served, consumed:old.consumed, portionSize:old.portionSize,
      nutritionBasis:next.nutritionBasis ?? next.served, servingFraction:null };
    if (next.recipe?.shots != null && next.source === 'reference' && !next.label && !next.manualFields?.length) {
      next = adjustDrink(next,{shots:estimatedShots(next.recipe,next.portionSize ?? next.served)});
    }
  }
  if (old.original) next.original = old.original;
  return hasIntake(next) ? next : null;
}

function convert(item, { unit, value, drinkOnly, foodOnly, left, container, capacity }) {
  const liquid = ['drink','water'].includes(item.kind);
  if (capacity) {
    if (!liquid || amountUnit(item)!=='mL' || !(item.served > 0 && item.consumed > 0 && item.consumed <= item.served)) return null;
    return {...servingInput(item,capacity,true),consumed:roundAmount(capacity*item.consumed/item.served)};
  }
  if (container) return liquid && amountUnit(item)==='mL'
    ? { ...servingInput(item,container.served,true),consumed:container.consumed } : null;
  if ((drinkOnly && !liquid && item.kind !== 'supplement') || (foodOnly && liquid)) return null;
  if (left != null) {
    if (item.kind==='supplement' || !(item.served > left) || unit !== amountUnit(item)) return null;
    const next = applyPortion(item,{kind:'amount',unit,value:item.served-left});
    return next && { ...next, served:item.served };
  }
  if (!unit && item.kind === 'supplement') return null;
  if (unit === 'mL' || unit === 'g') return applyPortion(item,{kind:'amount',unit,value});
  if (['个','颗','片','根','条','只','枚'].includes(unit)) {
    const old = countedFood(item.name);
    if (old?.name && (old.unit===unit || (/[个枚颗]/.test(old.unit) && /[个枚颗]/.test(unit))))
      return applyPortion(item,{kind:'count',value});
    return countedItem(item, unit, value);
  }
  if (item.kind === 'supplement' && unit) {
    const actual = amountUnit(item);
    if ((units[actual] ?? actual) !== unit) return null;
    return applyPortion(item,{kind:'amount',unit:actual,value});
  }
  if (unit && !(liquid ? ['杯','瓶','cup'] : ['碗','serving']).includes(unit)) return null;
  // “Half” refers to the whole order. “Half a cup” refers to one cup,
  // including when the order contained two or more cups.
  if (!unit && item.portionSize > 0 && item.served > item.portionSize) {
    const { portionSize, ...order } = item;
    const next = applyPortion(order,{kind:'fraction',value});
    return next && { ...next, portionSize };
  }
  const basis = item.portionSize ?? item.served;
  if (!(basis > 0) && (item.label || !item.nutrition)) return null;
  return applyPortion(item,{kind:'fraction',value});
}

// Only an explicit restore command can offer an earlier synced version.
// Return [] for a missing version so a model cannot invent a replacement.
export function restoreCorrections(question, {preview, current, rows = []}) {
  const text = clean(question).replace(/[。!.]+$/,'');
  const request = text.match(/^(?:请|帮我)?恢复(.+?)的另一版$/u) ??
    text.match(/^restore (?:the )?other version of (.+)$/);
  if (!request) return null;
  if (preview) return [];
  const found = [];
  for (const row of current ? [current] : rows) {
    if (row.pending || !row.itemSync) continue;
    for (const item of recordItems(row)) {
      if (!isNamed(item,request[1].trim())) continue;
      const other = alternativeFor(row,item);
      if (other && hasIntake(other)) found.push({ type:'update', items:[other], before:item,
        target:{origin:current?'current':'saved',row},day:row.day });
    }
  }
  return found;
}

function editScope(question, {day, todayDay, current, preview, last}, inherited) {
  if (!day) return {text:question};
  const read = readScope(question.replace(/^(?:请)?(?:帮我)?把/,''), day,todayDay);
  if (!read) return null;
  const previous = !current && !preview && last?.dayRead;
  const prior = inherited ?? (previous && validJournalDay(previous.target,todayDay ?? day)
    ? {day:previous.target,period:previous.period} : null);
  if (!read.explicit && !read.period && !prior?.day) return {text:question};
  const row = preview?.target?.row ?? current;
  const date = read.explicit ? read.day : prior?.day ?? preview?.day ?? row?.day ?? day;
  const period = read.period ?? (read.explicit ? null : prior?.period);
  if ((preview || row) && date !== (preview?.day ?? row?.day ?? day)) return null;
  if (period && ((row && !inPeriod(row,period)) || (preview?.period && preview.period !== period))) return null;
  const product = !read.explicit && !read.period && prior?.day && previous?.product;
  return {day:date,period,text:read.text.replace(/^的/,''),...(product && {product})};
}

export function unfinishedPortion(question, preview, lang) {
  if (!['log','append'].includes(preview?.type)) return null;
  const text = clean(question).replace(/[。!.]+$/,'');
  // A sip or a bite isn't a measured volume or weight. A precise amount
  // elsewhere in the same sentence takes precedence.
  const sip = text.match(/^(?<name>[^,]*?)(?:我)?(?:才|只|就)?(?<verb>[吃喝抿咬啜])了?(?:一|两|二|三|几|[1-9])小?口$/)?.groups
    ?? text.match(/^i (?:only |just )?(?:had|took) (?:a(?: few| couple of)?|one|two|three|\d+) (?<verb>sips?|bites?)(?: of (?:the |my )?(?<name>.+))?$/)?.groups;
  const amount = sip && [text,sip.name,/^(?:[喝抿啜]|sips?)$/.test(sip.verb)?'喝':'吃'];
  const match = amount ?? text.match(/^(.*?)(?:我)?(?:还)?没(?:有)?(吃|喝)完(?:呢)?$/)
    ?? text.match(/^(.*?)(?:我)?(?:才是|是)?(?:只|还)?剩(?:下)?了?(?:大概|差不多|约)?(?:一小?口|几口|一点点?|一些|小半(?:杯|碗))$/)
    ?? text.match(/^i (?:didn't|did not|haven't) finish (?:the |my )?(.+)$/);
  if (!match || /[?？]/.test(text) || journalIntent(text).readOnly) return null;
  const name = subject(match[1]);
  const matches = preview.items.filter(item=>previewName(item,name) &&
    (match[2] === '吃' ? item.kind === 'food' : match[2] === '喝' ? ['water','drink'].includes(item.kind) :
      ['food','water','drink'].includes(item.kind)));
  if (!matches.length) return null;
  const answer = { contextual:true, ids:[] };
  if (matches.length > 1) return {choices:matches.map(before=>({
    type:'update',before,items:[{...before,consumed:null,servingFraction:null}],target:{origin:'proposal'},
  }))};
  const [item] = matches;
  const unit = amountUnit(item);
  const prompt = lang==='zh' ? item.name + (unit==='mL' ? '实际喝了多少毫升？' : '实际吃了多少克？')
    : 'How much of '+item.name+' did you have in '+unit+'?';
  return {missingAmount:item.id,answer:{...answer,answer:prompt,mealRead:{itemId:item.id}}};
}

export function portionCorrections(question, context, scope = editScope(question,context)) {
  if (!scope) return [];
  let { preview, current, rows = [], recentId, recent, allRecords, last } = context;
  const target = preview?.target?.row ?? current;
  const explicit = !!scope.day;
  if (explicit) {
    rows = (allRecords?.length ? allRecords : rows).filter(row=>row.day === scope.day && inPeriod(row,scope.period))
      .sort(newestMealFirst);
    question = scope.text;
    recent = null;
  }
  const missing = preview?.items?.filter(i=>i.consumed == null && i.servingFraction == null &&
    ['drink','food','water'].includes(i.kind)) ?? [];
  if (missing.length === 1) {
    const verb = missing[0].kind==='food' ? /^(?:我)?吃了/ : /^(?:我)?喝了/;
    const bare = measuredNumbers(clean(question).replace(verb,'').replace(/^(?:大概|大约|差不多|约|about )\s*/,'')
      .replace(/(?:左右|吧|[。!.])+$/,''),true);
    if (/^\d+(?:\.\d+)?$/.test(bare)) question = bare + amountUnit(missing[0]);
    else if (/^(?:一半|半[杯碗瓶份]|(?:(?:还)?剩(?:下)?了?)?\d+(?:\.\d+)?\s*(?:克|g|毫升|ml))$/.test(bare)) question = bare;
  }
  question = measuredNumbers(question);
  const short = !!(preview || current) &&
    /^(?:一半|半[杯份碗勺袋瓶]|全杯|整份|\d+(?:\.\d+)?\s*(?:克|g|毫升|ml|杯|份|勺|袋|scoops?|servings?|packets?))[。!.]*$/i.test(clean(question));
  const request = readContainer(question,preview) ?? readChange(short ? '改成' + question : question)
    ?? readReplacement(question,context) ?? readRecipeChange(question);
  if (!request || (preview && !['log','append','update'].includes(preview.type))) return [];
  if (!request.name && scope.product) request.name = scope.product;
  const origin = preview ? 'proposal' : current ? 'current' : 'saved';
  const refersBack = !request.name || /^(?:请)?(?:帮我)?(?:把)?(?:刚才|刚记|刚刚)/.test(clean(question));
  const anchored = !explicit && !!last && recentId;
  if (!preview && !current && anchored && !recent) return [];
  const pending = preview?.type === 'update' && target && request.name
    ? [...preview.items,...recordItems(target).filter(i=>!preview.items.some(p=>p.id===i.id))]
    : preview?.items;
  const namedRecent = anchored && recent && recordItems(recent).some(item=>isNamed(item,request.name));
  const candidates = preview ? [{items:pending}] : current ? [current] :
    recent && !request.size && (refersBack || namedRecent) ? (recent.pending ? [] : [recent]) :
      rows.filter(row => !row.pending && (request.size || request.name || row.id === recentId));
  const found = [];
  for (const row of candidates) {
    for (const item of recordItems(row)) {
      if (!(preview ? previewName(item,request.name) : isNamed(item,request.name))) continue;
      const adjusted = request.replacement ? substitute(item,request)
        : request.recipe ? changeRecipe(item,request.recipe) : convert(item, request);
      if (adjusted) found.push({ type:'update', items:[adjusted], before:item,
        target:{ origin, row:origin === 'proposal' ? undefined : row }, ...(origin === 'saved' && { day:row.day }) });
    }
  }
  if (request.size) {
    if (found.length < 2) return [];
    if (found.length > 2 || !found.every(op=>op.before.served>0) || found[0].before.served===found[1].before.served) return found;
    found.sort((a,b)=>a.before.served-b.before.served);
    return [found[request.size==='小' ? 0 : 1]];
  }
  if (!request.name && !request.recipe && missing.length === 1) {
    const pending = found.filter(op=>op.before.id === missing[0].id);
    if (pending.length) return pending;
  }
  const prior = last?.mealRead;
  if (!explicit && !request.name && prior?.itemId) {
    const same = found.filter(op => op.before.id === prior.itemId &&
      (!prior.entryId || (op.target.row ?? target)?.id === prior.entryId));
    if (same.length) return same;
  }
  return found;
}

export function mixedCorrections(question, context) {
  const parts = question.replace(/^(?:等下|等等|我?(?:说|讲|记)(?:反|错)了)[，,]\s*/,'')
    .split(/\s*(?:[，,、]|以及|和|\band\b)\s*/i);
  if (parts.length < 2 || parts.length > 8) return null;
  const result = [];
  let scope;
  for (const part of parts) {
    // An explicit “the powder is still one and a half scoops” is a
    // cross-check. Only skip it if the current quantity really matches.
    const unchanged = context.preview && clean(part).match(/^(.+?)(?:还是|仍然?是)(半|一|二|两|三|\d+(?:\.\d+)?)(勺|袋|份)(半)?[。!.]?$/);
    if (unchanged) {
      const matches = context.preview.items.filter(item=>item.kind==='supplement' &&
        (isNamed(item,unchanged[1]) || (unchanged[1]==='粉' && ['powder','gainer'].includes(item.sportsKind))));
      const amount = (quantities[unchanged[2]] ?? Number(unchanged[2])) + (unchanged[4] ? .5 : 0);
      if (matches.length!==1 || (units[matches[0].unit] ?? matches[0].unit)!==units[unchanged[3]] || matches[0].consumed!==amount) return null;
      continue;
    }
    scope = editScope(part,context,scope);
    const removal = !context.preview && !context.current && scopedRemoval(part,context,scope);
    if (removal) {
      if (result.some(op=>op.items[0].id===removal.items[0].id)) return null;
      result.push(removal);
      continue;
    }
    const matches = portionCorrections(part, context, scope);
    if (matches.length !== 1 || result.some(op => op.items[0].id === matches[0].before.id &&
        op.target.row?.id === matches[0].target.row?.id)) return null;
    if (/(?:吃|喝)(?:光|完)了?[。!.]?$/.test(part) &&
        matches[0].before.consumed===matches[0].items[0].consumed) continue;
    result.push(matches[0]);
  }
  return result.length ? result : null;
}

// Retractions outside a detail view require an explicit time and a unique,
// named line. A missing item or a tie must never select a convenient row.
function scopedRemoval(question,context,scope=editScope(question,context)) {
  if (!scope?.day || /[?？]/.test(question) || journalIntent(question).readOnly ||
      (!scope.period && !readScope(question,context.day,context.todayDay)?.explicit)) return null;
  const request = removalSubject(scope.text.replace(/^[这那]一?[根个颗枚份块杯瓶碗](?=.)/,''));
  if (!request?.name) return null;
  const records = context.allRecords?.length ? context.allRecords : context.rows ?? [];
  const hits = records.filter(r=>!r.pending && r.day===scope.day && inPeriod(r,scope.period))
    .flatMap(row=>recordItems(row).filter(i=>removedLine([i],request)).map(item=>({row,item})));
  if (hits.length!==1) return null;
  const [{row,item}] = hits;
  return {type:recordItems(row).length===1 ? 'delete_entry' : 'remove_item',items:[item],target:{origin:'saved',row}};
}

function removalSubject(question) {
  const q = clean(question).replace(/[。!.]+$/,'').replace(/^(?:其实|实际上|刚才|刚刚)[,\s]*/,'');
  if (isHypothetical(q) || /[?？]/.test(q)) return null;
  const name = q.match(/^(?:请)?(?:帮我)?(?:去掉|移除|删掉|删除|去除|不要记录?|别记录?|不记录?|(?:这次)?(?:我)?没(?:有)?[吃喝]|remove (?:the )?|skip (?:the )?)\s*(.+)$/)?.[1]
    ?? q.match(/^(?:请)?(?:帮我)?(?:把)?(.+?)(?:我)?(?:一口都?|就)?(?:没(?:有)?[吃喝]|不要了|(?:不|别|不要)记录?了?|去掉|移除|删除|删掉)$/)?.[1];
  if (!name) return null;
  const cup = /^[这那][杯瓶]/.test(name) || /没(?:有)?喝/.test(q);
  const food = /没(?:有)?吃/.test(q);
  return {cup,food,name:cup ? subject(name) : name};
}

function removedLine(items,{cup,food,name}) {
  const matches = items.filter(item => {
    const liquid = ['water','drink'].includes(item.kind);
    return (!cup || liquid) && (!food || !liquid) && isNamed(item,name);
  });
  return matches.length === 1 ? matches[0] : null;
}

// Removing a line in an unsaved proposal never targets a journal record.
export function removeFromPreview(question, preview) {
  if (!preview || !['log','append'].includes(preview.type)) return null;
  const line = clean(question).split(/[。!]/).filter(Boolean).at(-1)?.trim() ?? '';
  const category = line.match(/^(?:先)?(?:请)?(?:帮我)?(?:把)?(?:这[杯瓶罐])?(?:饮料|饮品)(?:去掉|移除|删掉|删除|不要了)(?:,\s*[^,]{1,12}保留)?$|^(?:去掉|移除|删掉|删除)(?:饮料|饮品)$/);
  if (category && !journalIntent(question).readOnly) {
    const drinks = preview.items.filter(item=>item.kind==='drink');
    if (drinks.length===1) return drinks[0];
  }
  const request = removalSubject(question);
  return request && removedLine(preview.items,request);
}

// A retraction has to refer to the open entry or a saved receipt. The
// caller presents the existing removal review, including every affected line.
export function removalReview(question, context) {
  const {current, recent, last, lang} = context;
  const q = clean(question).replace(/[。!.]+$/,'');
  if (journalIntent(q).readOnly || /[?？]|没(?:有)?[吃喝]完/.test(q)) return null;
  if (!current && !/[,、]/.test(q)) {
    const proposal = scopedRemoval(q,context);
    if (proposal) return {proposal};
  }
  const whole = /^(?:请)?(?:帮我)?(?:删除|删掉)(?:刚才|刚记的|刚刚)?[这那]一?[条笔]记录$/.test(q);
  const subject = !whole && /没(?:有)?[吃喝]|删除|删掉|移除|去掉|^remove /.test(q) && removalSubject(q);
  if (!whole && !subject) return null;
  const row = current ?? (last?.isActionLog && recent);
  if (!row && !last?.isActionLog) return null;
  if (!row || (!current && last.entryRevision && row.revision!==last.entryRevision)) {
    return {answer:{contextual:true,ids:[],answer:lang==='zh'
      ? '刚才的记录已变动，请重新打开核对。' : 'That entry changed. Open it again to review it.'}};
  }
  const items = recordItems(row);
  const item = subject && removedLine(items,subject);
  if (!whole && !item) return null;
  const removeAll = whole || items.length===1;
  return {proposal:{type:removeAll ? 'delete_entry' : 'remove_item',items:removeAll ? items : [item],
    target:{origin:current ? 'current' : 'saved',row}}};
}
