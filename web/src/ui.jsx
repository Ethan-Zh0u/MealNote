import React from 'react';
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
