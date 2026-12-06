import React from 'react';
import { ChevronLeft } from 'lucide-react';

const decimal = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
export const number = value => value == null ? '—' : decimal.format(value);
export const positive = value => value == null || value === '' ? null : Number(value);
export const time = value => new Date(value).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
export const typeNames = { food: '食物', drink: '饮品', water: '白水', supplement: '补剂', both: '餐食' };
export function Top({ title, back, action, backText = '返回' }) {
  return <div className="screen-bar row">
    <button className="text" type="button" onClick={back}><ChevronLeft size={19} />{backText}</button>
    <h2>{title}</h2>
    <span>{action}</span>
  </div>;
}
export function Amount({ label, value, onChange, max = 100000, ...props }) {
  return <label>{label}<input type="number" inputMode="decimal" min="0" max={max} step="any" value={value ?? ''} onChange={event => onChange(event.target.value)} {...props} /></label>;
}
export function Meta({ children }) { return <p className="muted">{children}</p>; }
