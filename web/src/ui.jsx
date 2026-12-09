import React, { useEffect, useRef, useState } from 'react';
import { amountUnit, fields, intake, validAmount } from '../shared/nutrition.js';
import { ChevronDown, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { getLang, nutrientLabel, nutrientUnit, useI18n } from './i18n.js';

const decimalEn = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const decimalZh = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
export const number = value => value == null ? '—' : (getLang() === 'zh' ? decimalZh : decimalEn).format(value);
export const positive = value => value == null || value === '' ? null : Number(value);
export const time = value => new Date(value).toLocaleTimeString(getLang() === 'zh' ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
export function Top({ title, back, action, backText, backDisabled }) {
  const { tr } = useI18n();
  return <div className="screen-bar row">
    <button className="text" type="button" onClick={back} disabled={backDisabled}><ChevronLeft size={19} />{backText ?? tr('Back', '返回')}</button>
    <h2>{title}</h2>
    <span>{action}</span>
  </div>;
}
export function Amount({ label, value, onChange, max = 100000, ...props }) {
  return <label>{label}<input type="number" inputMode="decimal" min="0" max={max} step="any" value={value ?? ''} onChange={event => onChange(event.target.value)} {...props} /></label>;
}
export function Meta({ children }) { return <p className="muted">{children}</p>; }

export function ItemEnergy({ item }) {
  const { lang, tr } = useI18n();
  const kcal = intake(item).kcal;
  const reference = item.estimateTier === 'category_estimate' && !validAmount(item.label?.values?.kcal)
    ? item.fallbackLabel : null;
  if (kcal == null) return item.estimateTier === 'unverified' ? <Meta>{tr('Calories unknown', '热量未知')}</Meta> : null;
  return <Meta>{number(kcal)} {nutrientUnit('kcal', lang)}
    {reference && tr(` · Estimated from ${reference}`, ` · 按${reference}估算`)}</Meta>;
}

export function SupplementAmounts({ item }) {
  const { lang, tr } = useI18n();
  const values = intake(item);
  const details = fields.filter(([key]) => key !== 'kcal' && values[key] != null)
    .map(([key]) => `${nutrientLabel(key, lang)} ${number(values[key])} ${nutrientUnit(key, lang)}`);
  if (validAmount(item.consumed) && item.gramsPerUnit > 0) {
    details.unshift(tr(`Consumed weight ${number(item.consumed * item.gramsPerUnit)} g`, `食用重量 ${number(item.consumed * item.gramsPerUnit)} g`));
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
      const progress = Math.min(1, (now - start) / duration);
      setShown(from + (value - from) * (1 - Math.pow(1 - progress, 3)));
      if (progress < 1) frame = requestAnimationFrame(step);
      else origin.current = value;
    };
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); origin.current = value; };
  }, [value, duration]);
  return shown;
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

export function portionText(item, lang = getLang()) {
  if (item.consumed != null) return `${number(item.consumed)} ${amountUnit(item)}`;
  if (item.servingFraction == null) return lang === 'zh' ? '份量未知' : 'Portion unknown';
  const drink = item.kind === 'drink';
  if (item.servingFraction === 0.5) return lang === 'zh' ? drink ? '半杯' : '半份' : drink ? 'Half a drink' : 'Half a serving';
  const unit = lang === 'zh' ? drink ? '杯' : '份' : drink ? 'drink' : 'serving';
  return `${number(item.servingFraction)} ${unit}`;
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

export function AskEntry({ onClick, children, capabilities = [], compact = false, disabled }) {
  return <button type="button" className={compact ? 'ask-action is-compact' : 'ask-action'} onClick={onClick} disabled={disabled}>
    <span className="ask-orb" aria-hidden="true"><Sparkles size={compact ? 18 : 21} strokeWidth={2.15} /></span>
    <span className="ask-body">
      <span className="ask-title-row">
        <span className="ask-title">Ask AI</span>
      </span>
      {children && <small className="ask-summary">{children}</small>}
      {capabilities.length > 0 && <span className="ask-caps">
        {capabilities.map(cap => <span key={cap} className="ask-cap"><i aria-hidden="true" />{cap}</span>)}
      </span>}
    </span>
    <span className="ask-arrow" aria-hidden="true"><ChevronRight size={18} /></span>
  </button>;
}

export function Sources({ links }) {
  if (!links?.length) return null;
  return <div className="sources">{links.filter(link => /^https?:\/\//.test(link.url)).map(link =>
    <a key={link.url} target="_blank" rel="noreferrer" href={link.url}>{link.title}</a>)}</div>;
}
