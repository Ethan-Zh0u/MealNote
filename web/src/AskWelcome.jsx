import React from 'react';
import { ArrowUpRight, ChevronRight, PencilLine } from 'lucide-react';
import { AskMark } from './AskMark.jsx';
import { useI18n } from './i18n.js';

// The upper point of the orbit is local midnight. Nearby entries share a
// light, so a batch import cannot produce an unbounded number of elements.
const MealOrbit = React.memo(function MealOrbit({ rows }) {
  const lights = new Map();
  for (const row of rows ?? []) {
    if (row.pending || !Number.isFinite(row.created)) continue;
    const date = new Date(row.created);
    const minutes = date.getHours()*60 + date.getMinutes();
    const slot = Math.floor(minutes/15);
    if (!lights.has(slot)) lights.set(slot, row.kind === 'water' || row.kind === 'drink');
  }
  if (!lights.size) return null;
  return <span className="meal-orbit">
    {Array.from(lights, ([slot, fluid]) => {
      const angle = slot * Math.PI/48;
      return <i key={slot} className={fluid ? 'cool' : undefined} style={{
        left: (50 + Math.sin(angle)*50) + '%', top: (50 - Math.cos(angle)*50) + '%',
      }} />;
    })}
  </span>;
});

export function AskWelcome({ examples, templates, disabled, ask, fill, isDay, past, rows }) {
  const { tr } = useI18n();
  return <div className={'ask-welcome' + (isDay ? ' daily-welcome' : '')}>
    {isDay && <div className="welcome-intro">
      <AskMark><MealOrbit rows={rows} /></AskMark>
      <h2>{past ? tr('What did you have that day?', '那天吃了什么？') : tr('What’s on your plate?', '今天想记点什么？')}</h2>
      <p>{tr('Describe a meal, change a portion or ask a question.', '说说吃了什么，也可以改份量、查营养。')}</p>
    </div>}
    <div className="prompts">
      {templates.map(tpl => <button key={tpl.label} type="button" className="template-chip" disabled={disabled} onClick={() => fill(tpl.fill)}>
        <PencilLine size={16} />{tpl.label}<ChevronRight size={16} />
      </button>)}
      {examples.map(q => <button key={q} type="button" disabled={disabled} onClick={() => ask(q)}>
        <span>{q}</span><ArrowUpRight size={17} />
      </button>)}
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
    templates: [], hint:tr('Check totals or change an amount', '查已记营养，或说实际用量'),
  };
  const logWater = { label:tr('Log water', '记水量'),fill:tr('Log 300 mL of water', '记 300 毫升水') };
  const logMeal = { label:tr('Log a meal', '记一餐'), fill:tr('Log ', '帮我记 ') };
  if (view === 'water') return { examples:[water, ...(settings?.waterGoal > 0 ? [tr('Water remaining?', '离饮水目标还差多少？')] : [])],
    templates:[logWater],hint:logWater.fill };
  if (view === 'drink') return { examples:[caffeine, water],
    templates:[{ label:tr('Log a drink', '记饮品'), fill:logMeal.fill }],hint:tr('One cup of latte', '一杯拿铁') };
  return { examples:[calories, protein], templates:view === 'day' ? [logMeal, logWater] : [logMeal],
    hint:tr('Log a portion or check totals', '按份量记录，或查当天营养') };
}

