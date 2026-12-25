import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, History, Plus, RotateCcw, X } from 'lucide-react';
import { amountUnit, intake, summarize } from '../shared/nutrition.js';
import { newestMealFirst } from '../shared/journal-date.js';
import { applyPortion, drinkPreset } from '../shared/journal-context.js';
import { recipesFor, readyRecipe, supplementItem, supplementKinds } from '../shared/supplements.js';
import { validPreviewItem } from '../shared/conversation.js';
import { nutrientUnit, useI18n } from './i18n.js';
import { AskMark } from './AskMark.jsx';
import { LogIcon } from './LogIcon.jsx';
import { play } from './motion.js';
import { useLogReceipt } from './useLogReceipt.jsx';
import { AskText, Meta, number, portionText } from './ui.jsx';

export { LogIcon };

export function QuickEntry({ ask, capture, openMore, past, text, setText, pendingReview }) {
  const { tr } = useI18n();
  const input = useRef(null);
  const captureBtn = useRef(null);
  const moreBtn = useRef(null);
  const prevCaptureLeft = useRef(null);
  const endPress = useRef(null);
  useLayoutEffect(() => () => endPress.current?.(), []);
  const [typing, setTyping] = useState(false);
  const [composing, setComposing] = useState(false);
  const hasText = !!text.trim();
  const empty = !text && !composing;
  const editing = typing || composing;

  // Keep the Photo button gliding cleanly via pure-GPU FLIP when the composer
  // expands or returns to rest, instead of jumping or replaying pop-in.
  useLayoutEffect(() => {
    const el = captureBtn.current;
    if (!el || el.closest('[hidden]')) return;
    const nextLeft = el.getBoundingClientRect().left;
    const prevLeft = prevCaptureLeft.current;
    prevCaptureLeft.current = nextLeft;
    if (prevLeft != null && Math.abs(prevLeft - nextLeft) > 1) {
      play(el, [{ transform: `translate3d(${prevLeft - nextLeft}px, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }], 'snappy');
      if (!editing && moreBtn.current) {
        play(moreBtn.current, [{ opacity: 0, transform: 'scale(0.84)' }, { opacity: 1, transform: 'scale(1)' }], 'snappy');
      }
    }
  }, [editing]);

  function submit() {
    if (!hasText) return;
    setTyping(false);
    ask(text.trim());
    setText('');
  }
  // On touch, blur may arrive between pointerdown and click. Keep the same
  // layout until the click, even if the field lost focus at pointerup.
  const keepTargetSteady = {
    onMouseDown: event => event.preventDefault(),
    onPointerDown: event => {
      if (event.button > 0 || !typing) return;
      endPress.current?.();
      let frame;
      const cleanup = () => {
        window.removeEventListener('pointerup', release);
        window.removeEventListener('pointercancel', release);
        if (frame != null) cancelAnimationFrame(frame);
        endPress.current = null;
      };
      const finish = () => {
        cleanup();
        if (document.activeElement !== input.current) setTyping(false);
      };
      const release = up => {
        if (up.pointerId !== event.pointerId) return;
        if (up.type === 'pointercancel') finish();
        else frame = requestAnimationFrame(finish);
      };
      endPress.current = cleanup;
      window.addEventListener('pointerup', release);
      window.addEventListener('pointercancel', release);
    },
    onClickCapture: () => endPress.current?.(),
  };
  return <div className="home-dock">
    <form className="quick-ask" data-filled={hasText} data-editing={editing || undefined} data-empty={empty || undefined}
      onSubmit={e => { e.preventDefault(); submit(); }}>
      {!hasText && pendingReview && <div className="quick-hints">
        <button type="button" onClick={() => ask()}><RotateCcw size={15} />
          <span>{tr('Resume review', '继续核对')} · {pendingReview}</span>
        </button>
      </div>}
      {/* The field is Ask AI. Photo is the one filled control on the home screen. */}
      <div className="dock-row">
        <div className="quick-field">
          <button type="button" className="ask-wordmark" aria-label="Ask AI" {...keepTargetSteady} onClick={() => { input.current?.blur(); setTyping(false); ask(); }}><AskMark /></button>
          <AskText inputRef={input} text={text} change={setText} send={submit}
            onFocus={() => setTyping(true)}
            onBlur={() => { if (!endPress.current) setTyping(false); }}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
            hint={past ? tr('Log that day', '补记那天') : tr('Ask AI or log', '问 AI 或记餐')} />
          <button type="submit" className="quick-send" aria-label={tr('Send', '发送')} disabled={!hasText} {...keepTargetSteady}><ArrowUp size={18} strokeWidth={2.4} /></button>
        </div>
        <button ref={captureBtn} type="button" className="dock-capture" aria-label={tr('Photo', '拍餐食')} {...keepTargetSteady}
          onClick={() => { input.current?.blur(); setTyping(false); capture(); }}>
          <LogIcon icon="capture" size={24} />
        </button>
        <button ref={moreBtn} type="button" className="dock-more icon" aria-label={tr('More', '更多')} aria-haspopup="dialog" onClick={openMore}>
          <Plus size={22} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </form>
  </div>;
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
  const meals = [...(settings.meals ?? [])]
    .filter(meal => meal?.items?.length)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  for (const meal of meals) {
    add('meal-' + meal.id, meal.name, meal.items);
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
    if (row.items.some(i => i.kind !== 'water') && row.items.every(i => i.consumed > 0 &&
        (i.kind === 'water' || intake(i).kcal != null))) {
      add('row-' + row.id, row.name, row.items);
    }
    if (choices.length >= 3) break;
  }
  const used = new Set(choices.map(row => row.signature));
  return [...saved.slice(0, 3), ...choices, ...saved.slice(3).filter(row => !used.has(row.signature))].slice(0, 6);
}

export function QuickRepeat({ settings, records, save, undo, onManage, onBusyChange, children }) {
  const [expanded, setExpanded] = useState(false);
  const { lang, tr } = useI18n();
  const choices = useMemo(() => repeatChoices(settings, records, lang), [settings, records, lang]);
  const [picked, setSelection] = useState(null);
  const selection = choices.find(c => c.key === picked?.key && c.signature === picked.signature);
  const [factor, setFactor] = useState(1);
  const { busy, setBusy, setStatus, receipt } = useLogReceipt(records, undo);
  const active = busy || (expanded && choices.length > 0);
  useLayoutEffect(() => {
    onBusyChange(active);
    return () => onBusyChange(false);
  }, [active, onBusyChange]);
  if (!choices.length) return <div className="row timeline-head">{children}</div>;
  function adjusted(multiplier) {
    if (multiplier === 1) return selection.items;
    const items = selection.items.map(item => {
      const weighed = item.kind === 'supplement' && item.measuredGrams > 0;
      return applyPortion(item, { kind: 'amount', value: (weighed ? item.measuredGrams : item.consumed) * multiplier,
        unit: weighed ? 'g' : amountUnit(item) });
    });
    return items.every(item => item?.consumed > 0 && validPreviewItem(item)) ? items : null;
  }
  const items = selection && adjusted(factor);
  const total = items && summarize([{ items }]);
  async function confirm() {
    if (!items || busy) return;
    setBusy(true);
    try {
      const entry = await save(items, selection.title);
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
      {onManage && <button type="button" className="text" disabled={busy} onClick={onManage}>
        {tr('Manage my usuals', '管理我的常用')}
      </button>}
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
