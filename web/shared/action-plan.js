import { logDate, logPeriod, mentionsMultipleMeals } from './journal-date.js';
import { isHypothetical } from './nutrition.js';

// A choice of recipe or one missing volume can interrupt a meal. The
// companion items stay in the conversation and are never part of
// "active-task" model input or instructions to edit existing journal entries.
const mixes = /冲泡|冲的|冲了|冲调|冲水|冲奶|兑了|混合|混着|摇匀|mixed with|blended with|shake/i;
const additive = part => ['supplement', 'water', 'log'].includes(part?.action?.type);

export function combineAsDrink(parts, question) {
  return mixes.test(question) && parts.every(additive) && parts.some(p => p.action.type === 'supplement');
}

// A model may split one meal into two operations for a food and a drink.
// Leave distinct meals and edits of existing records as separate reviews.
export function combineAsMeal(parts,question) {
  if (mentionsMultipleMeals(question) || /分开|分别记|分(?:成)?[两二三23][笔次条份]|另(?:外)?(?:再)?记|单独记|\b(?:separately|separate entries|another meal)\b/i.test(question)) return false;
  if (combineAsDrink(parts,question)) return true;
  return parts.every(p=>p.action?.type==='log' && !p.action.id) &&
    parts.some(p=>p.action.kind==='food'||p.action.kind==='both') && parts.some(p=>p.action.kind==='drink');
}

// An entire skipped meal is a separate statement. Strip it only when
// another sentence explicitly reports food, never for items within a meal.
export function reportedMeal(question) {
  const text = question.normalize('NFKC').trim().replace(/[。!.]+$/,'');
  const clauses = text.split(/[。;]/);
  const eaten = clauses.filter(c=>!/^(?:今天|昨天|昨儿|今儿)?(?:我)?(?:早饭|早餐|午饭|午餐|晚饭|晚餐)(?:我)?(?:就|也|都)?没(?:有)?吃(?:了)?$/.test(c.trim()));
  if (eaten.length!==1 || eaten.length===clauses.length || /[?]|假如|如果|打算|或者|没吃完/.test(text)) return null;
  const main = eaten[0].trim().replace(/^([^,]{0,10}?)不是(吃|喝)了[^,]+,\s*(?:而?是|其实是)(.+)$/,'$1$2了$3');
  return /[吃喝]了(?:一|二|两|三|半|\d+)?[份盘碗个根杯瓶块盒]/.test(main) && !/没[吃喝]|不[吃喝]|不是/.test(main) ? main : null;
}

// "Log that estimate" refers to what the user said they ate. The model's
// answer may already contain a scaled weight or a range for that portion.
export function priorIntake(question,previous) {
  if (!previous || isHypothetical(previous) || mentionsMultipleMeals(previous)) return null;
  const match = question.normalize('NFKC').trim().replace(/[。!.]+$/,'').match(
    /^(?:(?:好的?|行|可以|嗯)[, ]*)?(?:那就?|就)?(?:(?:照|按)(?:这个|刚才的|上面那个|刚才说的)|这样|这么)(?:帮我)?记(?:一下|上|下来|吧)?(?:[, ]+(?:另外)?(?:还有|再加|加上)(.+))?$/);
  if (!match || !/(?:估|算|热量|大卡|多少卡|千卡|蛋白质)/.test(previous) ||
      !/(?:[吃喝嗦用点]了|吃的|喝的)/.test(previous)) return null;
  const original = previous.normalize('NFKC').replace(/[,。 ]+(?:先)?(?:请)?(?:帮我)?(?:估|算|看看|查查|不用记|先别记).*$/s,'')
    .replace(/[。!]+$/,'').trim();
  if (!original || original.length>420 || /[?]|不是|假如|要不要/.test(original)) return null;
  const extra = match[1] ?? '';
  if (mentionsMultipleMeals(original+' '+extra)) return null;
  return {original,extra};
}

export function pauseForRecipe(question, choices, index) {
  if (!mixes.test(question) || choices.length < 2 || choices.length > 3) return null;
  const missing = choices[index];
  if (missing?.task?.intent !== 'choose_recipe') return null;
  const others = choices.filter((_, i) => i !== index);
  if (!others.every(p => additive(p) && !p.action.id)) return null;
  return { ...missing, task: { ...missing.task, mix: { index, others } } };
}

export function waterQuestion(zh, mix) {
  const names = mix?.items?.map(item=>item.name) ??
    mix?.others?.map(({action})=>action.description || action.product || (zh ? '补剂' : 'supplement'));
  const subject = names?.join(zh ? '、' : ', ');
  const prefix = !subject ? '' : zh ? subject + '先放在这顿里。'
    : /\p{Script=Han}/u.test(subject) ? 'I’ll keep the other items with this meal. '
    : 'I’ll keep ' + subject + ' with this meal. ';
  return {
    answer:prefix + (zh ? '这次实际喝了多少毫升水？' : 'How much water did you drink?'),
    quickReplies:['250 mL','330 mL','500 mL','550 mL'], ids:[], contextual:true,
    task:{ intent:'water_amount', ...(mix && {mix}) },
  };
}

export function continuesWaterTask(question,task,day,today) {
  if (task?.intent!=='water_amount' || !question) return false;
  const requested = logDate(question,day,today);
  const period = logPeriod(question);
  return !requested.explicit && !requested.issue && (!period || period===task.period) &&
    !/^(?:请)?(?:(?:帮|给)?我)?(?:再|又|还|另|刚喝|补记|记)|另外|单独|又喝|再喝|还喝|另[一1]|新[的杯瓶]|\b(?:log|record|add|another|separate|also|just had)\b/i.test(question);
}

export function pauseForWater(parts, index, zh) {
  if (index < 0 || parts.length < 2 || parts.length > 3) return null;
  const others = parts.filter((_,i)=>i!==index);
  if (!others.every(p=>additive(p) && p.action.type !== 'water' && !p.action.id)) return null;
  return waterQuestion(zh, {index,others});
}

export function resumeMix(reply, task) {
  const recipe = reply?.recipeChoice && task?.intent === 'choose_recipe';
  const water = reply?.waterChoice && task?.intent === 'water_amount';
  if (!recipe && !water) return reply;
  if (!task.mix) return water ? null : reply;
  const { index, others } = task.mix;
  const chosen = reply.action;
  if (recipe && (chosen?.type !== 'supplement' || chosen.kind !== task.kind || chosen.count !== task.count ||
    chosen.grams !== task.grams)) return null;
  if (water && (chosen ? chosen.type !== 'water' || !(chosen.ml > 0 && chosen.ml <= 5000) : !reply.skipWater)) return null;
  if (!Array.isArray(others) || !others.length || others.length > 2 ||
    !Number.isInteger(index) || index < 0 || index > others.length ||
    !others.every(p => additive(p) && !p.action.id && (!water || p.action.type !== 'water'))) return null;
  // Whitelist only the pieces needed to generate fresh, reviewable log items.
  const operations = others.map(({ action, estimate, supplementLabel, lookupStatus, unitLabel }) =>
    ({ action, estimate, supplementLabel, lookupStatus, ...(unitLabel && {unitLabel}) }));
  if (chosen) operations.splice(index, 0, { action: chosen });
  return { operations, combine: true };
}
