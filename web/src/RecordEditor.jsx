import React, { useEffect, useRef, useState } from 'react';
import { Check, Clock3, Plus, ScanText, X } from 'lucide-react';
import { api } from './api.js';
import { Capture } from './Capture.jsx';
import { catalogName, nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { drinkNutrition } from '../shared/drink.js';
import { drinks, foods } from '../shared/catalog.js';
import { amount, amountUnit, fields, readLabel, recordItems, summarize, validAmount } from '../shared/nutrition.js';
import { localDay } from './local.js';
import { Amount, Meta, number, Top } from './ui.jsx';

export const blankItem = kind => ({ id: crypto.randomUUID(), kind, name: '', served: null, consumed: null, nutrition: {}, source: 'manual' });
const ready = item => item.name.trim() && [item.served, item.consumed].every(n => n == null || validAmount(n)) &&
  (item.kind === 'supplement' || item.served == null || item.consumed == null || item.consumed <= item.served);

function usePreset(preset, lang) {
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
      {allowAI && <button type="button" className="secondary" disabled={!photos.length || reading} onClick={analyzeLabel}>{tr('Send label photo to AI', '发送标签照片给 AI')}</button>}</>}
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

export function ItemInputs({ item, change, showLabel = true }) {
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
    const next = { ...item, [field]: amount(value) };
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
  ];
  return <div className="item-input">
    <label>{item.kind === 'drink' ? tr('Drink name', '饮品名称') : tr('Food name', '食物名称')}<input maxLength={100} value={item.name} onChange={e => {
      change({ ...item, name: e.target.value });
    }} /></label>
    <div className="columns">
      <Amount label={item.kind === 'drink' ? tr('Full cup (mL)', '整杯容量 (mL)') : item.kind === 'supplement' ? tr(`Label serving (${unit})`, `标签份量 (${unit})`) : tr(`Served (${unit})`, `整份 (${unit})`)} value={item.served} onChange={v => numeric('served', v)} />
      <Amount label={item.kind === 'drink' ? tr('Consumed (mL)', '实际喝了多少 (mL)') : tr(`Consumed (${unit})`, `实际吃了多少 (${unit})`)} value={item.consumed} onChange={v => numeric('consumed', v)} />
    </div>
    {item.served > 0 && <div className="chips">
      <button type="button" onClick={() => numeric('consumed', item.served / 2)}>{item.kind === 'drink' ? tr('Half cup', '半杯') : tr('Half', '半份')}</button>
      <button type="button" onClick={() => numeric('consumed', item.served)}>{item.kind === 'drink' ? tr('Full cup', '全杯') : tr('All', '整份')}</button>
      {item.kind === 'drink' && [250, 350, 500].map(ml => <button type="button" key={ml} onClick={() => adjust({ ...item, served: ml, consumed: ml })}>{ml} mL</button>)}
    </div>}
    <details>
      <summary>{tr('Whole-serving nutrition', '整份营养')}{item.source === 'estimate' ? tr(' · AI estimate', ' · AI 估算') : ''}</summary>
      <div className="columns nutrients">{fields.map(([key]) => (
        <Amount key={key} label={`${nutrientLabel(key, lang)} (${nutrientUnit(key, lang)})`} value={item.nutrition?.[key]} onChange={v =>
          change({ ...item, nutrition: { ...item.nutrition, [key]: amount(v) } })} />
      ))}</div>
    </details>
    {item.kind === 'drink' && <details>
      <summary>{tr('Recipe & caffeine', '调整配方与咖啡因')}</summary>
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
    </details>}
    {showLabel && <>
      <button type="button" className="text" onClick={() => setReadingLabel(!readingLabel)}>{item.label?.text || Object.keys(item.label?.values ?? {}).length ? tr('View nutrition label', '查看包装标签') : tr('Add nutrition label', '添加包装标签')}</button>
      {readingLabel && <LabelEditor unit={unit === 'mL' ? unit : 'g'} initial={item.label} onUse={label => { change({ ...item, label }); setReadingLabel(false); }} />}
    </>}
  </div>;
}

