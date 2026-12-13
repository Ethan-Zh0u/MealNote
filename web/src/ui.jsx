import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AskMark } from './AskMark.jsx';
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
  return <div className="screen-bar row">
    <h1 tabIndex={-1}>{title}{day && day !== localDay() && <time dateTime={day}>{day}</time>}</h1>
    <button className="text" type="button" data-page-back="" onClick={back} disabled={backDisabled}><ChevronLeft size={19} />{backText ?? tr('Back', '返回')}</button>
    <span>{action}</span>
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

const calm = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* Readings settle on the new value in about a quarter of a second. */
export function useCalibrated(value, duration = 250) {
  const [shown, setShown] = useState(value);
  const origin = useRef(value);
  useEffect(() => {
    const from = origin.current;
    if (value == null || from == null || value === from || calm()) { origin.current = value; setShown(value); return; }
    const start = performance.now();
    let frame = 0;
    const step = now => {
      const progress = Math.max(0, Math.min(1, (now - start) / duration));
      const current = progress < 1 ? from + (value - from) * (1 - Math.pow(1 - progress, 3)) : value;
      origin.current = current;
      setShown(current);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return calm() ? value : shown;
}

/* One zero-based scale for the original estimate, the whole serving and the amount eaten. */
export function PortionRuler({ served, original, consumed, unit }) {
  const { tr } = useI18n();
  const top = Math.max(served ?? 0, original ?? 0, consumed ?? 0);
  if (!(top > 0)) return null;
  const at = value => `${Math.min(100, Math.max(0, value / top * 100))}%`;
  const eaten = unit === 'mL' ? tr('Drank', '喝了') : tr('Ate', '吃了');
  return <div className="portion">
    <div className="portion-scale" aria-hidden="true">
      {consumed != null && <i className="portion-eaten" style={{ width: at(consumed) }} />}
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

// Share focus handling and Back behavior between label review and saved photos.
export function ReviewSheet({ title, dismiss, onDismiss, className, children }) {
  const sheet = useRef(null);
  const heading = useId();
  useLayoutEffect(() => {
    const dialog = sheet.current;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open','');
    return () => dialog.close?.();
  }, []);
  return <dialog ref={sheet} aria-labelledby={heading} className={'review-sheet ' + className}
    onCancel={event => { event.preventDefault(); onDismiss(); }}>
    <div className="row review-heading">
      <strong id={heading}>{title}</strong>
      <button type="button" className="text" data-panel-back="" onClick={onDismiss}>{dismiss}</button>
    </div>
    {children}
  </dialog>;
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
  return <div className={className ? `disclosure ${className}` : 'disclosure'} data-open={open}>
    <button type="button" className="disclosure-toggle" aria-expanded={open} onClick={() => setOpen(current => !current)}>
      <span>{title}</span>
      <ChevronDown size={18} className="disclosure-chevron" aria-hidden="true" />
    </button>
    {open && <div className="disclosure-panel">{children}</div>}
  </div>;
}

export function AskText({ inputRef, text, change, hint, send }) {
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
    }} />;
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
