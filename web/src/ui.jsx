import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { getLang, useI18n } from './i18n.js';

const decimalEn = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const decimalZh = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
export const number = value => value == null ? '—' : (getLang() === 'zh' ? decimalZh : decimalEn).format(value);
export const positive = value => value == null || value === '' ? null : Number(value);
export const time = value => new Date(value).toLocaleTimeString(getLang() === 'zh' ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
export function Top({ title, back, action, backText }) {
  const { tr } = useI18n();
  return <div className="screen-bar row">
    <button className="text" type="button" onClick={back}><ChevronLeft size={19} />{backText ?? tr('Back', '返回')}</button>
    <h2>{title}</h2>
    <span>{action}</span>
  </div>;
}
export function Amount({ label, value, onChange, max = 100000, ...props }) {
  return <label>{label}<input type="number" inputMode="decimal" min="0" max={max} step="any" value={value ?? ''} onChange={event => onChange(event.target.value)} {...props} /></label>;
}
export function Meta({ children }) { return <p className="muted">{children}</p>; }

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
