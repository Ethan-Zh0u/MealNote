import React, { useEffect, useRef, useState } from 'react';
import { Check, Clock3, Plus, ScanText, Sparkles, X } from 'lucide-react';
import { api } from './api.js';
import { Capture } from './Capture.jsx';
import { catalogName, nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { drinkPreset, estimatedItem, mealName } from '../shared/journal-context.js';
import { drinkNutrition } from '../shared/drink.js';
import { drinks, foods } from '../shared/catalog.js';
import { amount, amountUnit, fields, readLabel, recordItems, summarize, validAmount } from '../shared/nutrition.js';
import { localDay } from './local.js';
import { Amount, AskEntry, Disclosure, ItemEnergy, Meta, number, portionText, Sources, Top } from './ui.jsx';

export const blankItem = kind => ({ id: crypto.randomUUID(), kind, name: '', served: null, consumed: null, nutrition: {}, source: 'manual' });
const ready = item => item.name.trim() && [item.served, item.consumed].every(n => n == null || validAmount(n)) &&
  (item.kind === 'supplement' || item.served == null || item.consumed == null || item.consumed <= item.served);

function usePreset(preset, lang) {
  if (preset.kind === 'drink' && preset.source) return drinkPreset(preset);
  const { id, nameZh, ...data } = preset;
  const served = preset.kind === 'food' && preset.gramsPerPortion ? preset.gramsPerPortion : preset.served;
  return {
    ...blankItem(preset.kind), ...data,
    name: catalogName(preset, lang),
    id: crypto.randomUUID(), served, consumed: served, nutritionBasis: served,
    nutrition: Object.fromEntries(fields.map(([key]) => [key,
      data.nutrition[key] == null ? null : data.nutrition[key] * served / preset.served])),
    source: 'reference', presetId: id, ...(preset.kind === 'drink' ? { recipe: preset } : {}),
  };
}

export function LabelEditor({ initial, unit = 'g', onUse, allowUpload = true, allowAI = false }) {
  const { lang, tr } = useI18n();
  const [photos, setPhotos] = useState([]);
  const [text, setText] = useState(initial?.text ?? '');
  const [basis, setBasis] = useState(initial?.basis ?? unit);
  const [values, setValues] = useState(initial?.values ?? {});
  const [status, setStatus] = useState('');
  const [reading, setReading] = useState(false);
  async function ocr() {
    if (!photos.length) return;
    setReading(true);
    setStatus(tr('Loading on-device OCR…', '正在载入本机识别…'));
    try {
      const { readPackage } = await import('./ocr.js');
      const output = await readPackage(photos[0].data, p => setStatus(tr(`Scanning on device ${p}%`, `正在本机识别 ${p}%`)));
      setText(output);
      const parsed = readLabel(output, basis);
      if (parsed.confirmed) { setBasis(parsed.basis); setValues(parsed.values); }
      setStatus(parsed.confirmed
        ? tr('Check the per 100 g or per 100 mL values before applying.', '核对每 100 g 或每 100 mL 的数值后使用。')
        : tr('Check the text and choose the label basis below.', '请核对原文，并填写标签上的计量口径。'));
    } catch { setStatus(tr('Could not read the label clearly. Retake or enter values below.', '这次没能读清标签。可以重拍，或手填下面的数值。')); }
    finally { setReading(false); }
  }
  async function analyzeLabel() {
    if (!photos[0]) return;
    setReading(true);
    setStatus(tr('Reading package label…', '正在读取包装标签…'));
    try {
      const result = await api('/estimate', { method: 'POST', body: { kind: 'food', source: 'label',
        photos: [photos[0].data], note: 'Extract only the printed nutrition table with known per 100 g or per 100 mL values and basis.' } });
      const picked = result.items[0]?.label;
      if (!picked) throw new Error(tr('Could not detect the reference basis on this label.', '未能读取营养表的参考口径。'));
      setBasis(picked.basis);
      setValues(picked.values);
      setStatus(tr('Verify against the package, then choose Use label.', '请对照包装核对后，选择「使用标签」。'));
    } catch (issue) { setStatus(issue.message); }
    finally { setReading(false); }
  }
  function useLabel() {
    const checked = Object.fromEntries(fields.map(([key]) => [key, amount(values[key])]).filter(([, n]) => validAmount(n)));
    onUse({ basis, values: checked, text: text.slice(0, 1000) });
  }
  return <div className="label-editor">
    {allowUpload && <><Capture mode="label" photos={photos} onChange={setPhotos} more={1} />
      <button type="button" className="secondary" disabled={!photos.length || reading} onClick={ocr}><ScanText size={18} /> {tr('Scan label on device', '本机识别营养表')}</button>
      {allowAI && <button type="button" className="secondary ai-inline-btn" disabled={!photos.length || reading} onClick={analyzeLabel}><Sparkles size={17} aria-hidden="true" />{tr('Send label photo to AI', '发送标签照片给 AI')}</button>}</>}
    {status && <p role="status" className="muted">{status}</p>}
    <label>{tr('Label text', '标签文字')}<textarea value={text} maxLength={1000} onChange={event => setText(event.target.value)} /></label>
    <div className="chips">
      <button type="button" onClick={() => {
        const parsed = readLabel(text, basis);
        if (parsed.confirmed) { setBasis(parsed.basis); setValues(parsed.values); }
        else setStatus(tr('Enter verified per 100 g or per 100 mL values manually.', '请手填已经核对的每 100 g 或每 100 mL 数值。'));
      }}>{tr('Fill values from text', '从文字填入数值')}</button>
    </div>
    <label>{tr('Label basis', '标签口径')}<select value={basis} onChange={event => { setBasis(event.target.value); setValues({}); }}>
      <option value="g">{tr('Per 100 g', '每 100 g')}</option><option value="mL">{tr('Per 100 mL', '每 100 mL')}</option>
    </select></label>
    <div className="columns nutrients">{fields.map(([key]) =>
      <Amount key={key} label={`${nutrientLabel(key, lang)} (${nutrientUnit(key, lang)})`} value={values[key]} onChange={v => setValues({ ...values, [key]: v })} />)}</div>
    <button type="button" className="secondary" onClick={useLabel}>{tr('Use label', '使用标签')}</button>
  </div>;
}

export function ItemInputs({ item, change, showLabel = true, fixedServing = false }) {
  const { lang, tr } = useI18n();
  const unit = amountUnit(item);
  const [readingLabel, setReadingLabel] = useState(false);
  function adjust(next) {
    if (next.recipe && next.served > 0) {
      next.nutrition = drinkNutrition(next.recipe, next.served, next.shots, next.sugarSetting, next.milk);
      next.nutritionBasis = next.served;
    }
    change(next);
  }
  function numeric(field, value) {
    const next = { ...item, [field]: amount(value), servingFraction: null };
    if (field === 'served') {
      if (next.consumed === item.served) next.consumed = next.served;
      adjust(next);
    } else change(next);
  }
  const sugarOptions = [
    ['', tr('Not recorded', '未记录')],
    ['Unsweetened', tr('Unsweetened', '无糖')],
    ['30% sugar', tr('30% sugar', '三分糖')],
    ['Half sugar', tr('Half sugar', '半糖')],
    ['70% sugar', tr('70% sugar', '七分糖')],
    ['Full sugar', tr('Full sugar', '全糖')],
  ];
  const milkOptions = [
    ['', tr('Not recorded', '未记录')],
    ['No milk', tr('No milk', '不加奶')],
    ['Milk', tr('Milk', '牛奶')],
    ['Oat milk', tr('Oat milk', '燕麦奶')],
    ['Skim milk', tr('Skim milk', '脱脂奶')],
    ['Coconut milk', tr('Coconut milk', '椰乳')],
  ];
  return <div className="item-input">
    <label>{item.kind === 'drink' ? tr('Drink name', '饮品名称') : item.kind === 'supplement' ? tr('Product name', '产品名称') : tr('Food name', '食物名称')}<input maxLength={100} value={item.name} onChange={e => {
      change({ ...item, name: e.target.value });
    }} /></label>
    <div className="columns">
      <Amount label={item.kind === 'drink' ? tr('Full cup (mL)', '整杯容量 (mL)') : item.kind === 'supplement' ? tr(`Label serving (${unit})`, `标签份量 (${unit})`) : tr(`Served (${unit})`, `整份 (${unit})`)} value={item.served} disabled={fixedServing} onChange={v => numeric('served', v)} />
      <Amount label={item.kind === 'drink' ? tr('Consumed (mL)', '实际喝了多少 (mL)') : tr(`Consumed (${unit})`, `实际吃了多少 (${unit})`)} value={item.consumed} onChange={v => numeric('consumed', v)} />
    </div>
    {item.kind === 'supplement' && <Amount label={tr(`Weight per ${unit} (g)`, `每${unit}重量 (g)`)} value={item.gramsPerUnit}
      onChange={v => change({ ...item, gramsPerUnit: amount(v) })} />}
    {item.served > 0 && <div className="chips">
      <button type="button" onClick={() => numeric('consumed', item.served / 2)}>{item.kind === 'drink' ? tr('Half cup', '半杯') : tr('Half', '半份')}</button>
      <button type="button" onClick={() => numeric('consumed', item.served)}>{item.kind === 'drink' ? tr('Full cup', '全杯') : tr('All', '整份')}</button>
      {item.kind === 'drink' && [250, 350, 450, 500].map(ml => <button type="button" key={ml} onClick={() => adjust({ ...item, served: ml, consumed: ml })}>{ml} mL</button>)}
    </div>}
    <Disclosure title={<>{tr('Whole-serving nutrition', '整份营养')}{item.source === 'estimate' ? tr(' · AI estimate', ' · AI 估算') : ''}</>}>
      <div className="columns nutrients">{fields.map(([key]) => (
        <Amount key={key} label={`${nutrientLabel(key, lang)} (${nutrientUnit(key, lang)})`} value={item.nutrition?.[key]} onChange={v =>
          change({ ...item, nutrition: { ...item.nutrition, [key]: amount(v) } })} />
      ))}</div>
    </Disclosure>
    {item.kind === 'drink' && <Disclosure title={tr('Recipe & caffeine', '调整配方与咖啡因')}>
      <div className="columns nutrients">
        <label>{tr('Sweetness', '糖度')}<select value={item.sugarSetting ?? ''} onChange={e => adjust({ ...item, sugarSetting: e.target.value, nutrition: {
          ...item.nutrition, ...(e.target.value === item.sugarSetting ? {} : { sugar: null, kcal: null, carbs: null }),
        } })}>{sugarOptions.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
        <label>{tr('Milk', '奶类')}<select value={item.milk ?? ''} onChange={e => adjust({ ...item, milk: e.target.value, nutrition: {
          ...item.nutrition, ...(e.target.value === item.milk ? {} : { sugar: null, kcal: null, carbs: null, protein: null, fat: null }),
        } })}>{milkOptions.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
        {item.caffeinePerShot != null && <Amount label={tr('Espresso shots', '浓缩份数')} value={item.shots} onChange={v => {
          const shots = amount(v);
          adjust({ ...item, shots, fixedCaffeine: shots == null ? null : shots * item.caffeinePerShot });
        }} />}
        <Amount label={tr('Cup caffeine (mg)', '整杯咖啡因 (mg)')} value={item.fixedCaffeine ?? item.nutrition?.caffeine} onChange={v =>
          change({ ...item, fixedCaffeine: amount(v), nutrition: { ...item.nutrition, caffeine: amount(v) } })} />
      </div>
    </Disclosure>}
    {showLabel && <>
      <button type="button" className="text" onClick={() => setReadingLabel(!readingLabel)}>{item.label?.text || Object.keys(item.label?.values ?? {}).length ? tr('View nutrition label', '查看包装标签') : tr('Add nutrition label', '添加包装标签')}</button>
      {readingLabel && <LabelEditor unit={unit === 'mL' ? unit : 'g'} initial={item.label} onUse={label => { change({ ...item, label }); setReadingLabel(false); }} />}
    </>}
  </div>;
}

export function RecordEditor({ entry, day, config, tags, onSave, onSavePreset, onClose, onDraft, onAsk }) {
  const { lang, tr } = useI18n();
  const previous = entry.record;
  const scan = ['capture', 'label'].includes(entry.path);
  const firstMode = scan ? 'capture' : entry.path === 'evidence' ? 'evidence' : 'manual';
  const [stage, setStage] = useState(entry.draft?.stage ?? firstMode);
  const [format, setFormat] = useState(entry.draft?.format ?? (entry.path === 'label' ? 'label' : 'single'));
  const [source, setSource] = useState(entry.draft?.source ?? previous?.source ?? (entry.path === 'evidence' ? 'receipt' : 'camera'));
  const [photos, setPhotos] = useState(() => (entry.draft?.photos ?? previous?.photos ?? (previous?.photo ? [{ data: previous.photo }] : [])).filter(photo => photo.include !== false));
  const [title, setTitle] = useState(entry.draft?.title ?? previous?.name ?? '');
  const [note, setNote] = useState(entry.draft?.note ?? previous?.note ?? '');
  const [items, setItems] = useState(entry.draft?.items ?? (previous ? recordItems(previous) : []));
  const [excluded, setExcluded] = useState(entry.draft?.excluded ?? []);
  const [uncertainties, setUncertainties] = useState(entry.draft?.uncertainties ?? []);
  const [selection, setSelection] = useState(
    entry.asPreset && firstMode === 'manual' && !entry.draft?.items?.length && !previous
      ? { ...blankItem('drink'), name: entry.draft?.title ?? '' }
      : null,
  );
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [labelEdit, setLabelEdit] = useState(false);
  const [label, setLabel] = useState(entry.draft?.label ?? null);
  const [conversation, setConversation] = useState(entry.draft?.conversation ?? previous?.conversation ?? []);
  const [history, setHistory] = useState(entry.draft?.portionHistory ?? previous?.portionHistory ?? []);
  const [revision, setRevision] = useState(entry.draft?.revision ?? previous?.revision);
  const [at, setAt] = useState(entry.draft?.at ?? new Date(previous?.created ?? Date.now()).toTimeString().slice(0, 5));
  const request = useRef(null);
  const isDrink = entry.kind === 'drink';
  const cameraMode = format === 'double' ? 'overhead' : format === 'label' ? 'label' : isDrink ? 'drink' : 'single';
  const visible = items.filter(item => !excluded.includes(item.id));
  const labels = [...tags, ...drinks];
  const estimatedBefore = previous && recordItems(previous).some(item => item.original || item.source === 'estimate');

  useEffect(() => () => request.current?.abort(), []);
  function saveDraft() {
    onDraft({ stage, format, source, photos, title, note, items, excluded, label, uncertainties,
      conversation, portionHistory: history, revision, at });
  }
  const back = () => {
    request.current?.abort();
    setBusy(false);
    if (stage === 'result' && previous) { setStage('manual'); return; }
    if (stage === 'result' && scan && photos.length) { setStage('review'); return; }
    if (!previous && (photos.length || items.length || note.trim())) saveDraft();
    onClose();
  };
  function pageTitle() {
    if (stage === 'capture') return entry.kind === 'drink' ? tr('Snap drink', '拍饮品') : tr('Snap food', '拍食物');
    if (stage === 'review') return format === 'label' ? tr('Check label', '核对营养表') : tr('Review photos', '确认照片');
    if (stage === 'result') return visible.length === 1 && visible[0].kind === 'drink' ? tr('Confirm drink', '确认饮品') : tr('Estimate', '估算结果');
    if (stage === 'evidence') return tr('Library, order, or text', '相册、订单或文字');
    return previous ? tr('Edit entry', '修改记录') : entry.kind === 'drink' ? tr('Log drink', '记饮品') : tr('Log food', '记食物');
  }
  function setItem(item) {
    setItems(current => current.some(value => value.id === item.id) ? current.map(value => value.id === item.id ? item : value) : [...current, item]);
  }
  function ask() {
    const preview = renderRecord();
    onAsk(preview, next => {
      // Support editing existing items, appending new items, and removing items inside the draft.
      const removed = new Set(next.removedItemIds ?? []);
      const nextById = new Map((next.items ?? []).map(value => [value.id, value]));
      setItems(all => {
        const updated = all
          .filter(item => !removed.has(item.id))
          .map(item => nextById.get(item.id) ?? item);
        const existingIds = new Set(updated.map(item => item.id));
        const added = (next.items ?? []).filter(item => !existingIds.has(item.id) && !removed.has(item.id));
        return [...updated, ...added];
      });
      if (removed.size) setExcluded(list => list.filter(id => !removed.has(id)));
      setConversation(next.conversation ?? []);
      setHistory(next.portionHistory ?? []);
      setRevision(next.revision);
      if (title.trim() && next.name !== preview.name) setTitle(next.name);
    });
  }
  function renderRecord(pending = false) {
    const recorded = visible.map(item => pending ? { ...item, consumed: null, servingFraction: null } : item);
    const factChanged = previous && (previous.note !== note || JSON.stringify(recordItems(previous)) !== JSON.stringify(recorded));
    return {
      ...previous,
      revision: factChanged && revision === previous.revision ? crypto.randomUUID() : revision, portionHistory: history,
      id: previous?.id ?? entry.id, day, kind: recorded.length === 1 ? recorded[0].kind : recorded.length ? 'both' : entry.kind,
      name: mealName(recorded, { lang, previous, title: title.trim() }),
      created: new Date(day + 'T' + at).getTime(),
      items: recorded, conversation,
      photos: source === 'receipt' ? [] : photos.map(({ data }) => ({ data })),
      note, pending, source, uncertainties,
    };
  }
  async function commitPreset() {
    const candidate = selection ?? visible[0];
    if (!candidate || !ready(candidate) || !onSavePreset) {
      setFeedback(tr('Check the drink name and serving size.', '请核对饮品名称和容量。'));
      return;
    }
    setBusy(true);
    setFeedback('');
    try {
      await onSavePreset(drinkPreset({ ...candidate, name: candidate.name.trim() || title.trim() }));
    } catch (issue) {
      setFeedback(issue.message || tr('Could not save shortcut. Try again.', '常用饮品未能保存，请重试。'));
    } finally {
      setBusy(false);
    }
  }
  async function commit(pending = false) {
    if (selection || (!visible.length && !title.trim()) || !visible.every(ready) || !at || new Date(day + 'T' + at).getTime() > Date.now()) {
      setFeedback(tr('Check the item name, served amount, and consumed amount.', '请核对名称、整份和实际份量。'));
      return;
    }
    setBusy(true);
    setFeedback('');
    try { await onSave(renderRecord(pending)); }
    catch (issue) { setFeedback(issue.message || tr('Could not save. Your previous entry is unchanged.', '保存失败，原记录已保留。')); }
    finally { setBusy(false); }
  }
  async function estimate(revise = false) {
    const picked = revise ? [] : photos.map(photo => photo.data);
    const previousFacts = revise ? recordItems(previous).map(item => ({ name: item.name, kind: item.kind, served: item.served, consumed: item.consumed, nutrition: item.nutrition })).slice(0, 7) : null;
    if (!picked.length && !note.trim() && !label?.text) return;
    setBusy(true);
    setFeedback('');
    const control = new AbortController();
    request.current = control;
    try {
      const reply = await api('/estimate', { method: 'POST', signal: control.signal, body: {
        kind: isDrink ? 'drink' : format === 'label' ? 'food' : 'both',
        source: revise ? 'text' : format === 'label' ? 'label' : source,
        note: [note, label?.text && `User-verified nutrition label: ${label.text}`, previousFacts && `Previous estimate and confirmed portions: ${JSON.stringify(previousFacts).slice(0, 1600)}`].filter(Boolean).join('\n').slice(0, 2400),
        photos: picked,
      } });
      if (control.signal.aborted) return;
      if (!reply.items.length) {
        setFeedback(tr('No food detected. Retake, add a note, or scan the nutrition label.', '未识别到食物。可以重拍、补充说明，或拍清楚包装标签后重试。'));
        return;
      }
      setItems(reply.items.map(item => {
        const next = estimatedItem(item, item.sources ?? reply.sources);
        if (reply.items.length === 1 && label) next.label = label;
        if (revise) {
          const old = recordItems(previous).find(old => old.kind === item.kind && old.name === item.name);
          next.consumed = old?.consumed != null && old.consumed <= (item.served ?? Infinity) ? old.consumed : null;
          next.servingFraction = old?.servingFraction ?? null;
          next.original = old?.original ?? next.original;
        }
        return next;
      }));
      setConversation([]); setRevision(crypto.randomUUID());
      setUncertainties(reply.uncertainties ?? []);
      setExcluded([]);
      setStage('result');
    } catch (issue) {
      if (!control.signal.aborted) setFeedback(issue.message);
    } finally {
      if (request.current === control) setBusy(false);
    }
  }
  function useLocalLabel() {
    const kind = isDrink || label.basis === 'mL' ? 'drink' : 'food';
    const name = title.trim() || note.trim().slice(0, 100) ||
      (kind === 'drink' ? tr('Packaged drink', '包装饮品') : tr('Packaged food', '包装食品'));
    setItems([{ ...blankItem(kind), name, label, source: 'label' }]);
    setExcluded([]);
    setUncertainties([]);
    setStage('result');
  }
  const summary = summarize(visible.map(item => ({ items: [item] })));
  const query = filter.trim().toLowerCase();
  const matchesPreset = preset => !query || preset.name.toLowerCase().includes(query) || (preset.nameZh && preset.nameZh.includes(filter.trim()));

  return <section className="screen" aria-label={pageTitle()}>
    <Top title={pageTitle()} back={back} action={stage === 'review' ? <button className="text" disabled={busy}
      onClick={() => { saveDraft(); onClose(); }}>{tr('Save draft', '存草稿')}</button> : null} />
    {stage === 'capture' && <>
      <Capture autoOpen={!photos.length} photos={photos} mode={cameraMode} onCancel={back}
        onMode={!isDrink && format !== 'label' ? setFormat : undefined} onUseFirst={() => setStage('review')}
        more={format === 'double' ? 2 : 1}
        onChange={next => { setPhotos(next); if (next.length && (format !== 'double' || next.length === 2)) setStage('review'); }} />
      {photos.length > 0 && <button className="secondary" onClick={() => setStage('review')}>{tr('Use first photo only', '只用第一张')}</button>}
    </>}
    {stage === 'review' && <div className="stack">
      <Capture review photos={photos} mode={cameraMode} more={photos.length} disabled={busy} onChange={next => {
        setPhotos(next); setLabel(null); setFeedback(''); setLabelEdit(false);
        if (!next.length) setStage('capture');
      }} />
      <div className="row">
        <button className="text" disabled={busy} onClick={() => { setPhotos([]); setLabel(null); setLabelEdit(false); setFeedback(''); setStage('capture'); }}>{tr('Retake', '重拍')}</button>
        <button className="text" disabled={busy} onClick={() => {
          if (entry.draft) { if (!window.confirm(tr('Delete this draft?', '删除这份草稿？'))) return; onDraft(null); }
          onClose();
        }}>{tr('Discard photos', '放弃照片')}</button>
      </div>
      <label>{isDrink ? tr('Brand or size (optional)', '品牌或杯型（选填）') : tr('Note (optional)', '补充说明（选填）')}
        <input maxLength={600} value={note} disabled={busy} onChange={e => setNote(e.target.value)} placeholder={isDrink ? tr('Large Americano', '例如，瑞幸大杯美式') : ''} /></label>
      {format === 'label' && <>
        <button className="text" disabled={busy} onClick={async () => {
          const controller = new AbortController();
          request.current = controller;
          setBusy(true);
          try {
            const { readPackage } = await import('./ocr.js');
            const text = await readPackage(photos[0].data, progress => {
              if (!controller.signal.aborted) setFeedback(tr(`Reading label ${progress}%`, `本机识别 ${progress}%`));
            });
            if (controller.signal.aborted) return;
            const parsed = readLabel(text, isDrink ? 'mL' : 'g');
            if (!parsed.confirmed || !Object.keys(parsed.values).length) {
              setFeedback(tr('Could not read a per-100 label. Try a clearer photo or use Ask AI.', '没读清每 100 克或毫升的数值，请重拍或用 AI 识别。'));
              return;
            }
            setLabel({ basis: parsed.basis, values: parsed.values, text });
            setFeedback('');
          } catch { if (!controller.signal.aborted) setFeedback(tr('Could not read this label.', '没能读清标签，请重拍。')); }
          finally { if (!controller.signal.aborted) setBusy(false); }
        }}>{tr('Read nutrition table on device', '在本机识别营养表')}</button>
        {label && <div className="sheet stack">
          <h3>{tr(`Per 100 ${label.basis}`, `每 100 ${label.basis}`)}</h3>
          <p>{Object.entries(label.values).map(([key, value]) => `${nutrientLabel(key, lang)} ${number(value)} ${nutrientUnit(key, lang)}`).join(' · ')}</p>
          <button className="secondary" disabled={busy} onClick={useLocalLabel}>{tr('Use these values', '确认标签数值')}</button>
        </div>}
      </>}
      <div className="screen-actions">
        {busy ? <><Meta>{tr('Reading photo…', '正在识别…')}</Meta><button className="text" onClick={() => {
          request.current?.abort(); setBusy(false); setFeedback('');
        }}>{tr('Cancel', '取消')}</button></> :
          <>{config.ai && <Meta>{tr('This sends the photo and note to DeepSeek.', '确认后将照片和说明发送给 DeepSeek。')}</Meta>}
          <button className="primary ai-primary-btn" disabled={!config.ai || !photos.length} onClick={() => estimate()}>
            <Sparkles size={18} aria-hidden="true" />
            {format === 'label' ? tr('Identify label', '识别标签') : isDrink ? tr('Identify drink', '识别饮品') : tr('Identify food', '识别食物')}
          </button></>}
      </div>
    </div>}
    {stage === 'evidence' && <>
      <div className="segments" aria-label={tr('Input source', '资料来源')}>
        {[['receipt', tr('Order / receipt', '订单截图')], ['photo', tr('Meal photo', '餐食照片')], ['text', tr('Text note', '文字描述')]].map(([value, text]) =>
          <button key={value} disabled={busy} aria-pressed={source === value} onClick={() => { setSource(value); setPhotos([]); }}>{text}</button>)}
      </div>
      {source !== 'text' && <Capture photos={photos} onChange={setPhotos} disabled={busy}
        mode={source === 'receipt' ? 'receipt' : 'single'} more={source === 'receipt' ? 1 : 4} />}
      <label>{source === 'receipt' ? tr('Which items from this order did you have?', '你吃了订单上的哪些？') : tr('Meal note', '餐食备注')}<textarea disabled={busy} maxLength={600} value={note} onChange={e => setNote(e.target.value)} /></label>
      <button className="text" disabled={busy} onClick={() => setLabelEdit(!labelEdit)}>{tr('Add nutrition label', '添加包装标签')}</button>
      {labelEdit && <LabelEditor initial={label} onUse={next => { setLabel(next); setLabelEdit(false); }} />}
      <div className="screen-actions">
        <button className="primary ai-primary-btn" disabled={busy || !config.ai || (!note.trim() && !photos.length && !label?.text)} onClick={() => estimate()}><Sparkles size={18} aria-hidden="true" />{tr('Estimate meal', '开始估算餐食')}</button>
        {busy && <button onClick={() => { request.current?.abort(); setBusy(false); }}>{tr('Cancel request', '取消请求')}</button>}
      </div>
    </>}
    {stage === 'manual' && <>
      <div className="row"><h3>{entry.kind === 'drink' ? tr('What did you drink?', '喝了什么？') : tr('What did you eat?', '吃了什么？')}</h3></div>
      {items.map(item => <div className="record-edit-row row" key={item.id}><button onClick={() => setSelection(item)}>{item.name || tr('Untitled', '未命名')} · {number(item.consumed)} {amountUnit(item)}</button>
        <button className="icon" aria-label={tr(`Remove ${item.name}`, `移除 ${item.name}`)} onClick={() => setItems(current => current.filter(value => value.id !== item.id))}><X size={16} /></button></div>)}
      {selection ? <>
        <ItemInputs item={selection} change={setSelection} />
        <div className="chips"><button onClick={() => setSelection(null)}>{tr('Cancel', '取消')}</button><button className="primary" disabled={!ready(selection)} onClick={() => { setItem(selection); setSelection(null); setAdding(false); }}>{tr('Done', '完成')}</button></div>
      </> : <>
        <button className="secondary" onClick={() => setAdding(!adding)}><Plus size={18} /> {entry.kind === 'drink' ? tr('Choose drink & portion', '选择饮品与份量') : items.length ? tr('Add another food', '再添加一种食物') : tr('Choose food & portion', '选择食物与份量')}</button>
        {adding && <>
          <input aria-label={tr('Search food or drinks', '搜索食物或饮品')} placeholder={entry.kind === 'drink' ? tr('Search drinks', '搜索饮品标签') : tr('Search foods', '搜索食物')} value={filter} onChange={e => setFilter(e.target.value)} />
          <div className="chips">{(entry.kind === 'drink' ? labels : foods).filter(matchesPreset).map(preset =>
            <button key={preset.id} onClick={() => setSelection(usePreset(preset, lang))}>{catalogName(preset, lang)}</button>)}</div>
          <button className="text" onClick={() => setSelection({ ...blankItem(entry.kind), name: filter.trim() })}>{tr('Enter custom name & portion', '手填名称与份量')}</button>
        </>}
      </>}
      <div className="columns"><label>{tr('Meal title (optional)', '餐食名称（选填）')}<input maxLength={100} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label>{tr('Time', '用餐时间')}<input type="time" value={at} onChange={e => setAt(e.target.value)} required /></label></div>
      <label>{tr('Meal note', '餐食备注')}<textarea maxLength={600} value={note} onChange={e => setNote(e.target.value)} /></label>
      {estimatedBefore && <button className="secondary ai-inline-btn" disabled={busy || !config.ai || !note.trim()} onClick={() => estimate(true)}><Sparkles size={17} aria-hidden="true" />{tr('Re-estimate from note', '按备注重新估算')}</button>}
      <Disclosure title={tr('Add meal photo', '添加餐食照片')}><Capture mode="label" more={1} photos={photos} onChange={setPhotos} /></Disclosure>
      {items.length > 0 && <p>{tr(`Total ${number(summarize([{ items }]).kcal.value)} kcal`, `本份热量 ${number(summarize([{ items }]).kcal.value)} 千卡`)}</p>}
      <div className="screen-actions">
        {entry.asPreset && onSavePreset ? (
          <button className="primary" disabled={busy || (!selection && !visible.length) || (selection ? !ready(selection) : !visible.every(ready))} onClick={commitPreset}>
            <Check size={18} />{tr('Save shortcut', '存为常用饮品')}</button>
        ) : <>
          {entry.kind === 'drink' && !previous && visible.length === 1 && day === localDay() &&
            <button className="secondary" disabled={busy || selection !== null || !visible.every(ready)} onClick={() => commit(true)}>
              {config.pushKey ? tr('Remind me in 20 min', '20 分钟后提醒我') : tr('Confirm amount later', '稍后确认饮用量')}</button>}
          <button className="primary" disabled={busy || selection !== null} onClick={() => commit()}>{tr('Save', '保存')}</button>
        </>}
      </div>
    </>}
    {stage === 'result' && <>
      {photos[0] && source !== 'receipt' && <img className="meal-preview" src={photos[0].data} alt={items.map(item => item.name).join(', ')} />}
      {items.length > 1 && <h3>{tr('Which items did you have?', '勾选你吃喝的项目')}</h3>}
      <section className="result-list">
        {items.map(item => {
          const selected = !excluded.includes(item.id);
          return <div className="result-item" key={item.id}>
            <label className="check">
              {items.length > 1 && <input type="checkbox" checked={selected} onChange={e => {
                setExcluded(e.target.checked ? excluded.filter(id => id !== item.id) : [...excluded, item.id]);
                setRevision(crypto.randomUUID());
              }} />}
              <span>{item.name}</span>
            </label>
            {selected && <small>{portionText(item)}{item.kind === 'drink' && item.consumed == null &&
              item.servingFraction != null && tr(' · volume unknown', ' · 容量未知')}</small>}
            {selected && (items.length > 1 || item.fallbackLabel) && <ItemEnergy item={item} />}
            {selected && item.label && <Meta>{tr(`Label per 100 ${item.label.basis}`, `标签每 100 ${item.label.basis}`)}</Meta>}
          </div>;
        })}
        {visible.length > 0 && <div className="row result-energy">
          <span>{tr('Estimated energy', '估算热量')}</span>
          <strong>{number(summary.kcal.known ? summary.kcal.value : null)} {nutrientUnit('kcal', lang)}</strong>
        </div>}
        {visible.length === 1 && <Sources links={visible[0].sources} />}
      </section>
      {visible.some(item => item.consumed == null && item.servingFraction == null) &&
        <Meta>{tr('Tell Ask AI how much you had so it can use the label values.', '告诉 Ask AI 吃了多少克或喝了多少毫升，方便按标签换算。')}</Meta>}
      {uncertainties[0] && <Meta>{uncertainties[0]}</Meta>}
      <AskEntry onClick={ask} disabled={busy || !visible.length || !visible.every(ready)} capabilities={visible.length === 1 && visible[0].kind === 'drink'
        ? [tr('Edit portion', '改喝了多少'), tr('Save shortcut', '存为常用'), tr('Daily impact', '问对今天影响')]
        : [tr('Edit portion', '改实际份量'), tr('Fix item', '更正食物'), tr('Daily impact', '问对今天影响')]}>
        {visible.length === 1 && visible[0].kind === 'drink'
          ? tr('Say “I drank half”, save this drink as a shortcut or ask about your day.', '说「我只喝了半杯」改份量，也可以存为常用，或问对今天的影响。')
          : tr('Say “I ate half” or name an item to change its portion.', '说「我只吃了一半」改份量。有多样时，说出食物名。')}
      </AskEntry>
      {!previous && day === localDay() && visible.length === 1 && visible[0].kind === 'drink' &&
        <button className="text" disabled={busy} onClick={() => commit(true)}><Clock3 size={16} />{config.pushKey ?
          tr('Remind me in 20 min', '20 分钟后提醒我') : tr('Confirm how much later', '稍后确认饮用量')}</button>}
      <div className="screen-actions">
        {entry.asPreset && onSavePreset && visible.length === 1 && visible[0].kind === 'drink' ? (
          <button className="primary" disabled={busy || !visible.every(ready)} onClick={commitPreset}>
            <Check size={18} />{tr('Save shortcut', '存为常用饮品')}</button>
        ) : (
          <button className="primary" disabled={busy || !visible.length || !visible.every(ready)} onClick={() => commit()}>
            <Check size={18} />{previous ? tr('Save changes', '保存修改') : tr('Save to journal', '保存到日志')}</button>
        )}
      </div>
    </>}
    {!config.ai && ['review', 'evidence'].includes(stage) && <Meta>{tr('DeepSeek is not configured. You can still log manually or scan nutrition labels on device.', 'DeepSeek 连接未开启。你仍可以手记或使用本机营养表识别。')}</Meta>}
    {feedback && <p role="status" className="feedback sticky-feedback">{feedback}</p>}
  </section>;
}
