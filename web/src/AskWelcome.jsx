import React from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import { AiAurora } from './AiAurora.jsx';
import { AskMark } from './AskMark.jsx';
import { LogIcon } from './LogIcon.jsx';
import { useI18n } from './i18n.js';

export function AskWelcome({ examples, templates, hasDraft, disabled, ask, fill, isDay, past }) {
  const { tr } = useI18n();
  return <div className={'ask-welcome' + (isDay ? ' daily-welcome' : '')}>
    {isDay && <div className="welcome-intro">
      <div className="ai-orb"><AiAurora /><AskMark detailed /></div>
      <h2>{past ? tr('What did you have that day?', '那天吃了什么？') : tr('What’s on your plate?', '今天想记点什么？')}</h2>
      <p>{tr('Describe a meal, adjust a portion, or ask about your nutrition.', '说说吃了什么，也可以改份量、查营养。')}</p>
    </div>}
    <div className="prompts">
      {templates.length > 0 && <div className="prompt-templates">
        {templates.map(tpl => <button key={tpl.label} type="button" className="template-chip" data-icon={tpl.icon || 'manual'}
          disabled={disabled || hasDraft} onClick={() => fill(tpl.fill)}>
          <LogIcon icon={tpl.icon || 'manual'} size={20} /><span>{tpl.label}</span><Plus size={15} aria-hidden="true" />
        </button>)}
      </div>}
      {examples.length > 0 && <div className="prompt-examples">
        {examples.map(q => <button key={q} type="button" disabled={disabled} onClick={() => ask(q)}>
          <span>{q}</span><ArrowUpRight size={17} aria-hidden="true" />
        </button>)}
      </div>}
    </div>
  </div>;
}

// Only suggest actions supported in the current context. Offline examples
// use the same catalogue, serving editor and day totals as the journal.
function localPrompts({ initial, drinkOnly, past, view, settings, tr }) {
  const calories = past ? tr('Calories that day?', '那天吃了多少热量？') : tr('Calories today?', '今天吃了多少热量？');
  const protein = past ? tr('Protein that day?', '那天吃了多少蛋白质？') : tr('Protein today?', '今天吃了多少蛋白质？');
  const water = past ? tr('Water that day?', '那天喝了多少水？') : tr('Water today?', '今天喝了多少水？');
  const caffeine = past ? tr('Caffeine that day?', '那天摄入了多少咖啡因？') : tr('Caffeine today?', '今天摄入了多少咖啡因？');
  if (initial) return {
    examples: drinkOnly ? [tr('How much did I drink?', '我喝了多少？'), caffeine]
      : [tr('Calories in this meal?', '这餐多少热量？'), tr('Protein in this meal?', '这餐多少蛋白质？')],
    templates: [], hint: tr('Check or edit amount', '查营养或改份量'),
  };
  const logWater = { label: tr('Log water', '记水量'), fill: tr('Log 300 mL of water', '记 300 毫升水'), icon: 'water' };
  const logMeal = { label: tr('Log a meal', '记一餐'), fill: tr('Log ', '帮我记 '), icon: 'food' };
  if (view === 'water') return { examples: [water, ...(settings?.waterGoal > 0 ? [tr('Water remaining?', '离饮水目标还差多少？')] : [])],
    templates: [logWater], hint: logWater.fill };
  if (view === 'drink') return { examples: [caffeine, water],
    templates: [{ label: tr('Log a drink', '记饮品'), fill: logMeal.fill, icon: 'drinks' }], hint: tr('One cup of latte', '一杯拿铁') };
  return { examples: [calories, protein], templates: view === 'day' ? [logMeal, logWater] : [logMeal],
    hint: tr('Log or check totals', '记一笔或查营养') };
}

