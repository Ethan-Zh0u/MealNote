import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { AskMark } from './AskMark.jsx';
import { canAnimate, finished, play, project, rubberband } from './motion.js';
import { ghostOut } from './pageMotion.js';
import { localDay } from './local.js';
import { periodName } from '../shared/journal-date.js';
import { amountUnit, fields, intake, validAmount } from '../shared/nutrition.js';
import { ChevronDown, ChevronLeft, ChevronRight, Images, Maximize2 } from 'lucide-react';
import { formatNumber as number, getLang, nutrientLabel, nutrientUnit, useI18n } from './i18n.js';

export { number };
export const positive = value => value == null || value === '' ? null : Number(value);
export const time = value => periodName(value?.period, getLang()) ??
  new Date(value?.created ?? value).toLocaleTimeString(getLang() === 'zh' ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
export function Top({ title, day, back, action, backText, backDisabled }) {
  const { tr } = useI18n();
  return <div className="screen-bar">
    <h1 tabIndex={-1}>{title}{day && day !== localDay() && <time dateTime={day}>{day}</time>}</h1>
    <button className="text screen-back" type="button" data-page-back="" onClick={back} disabled={backDisabled}><ChevronLeft size={22} strokeWidth={2.2} />{backText ?? tr('Back', '返回')}</button>
    <span className="screen-action">{action}</span>
  </div>;
}
export function Amount({ label, value, onChange, max = 100000, ...props }) {
  return <label>{label}<input type="number" inputMode="decimal" min="0" max={max} step="any" value={value ?? ''} onChange={event => onChange(event.target.value)} {...props} /></label>;
}
export function Meta({ children }) { return <p className="muted">{children}</p>; }

export function SupplementAmounts({ item, keys }) {
  const { lang, tr } = useI18n();
  const values = intake(item);
  const details = fields.filter(([key]) => (!keys || keys.includes(key)) && values[key] != null)
    .map(([key]) => `${nutrientLabel(key, lang)} ${number(values[key])} ${nutrientUnit(key, lang)}`);
  if (item.unit !== 'g' && validAmount(item.consumed) && item.gramsPerUnit > 0) {
    details.unshift(tr(`Weight ${number(item.consumed * item.gramsPerUnit)} g`, `重量 ${number(item.consumed * item.gramsPerUnit)} g`));
  }
  if (fields.every(([key]) => values[key] == null)) {
    const hasLabel = item.label?.basis === 'g' && Object.values(item.label.values ?? {}).some(validAmount);
    details.push(hasLabel
      ? tr(`Enter grams per ${amountUnit(item)} to calculate nutrition from the label.`, `填入每${amountUnit(item)}的克重后，就能按标签换算营养。`)
      : tr('Nutrition unknown', '营养数据未知'));
  }
  return details.length > 0 && <Meta>{details.join(' · ')}</Meta>;
}

/* One zero-based scale for the original estimate, the whole serving and the amount eaten. */
export function PortionRuler({ served, original, consumed, unit }) {
  const { tr } = useI18n();
  const top = Math.max(served ?? 0, original ?? 0, consumed ?? 0);
  if (!(top > 0)) return null;
  const fraction = value => Math.min(1, Math.max(0, value / top));
  const at = value => `${fraction(value) * 100}%`;
  const eaten = unit === 'mL' ? tr('Drank', '喝了') : tr('Ate', '吃了');
  return <div className="portion">
    <div className="portion-scale" aria-hidden="true">
      {consumed != null && <i className="portion-eaten" style={{ transform: `scaleX(${fraction(consumed)})` }} />}
      {served != null && <i className="portion-served" style={{ left: at(served) }} />}
      {original != null && <i className="portion-original" style={{ left: at(original) }} />}
    </div>
    <div className="portion-legend">
      {consumed != null && <span><i className="key eaten" />{eaten} <b>{number(consumed)} {unit}</b></span>}
      {served != null && <span><i className="key served" />{tr('Served', '整份')} <b>{number(served)} {unit}</b></span>}
      {original != null && original !== served && <span><i className="key original" />{tr('Original estimate', '原始估算')} <b>{number(original)} {unit}</b></span>}
    </div>
  </div>;
}

const countNames = new Map([
  ['item',['个','egg']], ['slice',['片','slice']], ['medium apple',['个','apple']], ['banana',['根','banana']],
]);

// A custom serving no longer represents one catalogue item. Show grams in
// that case instead of saying, for example, that 100 g is both one and two eggs.
export function countName(item, lang, base = item.portionSize ?? item.served) {
  if (item.kind !== 'food' || !(base > 0) || base !== item.gramsPerPortion) return null;
  return countNames.get(item.portion)?.[lang === 'zh' ? 0 : 1] ?? null;
}

export function portionText(item, lang = getLang()) {
  if (item.consumed != null) return `${number(item.consumed)} ${amountUnit(item)}`;
  if (item.servingFraction == null) return lang === 'zh' ? '份量未知' : 'Portion unknown';
  const drink = item.kind === 'drink';
  if (item.servingFraction === 0.5) return lang === 'zh' ? drink ? '半杯' : '半份' : drink ? 'Half a drink' : 'Half a serving';
  const unit = lang === 'zh' ? drink ? '杯' : '份' : drink ? 'drink' : 'serving';
  return `${number(item.servingFraction)} ${unit}`;
}

// Reference-counted sheet depth so stacked sheets keep the background receded
// until the last sheet closes, and always clean up inline transform-origin.
const receded = new Map();

function acquireRecede() {
  const page = document.querySelector('.journal > .journal-home:not([hidden]) > .home-stage, .journal > [data-journal-page]:not([hidden]) > .screen');
  if (!page) return () => {};
  const count = (receded.get(page) ?? 0) + 1;
  receded.set(page, count);
  if (count === 1) {
    page.style.transformOrigin = `50% ${Math.round(window.scrollY + window.innerHeight * 0.4)}px`;
    page.setAttribute('data-receded', '');
  }
  let released = false;
  return (immediate = false) => {
    if (released) return;
    released = true;
    const next = (receded.get(page) ?? 1) - 1;
    if (next > 0) {
      receded.set(page, next);
      return;
    }
    receded.delete(page);
    page.removeAttribute('data-receded');
    const clearOrigin = () => {
      if (!receded.has(page)) page.style.removeProperty('transform-origin');
    };
    if (immediate || !canAnimate()) {
      clearOrigin();
      return;
    }
    const onEnd = event => {
      if (event.target === page && event.propertyName === 'transform') {
        clearTimeout(timer);
        page.removeEventListener('transitionend', onEnd);
        clearOrigin();
      }
    };
    const timer = setTimeout(() => {
      page.removeEventListener('transitionend', onEnd);
      clearOrigin();
    }, 400);
    page.addEventListener('transitionend', onEnd);
  };
}

// A bottom sheet that rises from the thumb edge. Drag the grabber down to
// dismiss; a flick is projected to its resting point. Without the Web
// Animations API (tests) every close is immediate.
export function ReviewSheet({ title, dismiss, onDismiss, handoffRef, className = '', children }) {
  const sheet = useRef(null);
  const heading = useId();
  const opener = useRef(null);
  const closing = useRef(false);
  const release = useRef(() => {});
  const drag = useRef(null);
  useLayoutEffect(() => {
    const dialog = sheet.current;
    opener.current = handoffRef ? document.querySelector('.dock-more') : document.activeElement;
    document.querySelectorAll('.journal > .motion-layer[data-depth=sheet]').forEach(node => node.remove());
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open','');
    release.current = acquireRecede();
    play(dialog, [{ transform: 'translate3d(0, 100%, 0)' }, { transform: 'translate3d(0, 0, 0)' }], 'snappy');
    dialog.querySelector('[data-panel-back]')?.focus({ preventScroll: true });
    return () => {
      const handingOff = !!handoffRef?.current;
      const skipExit = handingOff || !!dialog.closest('[data-native-back]');
      release.current(skipExit);
      // Only ghost-slide out when unmounted in place (e.g. confirming a label
      // sheet). Navigation handoffs let the incoming page slide in cleanly.
      if (!skipExit) ghostOut(dialog);
      dialog.close?.();
      if (!handingOff && opener.current?.isConnected && !opener.current.disabled) {
        opener.current.focus({ preventScroll: true });
      }
    };
  }, []);
  function close() {
    if (closing.current) return;
    closing.current = true;
    onDismiss();
  }
  function down(event) {
    if (closing.current || drag.current || event.button > 0 || event.target.closest('button')) return;
    const dialog = sheet.current;
    const running = dialog.getAnimations?.() ?? [];
    let offset = 0;
    if (running.length) {
      // Intercept an entrance or snap-back exactly where the finger landed.
      const top = dialog.getBoundingClientRect().top;
      running.forEach(animation => animation.cancel());
      offset = top - dialog.getBoundingClientRect().top;
      dialog.style.transform = `translate3d(0, ${offset}px, 0)`;
    }
    drag.current = { id: event.pointerId, y: event.clientY, start: offset, offset, samples: [[event.timeStamp, event.clientY]] };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function move(event) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    const dy = state.start + event.clientY - state.y;
    state.offset = dy >= 0 ? dy : rubberband(dy, 260);
    state.samples = [...state.samples.slice(-4), [event.timeStamp, event.clientY]];
    sheet.current.style.transform = `translate3d(0, ${state.offset}px, 0)`;
  }
  function up(event) {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    drag.current = null;
    const [[t0, y0], [t1, y1]] = [state.samples[0], state.samples.at(-1)];
    const velocity = t1 > t0 && event.timeStamp - t1 < 100 ? ((y1 - y0) / (t1 - t0)) * 1000 : 0;
    const height = sheet.current.getBoundingClientRect().height;
    if (event.type === 'pointerup' && state.offset - state.start > 5 &&
      (state.offset + project(velocity) > height * 0.45 || velocity > 900)) { close(); return; }
    const dialog = sheet.current;
    dialog.style.transform = '';
    play(dialog, [{ transform: `translate3d(0, ${state.offset}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }], 'snappy');
  }
  return <dialog ref={sheet} aria-labelledby={heading} className={'review-sheet ' + className}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === sheet.current) close(); }}>
    <div className="sheet-handle" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
      <span className="sheet-grabber" aria-hidden="true" />
      <div className="review-heading">
        <strong id={heading}>{title}</strong>
        <button type="button" className="text" data-panel-back="" onClick={() => close()}>{dismiss}</button>
      </div>
    </div>
    <div className="sheet-body">{children}</div>
  </dialog>;
}

// Digits that changed roll in from the direction of change; the others stay put.
export function Rolling({ value, className }) {
  const node = useRef(null);
  const before = useRef(value);
  const text = String(value);
  useLayoutEffect(() => {
    const previous = String(before.current);
    before.current = value;
    if (previous === text || !node.current || !canAnimate()) return;
    const numeric = s => parseFloat(s.replace(/[^\d.]/g, '')) || 0;
    const rise = numeric(text) >= numeric(previous);
    const cells = node.current.children;
    for (let i = 1; i <= text.length; i++) {
      const now = text[text.length - i];
      if (!/\d/.test(now) || previous[previous.length - i] === now) continue;
      play(cells[text.length - i], [
        { transform: `translate3d(0, ${rise ? 0.6 : -0.6}em, 0)`, opacity: 0 },
        { transform: 'translate3d(0, 0, 0)', opacity: 1 },
      ], 'snappy', { delay: (i - 1) * 24 });
    }
  }, [text]);
  return <span ref={node} className={className ? 'rolling ' + className : 'rolling'}>
    {[...text].map((char, i) => <span key={text.length - i}>{char}</span>)}
  </span>;
}

export function MealPhotos({ photos, name, disabled }) {
  const { tr } = useI18n();
  const [open, setOpen] = useState(false);
  const count = photos.length;
  if (!count) return null;
  return <>
    <button type="button" className="meal-photos" disabled={disabled} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <img src={photos[0].data} className="meal-preview" alt="" />
      <span>{count > 1 ? <>
        <Images size={14} aria-hidden="true" />
        <span className="sr-only">{tr('View ', '查看 ')}</span>{count}<span className="sr-only">{tr(' photos', ' 张照片')}</span>
      </> : <>
        <Maximize2 size={14} aria-hidden="true" /><span className="sr-only">{tr('View photo', '查看照片')}</span>
      </>}</span>
    </button>
    {open && <ReviewSheet className="photo-sheet" title={tr('Photos', '照片')}
      dismiss={tr('Close', '关闭')} onDismiss={() => setOpen(false)}>
      {photos.map(({ data }, index) => <img key={index} src={data}
        alt={name + ' · ' + tr(`Photo ${index + 1} of ${count}`, `第 ${index + 1} 张，共 ${count} 张`)} />)}
    </ReviewSheet>}
  </>;
}

export function Disclosure({ title, defaultOpen = false, className = '', children }) {
  const [open, setOpen] = useState(defaultOpen);
  const panel = useRef(null);
  const [folding, setFolding] = useState(false);
  useLayoutEffect(() => {
    if (!folding) return;
    const animation = play(panel.current, [{ opacity: 1, transform: 'translate3d(0, 0, 0)' },
      { opacity: 0, transform: 'translate3d(0, -6px, 0)' }], 'exit', { duration: 180, fill: 'both' });
    let active = true;
    void finished(animation).then(() => { if (active) setFolding(false); });
    return () => { active = false; animation?.cancel(); };
  }, [folding]);
  function toggle() {
    // Retire the controls immediately. A second tap can reverse the exit.
    setFolding(open && canAnimate());
    setOpen(!open);
  }
  return <div className={className ? `disclosure ${className}` : 'disclosure'} data-open={open}>
    <button type="button" className="disclosure-toggle" aria-expanded={open} onClick={toggle}>
      <span>{title}</span>
      <ChevronDown size={18} className="disclosure-chevron" aria-hidden="true" />
    </button>
    {(open || folding) && <div className="disclosure-panel" inert={folding} ref={panel}>{children}</div>}
  </div>;
}

export function AskText({ inputRef, text, change, hint, send, ...props }) {
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || window.CSS?.supports?.('field-sizing', 'content')) return;
    el.style.height = 'auto';
    if (el.scrollHeight) el.style.height = el.scrollHeight + 'px';
  }, [text, inputRef, hint]);
  return <textarea ref={inputRef} aria-label="Ask AI" rows={1} enterKeyHint="send" placeholder={hint}
    maxLength={600} value={text} onChange={event => change(event.target.value)} onKeyDown={event => {
      if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (text.trim()) send();
    }} {...props} />;
}

export function AskEntry({ onClick, children, compact = false, disabled }) {
  return <button type="button" className={compact ? 'ask-action is-compact' : 'ask-action'} onClick={onClick} disabled={disabled}>
    <AskMark />
    <span className="ask-body">
      <span className="ask-title">Ask AI</span>
      {children && <small className="ask-summary">{children}</small>}
    </span>
    <ChevronRight size={18} aria-hidden="true" />
  </button>;
}

export function Sources({ links }) {
  if (!links?.length) return null;
  return <div className="sources">{links.filter(link => /^https?:\/\//.test(link.url)).map(link =>
    <a key={link.url} target="_blank" rel="noreferrer" href={link.url}>{link.title}</a>)}</div>;
}
