import React, { useMemo, useRef, useState } from 'react';
import { ArrowUp, BookmarkPlus, Check, ChevronDown, Droplet, History, Plus, RotateCcw, Soup, X } from 'lucide-react';
import { amountUnit, intake, summarize } from '../shared/nutrition.js';
import { newestMealFirst } from '../shared/journal-date.js';
import { applyPortion, drinkPreset } from '../shared/journal-context.js';
import { recipesFor, readyRecipe, supplementItem, supplementKinds } from '../shared/supplements.js';
import { validPreviewItem } from '../shared/conversation.js';
import { nutrientUnit, useI18n } from './i18n.js';
import { AskMark, InkLine } from './AskMark.jsx';
import { useLogReceipt } from './useLogReceipt.jsx';
import { AskText, Meta, number, portionText } from './ui.jsx';

export function LogIcon({ icon }) {
  const art = {
    capture: <><path d="M6 9h3l2-3h6l2 3h3q2 0 2 2v10q0 2-2 2H6q-2 0-2-2V11q0-2 2-2Z"/>
      <circle cx="14" cy="16" r="4.4"/><path d="M20.5 12h.2"/></>,
    food: <><path d="M3 13c1.1 7 5.4 9 11 9s10-2.7 11-9H3Zm7 9v2h8v-2"/>
      <path d="M6 12.5Q9 7 15 10M14 11c0-4 5-6 7-6 .1 4-1 6-4 8"/></>,
    drinks: <><path d="M4 10h15v6q0 6-7.5 6T4 16Zm15 1h1.5c5 0 4.6 7-1.5 7"/>
      <path d="M8 7c-2-2 1-2 0-4m5 4c-2-2 1-2 0-4M4 24h16"/></>,
    supplements: <><path d="m7 10 1.4 12q.2 2 2 2h7.2q1.8 0 2-2L21 10M6 10h16V8q0-2-2-2H8Q6 6 6 8ZM11 6V3h6v3"/>
      <path d="M8 16q3-2 6 0t6 0M17 13h3M17 19h2"/></>,
    water: <><path d="M14 3C12 8 6 12 6 16a8 8 0 0 0 16 0c0-4-6-8-8-13Z"/>
      <path d="M10 16a4 4 0 0 0 2.4 3.8"/></>,
  };
  return <svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28" fill="none"
    stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round">{art[icon]}</svg>;
}

export function QuickEntry({ ask, open, capture, past, backToday, text, setText, pendingReview, localOnly }) {
  const { tr } = useI18n();
  const input = useRef(null);
  function submit() {
    if (!text.trim()) return;
    ask(text.trim());
    setText('');
  }
  const startLabel = () => {
    setText(tr('Create a shortcut for ', '帮我创建快捷标签，'));
    input.current.focus();
  };
  const entries = [
    ['capture', tr('Photo', '拍餐食')],
    ['food', tr('Food', '记食物')],
    ['drinks', tr('Drinks', '记饮品')],
    ['supplements', tr('Supps', '记补剂')],
    ['water', tr('Water', '记饮水')],
  ];
  return <>
    {past && <div className="backfill-bar row">
      <strong>{tr('Logging to ' + past, '补记到 ' + past)}</strong>
      <button className="text" onClick={backToday}><RotateCcw size={15} />{tr('Today', '回到今天')}</button>
    </div>}
    <form className="quick-ask" data-filled={!!text.trim()} onSubmit={e => { e.preventDefault(); submit(); }}>
      <div className="row ask-heading">
        <button type="button" className="ask-wordmark" onClick={() => ask()}><AskMark /><span>Ask AI</span></button>
        <button type="button" className="quick-history" onClick={() => ask()}>
          <History size={16} />{tr('Chat history', '对话记录')}
        </button>
      </div>
      <div className="quick-field">
        <AskText inputRef={input} text={text} change={setText} send={submit}
          hint={past ? tr('What did you have that day?', '那天吃了什么？') : tr('What did you have?', '今天吃了什么？')} />
        <InkLine />
        <button type="submit" className="quick-send" aria-label={tr('Send', '发送')} disabled={!text.trim()}><ArrowUp size={23} /></button>
      </div>
      {!text && pendingReview && <div className="quick-hints">
        <button type="button" onClick={() => ask()}><RotateCcw size={16} />
          {tr('Resume review', '继续核对')} · {pendingReview}
        </button>
      </div>}
      {!text && !pendingReview && localOnly && <div className="quick-hints">
        <button type="button" onClick={() => ask(tr('Log water', '记水'))}><Droplet size={16} />{tr('Log water', '记水量')}</button>
        <button type="button" onClick={() => ask(past ? tr('Calories that day?', '那天的热量？') : tr('Calories today?', '今天的热量？'))}>
          <Soup size={17} />{tr('Check calories', '查热量')}
        </button>
      </div>}
      {!text && !pendingReview && !localOnly && <div className="quick-hints">
        <button type="button" onClick={startLabel}><BookmarkPlus size={16} />{tr('New shortcut', '建常用标签')}</button>
        <button type="button" onClick={() => ask(past ? tr('Review that day', '评价那天吃得怎么样') : tr('What could I eat next?', '下一餐吃什么？'))}>
          <Soup size={17} />{past ? tr('Review that day', '回顾这一天') : tr('Next meal ideas', '下一餐吃什么？')}
        </button>
      </div>}
      {text && <p className="quick-tip">{tr('Review before saving.', '确认后才会记入日记')}</p>}
    </form>
    <nav className="log-actions" aria-label={tr('Add entry', '新增记录')}>
      {entries.map(([key, title]) => <button key={key} type="button"
        aria-label={key === 'supplements' ? tr('Supps · Supplements', title) : undefined}
        onClick={key === 'capture' ? capture : () => open(key)}>
        <LogIcon icon={key} />{title}
      </button>)}
    </nav>
  </>;
}