export function askPrompts(options) {
  const { initial, drinkOnly, items, past, view, settings, sports, sportsUnit, tr } = options;
  const cup = items[0]?.served;
  if (initial?.pending && drinkOnly && cup > 0 && cup <= 5000) {
    return {
      examples: [tr('I drank half', '我只喝了半杯'), tr(`I drank ${cup} mL`, '我喝完了')],
      templates: [], hint: tr('How much?', '实际喝了多少？'),
    };
  }
  if (options.localOnly) return localPrompts(options);
  const examples = initial ? [
    drinkOnly ? tr('I drank half', '我只喝了半杯') : tr('I ate half', '我只吃了一半'),
    past ? tr('How did this affect that day?', '这餐对那天的饮食有什么影响？') : tr('How does this affect my day?', '对我今天的饮食有什么影响？'),
    ...(items.length && items[0].kind !== 'water' ? [tr('Save as usual', '存为常用')] : []),
  ] :
    past && ['day', 'food'].includes(view) ? [tr('How many calories did I log that day?', '那天一共摄入了多少热量？'),
      tr('How much protein did I eat that day?', '那天吃了多少蛋白质？'), tr('Review that day', '评价那天吃得怎么样')] :
    view === 'day' ? [tr('What could I eat next?', '下一餐吃什么？'), tr('How are my calories and protein today?', '今天热量和蛋白质够吗？'), tr('Review my day', '评价今天吃得怎么样')] :
    view === 'food' ? [tr('What could I eat next?', '下一餐吃什么？'), tr('How are my calories and protein today?', '今天热量和蛋白质够吗？')] :
    view === 'drink' ? [past ? tr('How much caffeine did I log that day?', '那天摄入了多少咖啡因？') : tr('How much caffeine did I log today?', '今天摄入了多少咖啡因？'), tr('Suggest a lower-sugar drink', '推荐一杯低糖饮品')] :
    view === 'water' ? [
      past ? tr('How much water did I drink that day?', '那天喝了多少水？') : tr('How much water did I drink today?', '今天喝了多少水？'),
      ...(settings?.waterGoal > 0 ? [tr('How much water until my goal?', '离饮水目标还差多少？')] : []),
    ] :
    sports ? [tr(`How should I pair ${sports} with training?`, `${sports}和训练怎么搭配？`)] : [];

  const templates = initial ? [
    { label: tr('Fix food or recipe…', '更正食物或做法…'), fill: tr('Actually this was ', '其实这个是 '), icon: 'manual' },
  ] : view === 'food' ? [
    { label: tr('Log food by text…', '文字记一餐…'), fill: tr('Log ', '帮我记 '), icon: 'food' },
  ] : view === 'drink' ? [
    { label: tr('Log a drink…', '文字记饮品…'), fill: tr('Log ', '帮我记 '), icon: 'drinks' },
  ] : view === 'water' ? [
    { label: tr('Log water (mL)…', '记饮水 (mL)…'), fill: tr('Log 300 mL of water', '帮我记 300 mL 白水'), icon: 'water' },
  ] : sports ? [
    { label: view === 'creatine' ? tr('Log 5 g creatine…', '记 5 克肌酸…') : tr(`Log ${sports}…`, `记一${sportsUnit}${sports}…`),
      fill: view === 'creatine' ? tr('Log 5 g of creatine', '帮我记 5 克肌酸') : tr(`Log 1 ${sportsUnit} of ${sports}`, `帮我记 1 ${sportsUnit}${sports}`), icon: 'supplements' },
    { label: tr('Look up a product…', '查产品营养…'), fill: tr('Look up nutrition for ', '帮我查一下 '), icon: 'label' },
  ] : [
    { label: tr('Log a meal', '记一餐'), fill: tr('Log ', '帮我记 '), icon: 'food' },
    { label: tr('Log water', '记饮水'), fill: tr('Log 300 mL of water', '帮我记 300 mL 白水'), icon: 'water' },
  ];

  const hint = initial
    ? (drinkOnly
      ? tr('Ask or edit volume', '问这杯或改饮用量')
      : items.length === 1
        ? tr('Ask or edit portion', '提问或改份量')
        : tr('Which item changed?', '哪一项要改多少？'))
    : sports ? (view === 'creatine' ? tr('Log 5 g of creatine', '记 5 克肌酸') : tr('Log a serving or grams', '按份数或克数记录'))
      : view === 'water' ? tr('Log 300 mL of water', '记 300 毫升白水')
        : view === 'day' ? tr('Log a meal or ask', '记一餐或提问')
          : view === 'food' ? tr('Log rice and two eggs', '记一碗饭和两个蛋')
            : tr('Log a drink or ask', '记饮品或查咖啡因');

  return { examples, templates, hint };
}