export function askPrompts(options) {
  if (options.localOnly) return localPrompts(options);
  const { initial, drinkOnly, items, past, view, settings, sports, sportsUnit, tr } = options;
  const examples = initial ? [
    drinkOnly ? tr('I drank half', '我只喝了半杯') : tr('I ate half', '我只吃了一半'),
    past ? tr('How did this affect that day?', '这餐对那天的饮食有什么影响？') : tr('How does this affect my day?', '对我今天的饮食有什么影响？'),
    ...(drinkOnly && items[0].kind === 'drink' ? [tr('Save as preset', '存为常用饮品')] : []),
  ] :
    past && ['day', 'food'].includes(view) ? [tr('How many calories did I log that day?', '那天一共摄入了多少热量？'),
      tr('How much protein did I eat that day?', '那天吃了多少蛋白质？'), tr('Review that day', '评价那天吃得怎么样')] :
    view === 'day' ? [tr('What could I eat next?', '下一餐吃什么？'), tr('What if I lift tonight?', '如果今晚练力量呢？'), tr('Review my day', '评价今天吃得怎么样')] :
    view === 'food' ? [tr('What could I eat next?', '下一餐吃什么？'), tr('How are my calories and protein today?', '今天热量和蛋白质够吗？')] :
    view === 'drink' ? [past ? tr('How much caffeine did I log that day?', '那天摄入了多少咖啡因？') : tr('How much caffeine did I log today?', '今天摄入了多少咖啡因？'), tr('Suggest a lower-sugar drink', '推荐一杯低糖饮品')] :
    view === 'water' ? [
      past ? tr('How much water did I drink that day?', '那天喝了多少水？') : tr('How much water did I drink today?', '今天喝了多少水？'),
      ...(settings?.waterGoal > 0 ? [tr('How much water until my goal?', '离饮水目标还差多少？')] : []),
    ] :
    sports ? [tr(`How should I pair ${sports} with training?`, `${sports}和训练怎么搭配？`)] : [];

  const templates = initial ? [
    { label: tr('Fix food or recipe…', '更正食物或做法…'), fill: tr('Actually this was ', '其实这个是 ') },
  ] : view === 'food' ? [
    { label: tr('Log food by text…', '文字记一餐…'), fill: tr('Log ', '帮我记 ') },
  ] : view === 'drink' ? [
    { label: tr('Log a drink…', '文字记饮品…'), fill: tr('Log ', '帮我记 ') },
    { label: tr('Save shortcut…', '存常用饮品…'), fill: tr('Save shortcut: ', '帮我存为常用饮品：') },
  ] : view === 'water' ? [
    { label: tr('Log water (mL)…', '记饮水 (mL)…'), fill: tr('Log 300 mL of water', '帮我记 300 mL 白水') },
    { label: tr('Save drink shortcut…', '存常用饮品…'), fill: tr('Save shortcut: ', '帮我存为常用饮品：') },
  ] : sports ? [
    { label: tr('Create a supplement shortcut…', '创建补剂标签…'), fill: tr('Create a shortcut for ' + sports + ' ', '帮我创建一个' + sports + '标签，品牌是') },
    { label: view === 'creatine' ? tr('Log 5 g creatine…', '记 5 克肌酸…') : tr(`Log ${sports}…`, `记一${sportsUnit}${sports}…`),
      fill: view === 'creatine' ? tr('Log 5 g of creatine', '帮我记 5 克肌酸') : tr(`Log 1 ${sportsUnit} of ${sports}`, `帮我记 1 ${sportsUnit}${sports}`) },
    { label: tr('Look up a product…', '查产品营养…'), fill: tr('Look up nutrition for ', '帮我查一下 ') },
  ] : [
    { label: tr('Log a meal', '记一餐'), fill: tr('Log ', '帮我记 ') },
    { label: tr('New shortcut', '建常用标签'), fill: tr('Create a shortcut for ', '帮我创建快捷标签，') },
  ];

  const hint = initial
    ? (drinkOnly
      ? tr('Ask about this drink or change the amount', '问问这杯，或说实际喝了多少')
      : items.length === 1
        ? tr('Ask about this item or change the amount', '问问这项，或说实际用了多少')
        : tr('Name an item to change its portion', '说出哪一样，要改成多少'))
    : sports ? (view === 'creatine' ? tr('Log 5 g of creatine or ask about timing', '说「记 5 克肌酸」或问训练搭配') : tr(`Log one ${sportsUnit} (or grams) of ${sports}`, `说「记一${sportsUnit}」或直接说克数`))
      : view === 'water' ? tr('Log 300 mL of water', '帮我记 300 毫升白水')
        : view === 'day' ? tr('Ask or log a meal', '记一餐，或问个问题')
          : view === 'food' ? tr('Log a bowl of rice and two eggs', '帮我记一碗米饭和两个鸡蛋')
            : tr('Save a large iced latte as a shortcut', '帮我把大杯冰拿铁存为常用饮品');

  return { examples, templates, hint };
}