// A repeat copies only food items, never the old entry, its photos, chat or reminders.
function repeatChoices(settings, records, lang) {
  const choices = [];
  const names = new Set();
  function add(key, title, items) {
    if (!items?.length || !items.every(validPreviewItem)) return;
    const signature = JSON.stringify(items.map(i => [i.name, i.kind, i.served, i.consumed, portionText(i, lang), intake(i)]));
    if (names.has(signature)) return;
    names.add(signature);
    choices.push({ key, title, items, signature });
  }
  const recipes = supplementKinds.flatMap(kind => recipesFor(settings, kind).map(recipe => ({ kind, recipe })))
    .filter(({ recipe }) => !recipe.draft)
    .sort((a, b) => (b.recipe.updatedAt ?? 0) - (a.recipe.updatedAt ?? 0));
  for (const { kind, recipe } of recipes) {
    const item = supplementItem(kind, 1, lang, recipe);
    if (readyRecipe(item)) add('recipe-' + recipe.id, item.name, [item]);
  }
  for (const tag of settings.tags ?? []) {
    const item = drinkPreset(tag);
    if (readyRecipe(item)) add('tag-' + tag.id, item.name, [item]);
  }
  const saved = choices.splice(0);
  names.clear();
  for (const option of saved.slice(0, 3)) names.add(option.signature);
  for (const row of records.filter(r => !r.pending && r.items?.length).sort(newestMealFirst)) {
    if (row.items.some(i=>i.kind !== 'water') && row.items.every(i => i.consumed > 0 &&
        (i.kind === 'water' || intake(i).kcal != null))) {
      add('row-' + row.id, row.name, row.items);
    }
    if (choices.length >= 3) break;
  }
  const used = new Set(choices.map(row => row.signature));
  return [...saved.slice(0, 3), ...choices, ...saved.slice(3).filter(row => !used.has(row.signature))].slice(0, 6);
}

export function QuickRepeat({ settings, records, save, undo, children }) {
  const [expanded, setExpanded] = useState(false);
  const { lang, tr } = useI18n();
  const choices = useMemo(() => repeatChoices(settings, records, lang), [settings, records, lang]);
  const [picked, setSelection] = useState(null);
  const selection = choices.find(c => c.key === picked?.key && c.signature === picked.signature);
  const [factor, setFactor] = useState(1);
  const { busy, setBusy, setStatus, receipt } = useLogReceipt(records, undo);
  if (!choices.length) return <div className="row timeline-head">{children}</div>;
  function adjusted(multiplier) {
    if (multiplier === 1) return selection.items;
    const items = selection.items.map(item => {
      const weighed = item.kind === 'supplement' && item.measuredGrams > 0;
      return applyPortion(item, { kind:'amount', value:(weighed ? item.measuredGrams : item.consumed)*multiplier,
        unit:weighed ? 'g' : amountUnit(item) });
    });
    return items.every(item => item?.consumed > 0 && validPreviewItem(item)) ? items : null;
  }
  const items = selection && adjusted(factor);
  const total = items && summarize([{ items }]);
  async function confirm() {
    if (!items || busy) return;
    setBusy(true);
    try {
      const entry = await save(items);
      setStatus(tr('Logged ', '已记录') + selection.title, entry);
      setSelection(null);
    } catch (issue) { setStatus(issue.message); }
    finally { setBusy(false); }
  }
  return <>
    <div className="row timeline-head">
      {children}
      <button className="text repeat-toggle" type="button" disabled={busy} aria-expanded={expanded}
        onClick={() => { setExpanded(!expanded); setSelection(null); }}>
        <History size={15} />{tr('Usuals & recent', '常用与最近')}<ChevronDown size={14} />
      </button>
    </div>
    {expanded && <div className="quick-repeat">
      <div className="repeat-list">
        {choices.map(choice => <button key={choice.key} disabled={busy} aria-pressed={selection?.key === choice.key}
          onClick={() => { setSelection(selection?.key === choice.key ? null : choice); setFactor(1); setStatus(''); }}>
          <Plus size={16} /> <span>{choice.title}
            {choice.items.length === 1 && choices.some(c => c !== choice && c.title === choice.title) &&
              ' · ' + portionText(choice.items[0], lang)}</span>
        </button>)}
      </div>
      {selection && items && <div className="repeat-review stack">
        <div className="row"><strong>{selection.title}</strong>
          <button className="icon" aria-label={tr('Cancel', '取消')} disabled={busy} onClick={() => setSelection(null)}><X size={18} /></button>
        </div>
        {items.map(item => <div key={item.id} className="row"><span>{item.name}</span><span>{portionText(item)}</span></div>)}
        <div className="segments">
          {[0.5, 1, 1.5, 2].map(n => <button key={n} disabled={busy || !adjusted(n)} onClick={() => setFactor(n)} aria-pressed={factor === n}>{n}×</button>)}
        </div>
        <Meta>{total.kcal.known ? number(total.kcal.value) + ' ' + nutrientUnit('kcal', lang) : tr('Calories unknown', '热量未知')}
          {total.protein.known > 0 && tr(' · Protein ', ' · 蛋白质 ') + number(total.protein.value) + ' g'}
          {items.some(i => i.estimateTier === 'category_estimate') && tr(' · Category estimate', ' · 含同类估算')}</Meta>
        <button className="primary" disabled={busy} onClick={confirm}><Check size={17} />{tr('Log this intake', '记录本次摄入')}</button>
      </div>}
    </div>}
    {receipt}
  </>;
}
