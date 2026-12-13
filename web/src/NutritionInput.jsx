import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ScanText, Sparkles } from 'lucide-react';
import { amountUnit, fields, readLabel } from '../shared/nutrition.js';
import { labelFromInput, primaryFields, valuesForServing } from '../shared/label-input.js';
import { Capture } from './Capture.jsx';
import { api } from './api.js';
import { nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { Amount, Meta, number, ReviewSheet } from './ui.jsx';

export function NutrientFields({ values, kind, onChange, disabled, main }) {
  const { lang, tr } = useI18n();
  const [open, setOpen] = useState(false);
  const primary = main ?? primaryFields(kind);
  const secondary = fields.map(([key]) => key).filter(key => !primary.includes(key));
  const field = key => <Amount key={key} disabled={disabled}
    label={nutrientLabel(key, lang) + ' (' + nutrientUnit(key, lang) + ')'}
    value={values?.[key]} placeholder="—" onChange={value => onChange(key, value)} />;
  return <div className="nutrient-input">
    <div className="columns nutrients">{primary.map(field)}</div>
    {!!secondary.length && <button type="button" className="text more-nutrients" aria-expanded={open} onClick={() => setOpen(!open)}>
      {tr('More nutrients', '更多营养项')}<ChevronDown size={17} />
    </button>}
    {open && <div className="columns nutrients">{secondary.map(field)}</div>}
  </div>;
}

export function LabelSummary({ label }) {
  const { tr, lang } = useI18n();
  const values = fields.filter(([key]) => label.values[key] != null)
    .map(([key]) => <span key={key}>{nutrientLabel(key, lang)} {number(label.values[key])} {nutrientUnit(key, lang)}</span>);
  return <div className="label-summary muted"><span>{tr('Per 100 ', '每 100 ') + label.basis}</span>{values}</div>;
}

export function LabelMatch({ label, items, choose }) {
  const { tr } = useI18n();
  const matches = items.filter(item => amountUnit(item) === label.basis);
  return <div className="label-match stack">
    <LabelSummary label={label} />
    {matches.length === 0 ? <Meta>{tr(`No item uses ${label.basis}. Go back to check the label unit.`,
      `没有按 ${label.basis} 计量的项目，可以返回核对标签单位。`)}</Meta>
      : matches.length === 1 ? <button type="button" className="secondary" onClick={() => choose(matches[0])}>
        {tr(`Use for ${matches[0].name}`, `用于「${matches[0].name}」`)}
      </button> : <label>{tr('Which item is this label for?', '这张营养表属于哪一项？')}
        <select value="" onChange={e => choose(matches.find(item => item.id === e.target.value))}>
          <option value="" disabled>{tr('Choose an item', '选择一项')}</option>
          {matches.map((item, i) => <option value={item.id} key={item.id}>
            {matches.some(other => other !== item && other.name === item.name) ? `${i + 1}. ${item.name}` : item.name}
          </option>)}
        </select>
      </label>}
    <button className="text" type="button" onClick={() => choose(null)}>{tr('Skip this label', '不使用这张营养表')}</button>
  </div>;
}

// The parent save button is inactive while reviewing a label. Closing the
// dialog leaves the original values in place, even during a slow scan.
export function LabelSheet({ onDismiss, onRemove, previewPhoto, ...props }) {
  const { tr } = useI18n();
  return <ReviewSheet className="label-sheet" title={tr('Nutrition label', '包装营养表')}
    dismiss={tr('Cancel', '取消')} onDismiss={onDismiss}>
    {previewPhoto && <img className="label-photo" src={previewPhoto} alt={tr('Original label', '原始营养表')} />}
    <LabelEditor {...props} />
    {onRemove && <button type="button" className="text" onClick={onRemove}>
      {tr('Remove nutrition label', '移除包装标签')}</button>}
  </ReviewSheet>;
}

const empty = basis => ({ basis, values: {}, servingSize: null, text:'' });

export function LabelEditor({ initial, unit = 'g', kind, onUse, allowUpload = true, allowAI = false, fixedBasis = false, message = '' }) {
  const { tr } = useI18n();
  const [mode, setMode] = useState(initial?.values || !allowUpload ? 'manual' : 'photo');
  const [photos, setPhotos] = useState([]);
  const [drafts, setDrafts] = useState(() => ({
    photo: empty(unit), text: empty(unit),
    manual: initial ? { ...initial, values: valuesForServing(initial), detected:initial.values, servingSize: initial.servingSize ?? null } : empty(unit),
  }));
  const form = drafts[mode];
  const setForm = next => setDrafts(current => ({ ...current, [mode]:next }));
  const [status, setStatus] = useState(message);
  const [reading, setReading] = useState(false);
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  const { basis, values, servingSize, text = '' } = form;
  const byServing = servingSize != null;
  const modes = [
    ...(allowUpload ? [['photo', tr('Photo', '拍标签')]] : []),
    ['text', tr('Paste', '粘贴文字')], ['manual', tr('Enter values', '手填')],
  ];
  const checked = labelFromInput({ basis, values, servingSize, text });
  const hasData = Object.keys(values).length > 0;
  const group = kind ?? (basis === 'g' ? 'food' : 'drink');
  const shown = [...new Set([...primaryFields(group), ...fields.map(([key]) => key).filter(key => form.detected?.[key] != null)])];
  function load(parsed, text = '') {
    if (!parsed || !parsed.confirmed || (fixedBasis && parsed.basis !== unit)) {
      setForm({ ...empty(unit), text });
      setStatus(parsed?.confirmed
        ? tr('This label needs values in ' + unit + '.', '请使用按 ' + unit + ' 标注的营养表。')
        : tr('Check the serving size and units, or enter the numbers below.', '请检查计量单位和每份大小，或切换到手填。'));
      return;
    }
    setForm({ basis: parsed.basis, servingSize: parsed.servingSize ?? null, values: valuesForServing(parsed), detected:parsed.values, text });
    setStatus(tr('Check these values against your package.', '请对照包装核对数值。'));
  }
  function parse(input) {
    if (input.trim()) load(readLabel(input, unit), input);
    else { setForm(empty(unit)); setStatus(''); }
  }
  async function scan(useAI) {
    if (!photos[0] || reading) return;
    const controller = new AbortController();
    request.current = controller;
    setReading(true);
    setStatus(useAI ? tr('Reading label…', '正在读取包装…') : tr('Loading scanner…', '正在准备本机识别…'));
    try {
      if (useAI) {
        const result = await api('/estimate', { method: 'POST', signal: controller.signal, body: {
          kind: unit === 'mL' ? 'drink' : 'food', source: 'label', photos: [photos[0].data],
          note: 'Extract only the printed nutrition table with known per 100 g or per 100 mL values and basis.',
        } });
        const label = result.items?.[0]?.label;
        if (!controller.signal.aborted) {
          load(label && { ...label, confirmed: true });
        }
      } else {
        const { readPackage } = await import('./ocr.js');
        const output = await readPackage(photos[0].data, p => {
          if (!controller.signal.aborted) setStatus(tr('On-device scan ' + p + '%', '正在本机识别 ' + p + '%'));
        });
        if (!controller.signal.aborted) parse(output);
      }
    } catch (issue) {
      if (!controller.signal.aborted) setStatus(useAI ? issue.message :
        tr('Try a closer photo or enter the numbers.', '可以靠近一点重拍，或直接手填。'));
    } finally {
      if (!controller.signal.aborted) setReading(false);
    }
  }
  return <div className="label-editor">
    <div className="segments" role="group" aria-label={tr('Label input', '填写方式')}>
      {modes.map(([id, label]) => <button key={id} type="button" aria-pressed={mode === id} disabled={reading}
        onClick={() => { setMode(id); setStatus(''); }}>{label}</button>)}
    </div>
    {mode === 'photo' && <>
      <Capture mode="label" photos={photos} disabled={reading} more={1} onChange={next => {
        setPhotos(next); setStatus(''); setForm(empty(unit));
      }} />
      {photos.length > 0 && <button type="button" className="secondary" disabled={reading} onClick={() => scan(false)}>
        <ScanText size={18} />{tr('Scan on device', '本机识别营养表')}
      </button>}
      {allowAI && photos.length > 0 && <button type="button" className="secondary ai-inline-btn"
        disabled={reading} onClick={() => scan(true)}><Sparkles size={17} />{tr('Send photo to AI', '发送标签照片给 AI')}</button>}
    </>}
    {mode === 'text' && <label>{tr('Label text', '标签文字')}
      <textarea rows={3} maxLength={1000} value={text} placeholder={tr('Per 100 g, 380 kcal, protein 24 g', '每100克，热量380千卡，蛋白质24克')}
        onChange={e => parse(e.target.value)} />
    </label>}
    {status && <p role="status" className="muted">{status}</p>}
    {(mode === 'manual' || hasData) && <>
      {!fixedBasis && <div className="segments" role="group" aria-label={tr('Label unit', '标签单位')}>
        {['g', 'mL'].map(u => <button type="button" key={u} aria-pressed={basis === u} disabled={reading}
          onClick={() => setForm({ ...form, basis: u })}>{u}</button>)}
      </div>}
      <div className="segments" role="group" aria-label={tr('Label basis', '标签口径')}>
        <button type="button" disabled={reading} aria-pressed={!byServing}
          onClick={() => setForm({ ...form, servingSize:null })}>{tr('Per 100 ', '每 100 ') + basis}</button>
        <button type="button" disabled={reading} aria-pressed={byServing}
          onClick={() => setForm({ ...form, servingSize: servingSize ?? '' })}>{tr('Per serving', '每份')}</button>
      </div>
      {byServing && <Amount disabled={reading} max={5000} label={tr('Serving size', '每份大小') + ' (' + basis + ')'}
        value={servingSize} onChange={v => setForm({ ...form, servingSize:v })} />}
      <NutrientFields kind={group} main={shown} values={values} disabled={reading}
        onChange={(key, value) => setForm({ ...form, values:{ ...values, [key]: value } })} />
      {!checked && hasData && <Meta>{tr('Check the serving size and numbers.', '请核对每份大小和已填数值。')}</Meta>}
      <div className="label-confirm">
        <button type="button" className="primary" disabled={reading || !checked}
          onClick={() => onUse(checked, mode === 'manual' && !!initial)}>{tr('Use label', '使用标签')}</button>
      </div>
    </>}
  </div>;
}