export function RecordEditor({ entry, day, config, tags, onSave, onClose, onDraft, onAsk, onWhatIf, onTag }) {
  const { lang, tr } = useI18n();
  const previous = entry.record;
  const firstMode = entry.path === 'capture' ? 'capture' : entry.path === 'evidence' ? 'evidence' : 'manual';
  const [stage, setStage] = useState(entry.draft?.stage ?? firstMode);
  const [format, setFormat] = useState(entry.draft?.format ?? 'single');
  const [source, setSource] = useState(entry.draft?.source ?? previous?.source ?? (entry.path === 'evidence' ? 'receipt' : 'camera'));
  const [includeDrink, setIncludeDrink] = useState(entry.draft?.includeDrink ?? false);
  const [photos, setPhotos] = useState(entry.draft?.photos ?? previous?.photos ?? (previous?.photo ? [{ data: previous.photo, include: true }] : []));
  const [title, setTitle] = useState(entry.draft?.title ?? previous?.name ?? '');
  const [note, setNote] = useState(entry.draft?.note ?? previous?.note ?? '');
  const [items, setItems] = useState(entry.draft?.items ?? (previous ? recordItems(previous) : []));
  const [excluded, setExcluded] = useState(entry.draft?.excluded ?? []);
  const [uncertainties, setUncertainties] = useState(entry.draft?.uncertainties ?? []);
  const [selection, setSelection] = useState(null);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [labelEdit, setLabelEdit] = useState(false);
  const [label, setLabel] = useState(entry.draft?.label ?? null);
  const [conversation, setConversation] = useState(entry.draft?.conversation ?? previous?.conversation ?? []);
  const [captureKey, setCaptureKey] = useState(0);
  const [at, setAt] = useState(previous?.created ? new Date(previous.created).toTimeString().slice(0, 5) : new Date().toTimeString().slice(0, 5));
  const request = useRef(null);
  const addedDrink = entry.kind === 'drink' || includeDrink;
  const scan = entry.path === 'capture';
  const manual = entry.path === 'manual' || entry.path === 'edit';
  const visible = items.filter(item => !excluded.includes(item.id));
  const labels = [...tags, ...drinks];
  const estimatedBefore = previous && recordItems(previous).some(item => item.original || item.source === 'estimate');

  useEffect(() => () => request.current?.abort(), []);
  function saveDraft() {
    onDraft({ stage, format, source, photos, title, note, items, excluded, label, includeDrink, uncertainties, conversation });
  }
  const back = () => {
    request.current?.abort();
    setBusy(false);
    if (stage === 'result') { setStage(previous ? 'manual' : scan ? 'review' : 'evidence'); return; }
    if (scan && stage === 'review') { setStage('capture'); return; }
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
  function selectedPhotoData() { return photos.filter(photo => photo.include).map(photo => photo.data); }
  function renderRecord(pending = false) {
    const recorded = visible.map(item => pending ? { ...item, consumed: null } : item);
    const factChanged = previous && (previous.note !== note || JSON.stringify(recordItems(previous)) !== JSON.stringify(recorded));
    return {
      ...previous,
      ...(factChanged ? { revision: crypto.randomUUID() } : {}),
      id: previous?.id ?? entry.id, day, kind: recorded.length === 1 ? recorded[0].kind : recorded.length ? 'both' : entry.kind,
      name: title.trim() || recorded.map(item => item.name).join(lang === 'zh' ? '、' : ', ').slice(0, 100),
      created: new Date(day + 'T' + at).getTime(),
      items: recorded, conversation,
      photos: source === 'receipt' ? [] : photos.filter(photo => photo.include).map(({ data }) => ({ data, include: true })),
      note, pending, source, uncertainties,
    };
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
    const picked = revise ? [] : selectedPhotoData();
    const previousFacts = revise ? recordItems(previous).map(item => ({ name: item.name, kind: item.kind, served: item.served, consumed: item.consumed, nutrition: item.nutrition })).slice(0, 7) : null;
    if (!picked.length && !note.trim() && !label?.text) return;
    setBusy(true);
    setFeedback('');
    const control = new AbortController();
    request.current = control;
    try {
      const reply = await api('/estimate', { method: 'POST', signal: control.signal, body: {
        kind: entry.kind === 'drink' ? 'drink' : (addedDrink || entry.path === 'evidence' ? 'both' : 'food'),
        source: revise ? 'text' : format === 'label' ? 'label' : source,
        note: [note, label?.text && `User-verified nutrition label: ${label.text}`, previousFacts && `Previous estimate and confirmed portions: ${JSON.stringify(previousFacts).slice(0, 1600)}`].filter(Boolean).join('\n').slice(0, 2400),
        photos: picked,
      } });
      if (control.signal.aborted) return;
      if (!reply.items.length) {
        setFeedback(tr('No food detected. Retake, add a note, or scan the nutrition label.', '未识别到食物。可以重拍、补充说明，或拍清楚包装标签后重试。'));
        setLabelEdit(true);
        return;
      }
      setItems(reply.items.map((item, index) => ({
        ...blankItem(item.kind), ...item, ...(index === 0 && reply.items.length === 1 && label ? { label } : {}), consumed: revise ? recordItems(previous).find(old => old.kind === item.kind && old.name === item.name && old.consumed <= (item.served ?? Infinity))?.consumed ?? null : item.served,
        nutritionBasis: item.served, source: 'estimate',
        original: (revise && recordItems(previous).find(old => old.name === item.name)?.original) || { name: item.name, served: item.served, nutrition: item.nutrition, kind: item.kind },
      })));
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
    const kind = label.basis === 'mL' ? 'drink' : 'food';
    setItems([{ ...blankItem(kind), name: title.trim() || (kind === 'drink' ? tr('Packaged drink', '包装饮品') : tr('Packaged food', '包装食品')), label, source: 'label' }]);
    setStage('result');
  }
  const query = filter.trim().toLowerCase();
  const matchesPreset = preset => !query || preset.name.toLowerCase().includes(query) || (preset.nameZh && preset.nameZh.includes(filter.trim()));

  return <section className="screen" aria-label={pageTitle()}>
    <Top title={pageTitle()} back={back} backText={manual ? tr('Cancel', '取消') : tr('Back', '返回')} action={manual ? <button className="text" disabled={busy || selection !== null} onClick={() => commit()}>{tr('Save', '保存')}</button> : null} />
    {stage === 'capture' && <>
      {entry.kind !== 'drink' && photos.length === 0 && <div className="segments" aria-label={tr('Capture mode', '拍摄模式')}>
        {[['single', tr('Single', '拍一张')], ['double', tr('Two angles', '双角度')], ['label', tr('Label', '营养表')]].map(([value, text]) =>
          <button aria-pressed={format === value} key={value} onClick={() => setFormat(value)}>{text}</button>)}
      </div>}
      <Capture autoOpen={!photos.length} key={captureKey} photos={photos} mode={format === 'double' ? 'overhead' : format === 'label' || entry.kind === 'drink' ? 'label' : 'single'}
        more={format === 'double' || entry.kind === 'drink' ? 2 : 1}
        onChange={next => { setPhotos(next); if (next.length && (format !== 'double' || next.length >= 2)) setStage('review'); }} />
      {photos.length > 0 && <button className="primary" onClick={() => setStage('review')}>{format === 'double' && photos.length === 1 ? tr('Use first photo only', '只用第一张') : tr('Review photos', '确认照片')}</button>}
    </>}
    {stage === 'review' && <div className="stack">
      <div className="row">
        <button className="text" onClick={() => { saveDraft(); onClose(); }}>{tr('Save draft', '稍后再记')}</button>
        <button className="text" onClick={() => { setPhotos([]); setCaptureKey(captureKey + 1); setStage('capture'); }}>{tr('Retake', '重拍')}</button>
        <button className="text" onClick={() => { if (window.confirm(tr('Delete this photo draft?', '删除当前照片草稿？'))) { onDraft(null); onClose(); } }}>{tr('Delete draft', '删除草稿')}</button>
      </div>
      <Capture photos={photos} mode={format === 'double' ? 'overhead' : format === 'label' || entry.kind === 'drink' ? 'label' : 'single'} onChange={setPhotos} more={format === 'double' || entry.kind === 'drink' ? 2 : 1} />
      {entry.kind === 'food' && format !== 'label' && <label className="check"><input type="checkbox" checked={includeDrink} onChange={e => setIncludeDrink(e.target.checked)} />{tr('Also log drinks in the photo', '一起记录照片里的饮品')}</label>}
      {format === 'label' && <div className="stack">
        <button className="secondary" disabled={!photos[0] || busy} onClick={async () => {
          setBusy(true);
          try {
            const { readPackage } = await import('./ocr.js');
            const text = await readPackage(photos[0].data, progress => setFeedback(tr(`Scanning on device ${progress}%`, `本机识别 ${progress}%`)));
            const parsed = readLabel(text);
            setLabel({ basis: parsed.basis, values: parsed.confirmed ? parsed.values : {}, text });
            setLabelEdit(true);
            setFeedback('');
          } catch { setFeedback(tr('Could not read clearly on device. Enter the label manually.', '本机未能读清。可以手填标签。')); setLabelEdit(true); }
          finally { setBusy(false); }
        }}>{tr('Scan label on device', '本机识别营养表')}</button>
        {labelEdit && <LabelEditor key={label?.text ?? 'empty'} allowUpload={false} initial={label} onUse={next => { setLabel(next); setLabelEdit(false); }} />}
        {label && Object.keys(label.values).length > 0 && <button className="primary" onClick={useLocalLabel}>{tr('Enter portion from label', '按标签填写份量')}</button>}
      </div>}
      {entry.kind !== 'drink' && format !== 'label' && <details open={labelEdit || undefined}>
        <summary>{note ? tr('Note added', '已添加说明') : tr('Add note (optional)', '补充说明（选填）')}</summary>
        <label>{tr('Meal note', '餐食备注')}<textarea maxLength={600} value={note} onChange={e => setNote(e.target.value)} /></label>
        <button className="text" onClick={() => setLabelEdit(!labelEdit)}>{tr('Add nutrition label', '添加包装标签')}</button>
        {labelEdit && <LabelEditor initial={label} onUse={next => { setLabel(next); setLabelEdit(false); }} />}
      </details>}
      <div className="screen-actions">
        {busy ? <><Meta>{tr('Analyzing photos…', '正在分析照片…')}</Meta><button className="text" onClick={() => { request.current?.abort(); setBusy(false); }}>{tr('Back to photos', '返回照片')}</button></> :
          <><Meta>{tr('Selected photos and notes will be sent to DeepSeek.', '确认后将所选照片和说明发给 DeepSeek。')}</Meta><button className="primary" disabled={!config.ai || !selectedPhotoData().length} onClick={() => estimate()}>
            {entry.kind === 'drink' ? tr('Estimate drink', '识别饮品') : format === 'label' ? tr('Read label with AI', '识别营养表') : tr('Estimate food', '识别食物')}
          </button></>}
      </div>
    </div>}
    {stage === 'evidence' && <>
      <div className="segments" aria-label={tr('Input source', '资料来源')}>
        {[['receipt', tr('Order / receipt', '订单截图')], ['photo', tr('Meal photo', '餐食照片')], ['text', tr('Text note', '文字描述')]].map(([value, text]) =>
          <button key={value} aria-pressed={source === value} onClick={() => { setSource(value); setPhotos([]); }}>{text}</button>)}
      </div>
      {source !== 'text' && <Capture photos={photos} onChange={setPhotos} mode="label" more={source === 'receipt' ? 1 : 4} />}
      <label>{source === 'receipt' ? tr('Which items from this order did you have?', '你吃了订单上的哪些？') : tr('Meal note', '餐食备注')}<textarea maxLength={600} value={note} onChange={e => setNote(e.target.value)} /></label>
      <button className="text" onClick={() => setLabelEdit(!labelEdit)}>{tr('Add nutrition label', '添加包装标签')}</button>
      {labelEdit && <LabelEditor initial={label} onUse={next => { setLabel(next); setLabelEdit(false); }} />}
      <div className="screen-actions">
        <button className="primary" disabled={busy || !config.ai || (!note.trim() && !selectedPhotoData().length && !label?.text)} onClick={() => estimate()}>{tr('Estimate meal', '开始估算餐食')}</button>
        {busy && <button onClick={() => { request.current?.abort(); setBusy(false); }}>{tr('Cancel request', '取消请求')}</button>}
      </div>
    </>}
    {stage === 'manual' && <>
      <div className="row"><h3>{entry.kind === 'drink' ? tr('What did you drink?', '喝了什么？') : tr('What did you eat?', '吃了什么？')}</h3>{entry.kind === 'drink' && <button className="text" onClick={onTag}>{tr('New drink preset', '新建饮品标签')}</button>}</div>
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
      {estimatedBefore && <button className="secondary" disabled={busy || !config.ai || !note.trim()} onClick={() => estimate(true)}>{tr('Re-estimate from note', '按备注重新估算')}</button>}
      <details><summary>{tr('Add meal photo', '添加餐食照片')}</summary><Capture mode="label" more={1} photos={photos} onChange={setPhotos} /></details>
      {items.length > 0 && <p>{tr(`Total ${number(summarize([{ items }]).kcal.value)} kcal`, `本份热量 ${number(summarize([{ items }]).kcal.value)} 千卡`)}</p>}
      <div className="screen-actions">
        {entry.kind === 'drink' && !previous && visible.length === 1 && day === localDay() &&
          <button className="secondary" disabled={busy || selection !== null || !visible.every(ready)} onClick={() => commit(true)}>{tr('Just started, ask in 20 min', '刚开始喝，20 分钟后问我')}</button>}
        <button className="primary" disabled={busy || selection !== null} onClick={() => commit()}>{tr('Save', '保存')}</button>
      </div>
    </>}
    {stage === 'result' && <>
      {photos[0] && source !== 'receipt' && <img className="meal-preview" src={photos[0].data} alt={tr('Meal preview', '待确认餐食')} />}
      <h3>{visible.length === 1 && visible[0].kind === 'drink' ? visible[0].name : tr('What did you have?', '你吃了哪些？')}</h3>
      {items.map(item => <div className="estimate-item" key={item.id}>
        {items.length > 1 && <label className="check"><input type="checkbox" checked={!excluded.includes(item.id)} onChange={e => setExcluded(e.target.checked ? excluded.filter(id => id !== item.id) : [...excluded, item.id])} />{item.name}</label>}
        {!excluded.includes(item.id) && <ItemInputs item={item} change={setItem} />}
      </div>)}
      {uncertainties.length > 0 && <details><summary>{tr('Estimate notes', '估算依据')}</summary><ul>{uncertainties.map((text, i) => <li key={i}>{text}</li>)}</ul></details>}
      <div className="chips">
        <button role="button" onClick={() => onAsk(renderRecord(), next => { setItems(recordItems(next)); setNote(next.note ?? note); setConversation(next.conversation ?? []); }, saveDraft)} disabled={!visible.length || !visible.every(ready)}>{tr('Ask AI', '问 AI')}</button>
        <button onClick={() => onWhatIf(renderRecord(), saveDraft)} disabled={!visible.length}>What If</button>
      </div>
      <details>
        <summary>{tr('Adjust estimate', '调整估算')}</summary>
        <label>{tr('Additional note', '补充说明')}<textarea maxLength={600} value={note} onChange={e => setNote(e.target.value)} /></label>
        <button className="secondary" disabled={busy || !config.ai || !note.trim()} onClick={() => estimate(Boolean(previous))}>{tr('Update estimate', '更新估算')}</button>
      </details>
      <div className="screen-actions">
        {!previous && day === localDay() && visible.length === 1 && visible[0].kind === 'drink' && <button className="secondary" disabled={busy || !visible.every(ready)} onClick={() => commit(true)}><Clock3 size={17} />{tr('Just started, ask in 20 min', '刚开始喝，20 分钟后问我')}</button>}
        <button className="primary" disabled={busy || !visible.length || !visible.every(ready)} onClick={() => commit()}><Check size={18} />{previous ? tr('Back to journal', '返回日志') : tr('Save to journal', '保存到日志')}</button>
      </div>
    </>}
    {!config.ai && ['review', 'evidence'].includes(stage) && <Meta>{tr('DeepSeek is not configured. You can still log manually or scan nutrition labels on device.', 'DeepSeek 连接未开启。你仍可以手记或使用本机营养表识别。')}</Meta>}
    {feedback && <p role="status" className="feedback sticky-feedback">{feedback}</p>}
  </section>;
}
