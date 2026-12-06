import React, { useState } from 'react';
import { Droplet } from 'lucide-react';
import { api } from './api.js';
import { Capture } from './Capture.jsx';
import { blankItem, ItemInputs, LabelEditor } from './RecordEditor.jsx';
import { amount, amountUnit, comparePortion, fields, intake, nutrients, recordItems, summarize, validAmount, waterRange } from '../shared/nutrition.js';
import { parseSkill } from '../shared/skills.js';
import audit from '../shared/portion-audit.json';
import recipe from '../shared/recipe-question.json';
import { Amount, Meta, number, Top, time } from './ui.jsx';

export const builtInSkills = [audit, recipe].map(parseSkill);
export const supplementNames = { powder: ['蛋白粉', '勺'], creatine: ['肌酸', '份'], gel: ['能量胶', '袋'] };
const scenarioKeys = ['kcal', 'protein', 'sugar', 'caffeine', 'fluid'];

export function WhatIf({ records, recent = [], day, preview, selected, back }) {
  const entries = records.filter(row => !row.pending).map(row => ({ ...row, items: recordItems(row).filter(item => item.consumed != null) }))
    .filter(row => row.items.length);
  const example = { id: 'example', name: '示例拿铁 · 300 mL', kind: 'drink', served: 300, consumed: 300,
    nutrition: { kcal: 150, protein: 8, sugar: 10, caffeine: 80 } };
  const [choice, setChoice] = useState(preview ? 'preview' : selected ?? entries[0]?.id ?? 'example');
  const [portion, setPortion] = useState('0.5');
  const [custom, setCustom] = useState('');
  const adding = !entries.some(record => record.id === choice);
  const selectedItems = choice === 'example' ? [example] : choice === 'preview' ? recordItems(preview) : [...entries, ...recent].find(row => row.id === choice) ? recordItems([...entries, ...recent].find(row => row.id === choice)) : [];
  const ratio = portion === 'custom' ? amount(custom) == null ? null : Number(custom) / 100 : Number(portion);
  const base = summarize(entries);
  const usable = ratio != null && validAmount(ratio) && ratio <= 10;
  const options = [['0', '跳过这笔'], ['0.5', adding ? '加半份' : '改为一半'], ['1', adding ? '加一份' : '原份量'], ['2', adding ? '加两份' : '再加一份'], ['custom', '自定比例']];
  const totals = scenarioKeys.map(key => {
    const current = base[key];
    const internal = selectedItems.map(item => {
      const basis = item.consumed ?? (adding ? item.served : null);
      if (ratio === 0 && adding || !adding && ratio === 1) return 0;
      if (basis == null) return null;
      return adding ? intake(item, basis * ratio)[key] : comparePortion(item, basis * ratio)[key].delta;
    });
    const delta = !internal.length || internal.some(n => n == null) ? null : internal.reduce((sum, n) => sum + n, 0);
    const value = current.value == null || delta == null ? null : Math.max(0, current.value + delta);
    return { key, current, value, delta };
  });
  return <section className="screen">
    <Top title="What If" back={back} backText="关闭" />
    <h3>{day}</h3>
    <label>试算对象<select value={choice} onChange={e => setChoice(e.target.value)}>
      {entries.length > 0 && <optgroup label="当天记录">{entries.map(record => <option key={record.id} value={record.id}>{record.name}</option>)}</optgroup>}
      {recent.length > 0 && <optgroup label="近期饮食">{recent.map(record => <option key={record.id} value={record.id}>{record.name} · {record.day}</option>)}</optgroup>}
      {preview && <option value="preview">待确认 · {preview.name}</option>}
      <option value="example">示例拿铁 · 300 mL</option>
    </select></label>
    <div className="chips">{options.filter(([value]) => !adding || value !== '0').map(([value, title]) =>
      <button key={value} aria-pressed={portion === value} onClick={() => setPortion(value)}>{title}</button>)}</div>
    {portion === 'custom' && <Amount label="自定比例 (%)" value={custom} onChange={setCustom} max={1000} />}
    <table className="comparison"><thead><tr><th>当天摄入</th><th>A · 已记录</th><th>B · 假设</th><th>变化</th></tr></thead>
      <tbody>{totals.map(({ key, current, value, delta }) => {
        const [, label, unit] = nutrients.find(field => field[0] === key);
        return <tr key={key}><th>{label}<small>{unit}</small></th>
          <td>{number(current.value)}{current.known < current.total && <small>含未录项</small>}</td>
          <td>{usable ? number(value) : '—'}</td><td>{usable ? (delta > 0 ? '+' : '') + number(delta) : '—'}</td></tr>;
      })}</tbody>
    </table>
    <Meta>假设结果只用于对比。</Meta>
  </section>;
}

export function PendingDrink({ record, close, confirm, postpone, cancel, remove, compare }) {
  const drink = recordItems(record)[0];
  const [whole, setWhole] = useState(drink.served ?? '');
  const [consumed, setConsumed] = useState('');
  const [preset, setPreset] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const full = amount(whole);
  const actual = preset == null ? amount(consumed) : full * preset;
  const valid = validAmount(actual) && actual > 0 && (full == null || (validAmount(full) && actual <= full));
  async function work(action) {
    setBusy(true);
    setError('');
    try { await action(); } catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="screen">
    <Top title="确认饮用量" back={close} />
    <h3>{record.name}</h3><Meta>{record.day} {time(record.created)}</Meta>
    {drink.served > 0 ? <Meta>整杯参考容量 {number(drink.served)} mL</Meta> :
      <Amount label="整杯容量（mL，未知可留空）" value={whole} onChange={setWhole} />}
    <div className="chips">
      <button disabled={!full} onClick={() => setPreset(0.5)} aria-pressed={preset === 0.5}>半杯</button>
      <button disabled={!full} onClick={() => setPreset(1)} aria-pressed={preset === 1}>全杯</button>
    </div>
    <Amount label="实际喝了多少（mL）" value={preset == null ? consumed : actual} onChange={v => { setPreset(null); setConsumed(v); }} />
    {drink.served > 0 && <button className="text" onClick={compare}>What If · 试算喝不同份量</button>}
    {record.remindAt > Date.now() && <Meta>提醒时间 {time(record.remindAt)}</Meta>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="stack">
      <button className="primary" disabled={!valid || busy} onClick={() => work(() => confirm({ ...record, pending: false, remindAt: null, items: [{ ...drink, served: full, consumed: actual }] }))}>保存饮用量</button>
      <button className="secondary" disabled={busy} onClick={() => work(postpone)}>20 分钟后提醒</button>
      {record.remindAt && <button className="text" disabled={busy} onClick={() => work(cancel)}>关闭这条提醒</button>}
      <button className="text" disabled={busy} onClick={remove}>删除待确认饮品</button>
    </div>
  </section>;
}

export function WaterLog({ records, settings, config, back, onAdd, onEdit, onDrink, onSettings }) {
  const [mode, setMode] = useState('');
  const [ml, setMl] = useState('');
  const [photos, setPhotos] = useState([]);
  const [memo, setMemo] = useState('');
  const [estimate, setEstimate] = useState(null);
  const [savedShortcut, setSavedShortcut] = useState(false);
  const [weight, setWeight] = useState(settings.weight ?? '');
  const [goal, setGoal] = useState(settings.waterGoal ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const byDate = records.filter(record => !record.pending && recordItems(record).some(item => item.kind === 'drink' || item.kind === 'water'));
  const summary = summarize(byDate).fluid;
  const water = waterRange(weight);
  const valid = validAmount(amount(ml)) && Number(ml) > 0;
  async function perform(action) {
    setBusy(true); setError('');
    try { await action(); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="screen">
    <Top title="饮水记录" back={back} />
    <div className="water-summary">
      <Droplet size={36} aria-hidden="true" />
      <strong>{number(summary.value)} mL</strong>
      <Meta>{settings.waterGoal ? `目标 ${number(settings.waterGoal)} mL` : '设置饮水目标'}</Meta>
      {settings.waterGoal > 0 && <progress aria-label="饮水目标进度" value={summary.value ?? 0} max={settings.waterGoal} />}
    </div>
    <div className="chips">
      {[[250, '小杯'], [500, '大杯'], [550, '水瓶'], [1500, '大瓶']].map(([volume, name]) => <button key={volume} disabled={busy} onClick={() => perform(() => onAdd(volume))}>{name} +{volume} mL</button>)}
      {settings.customWater > 0 && <button disabled={busy} onClick={() => perform(() => onAdd(settings.customWater))}>常用水量 {settings.customWater} mL</button>}
    </div>
    <div className="chips">
      <button onClick={() => setMode(mode === 'custom' ? '' : 'custom')}>自定</button>
      <button onClick={() => setMode(mode === 'photo' ? '' : 'photo')}>拍照估水量</button>
      <button onClick={() => setMode(mode === 'goal' ? '' : 'goal')}>目标</button>
      <button onClick={onDrink}>咖啡与饮品</button>
    </div>
    {mode === 'goal' && <div className="sheet stack">
      <Amount label="体重 (kg)" value={weight} onChange={setWeight} max={500} />
      {water && <><Meta>一般成人从饮品获得约 {water.low}–{water.high} mL／天，实际需求随活动等情况改变。</Meta>
        <button className="text" onClick={() => setGoal(water.goal)}>使用参考值 {water.goal} mL</button></>}
      <Amount label="饮水目标 (mL)" value={goal} onChange={setGoal} />
      <button className="primary" disabled={busy} onClick={() => perform(async () => {
        await onSettings({ ...settings, weight: amount(weight), waterGoal: amount(goal) }); setMode('');
      })}>保存目标</button>
    </div>}
    {mode === 'photo' && <div className="sheet stack">
      <Capture mode="label" more={1} photos={photos} onChange={setPhotos} />
      <label>说明<textarea value={memo} maxLength={600} onChange={e => setMemo(e.target.value)} placeholder="例如，瓶身标注 500 mL" /></label>
      <button className="secondary" disabled={busy || !config.ai || !photos.length} onClick={() => perform(async () => {
        const result = await api('/estimate', { method: 'POST', body: { kind: 'drink', source: 'photo',
          photos: [photos[0].data], note: `只估算画面中白水的实际容量，保留未知值。${memo}` } });
        const volume = result.items[0]?.served;
        if (!volume) throw new Error('无法估出容量。请手动确认毫升数。');
        setEstimate(volume); setMl(volume);
      })}>发送照片并估算</button>
      {estimate != null && <Meta>估算 {number(estimate)} mL，请核对后添加。</Meta>}
    </div>}
    {['custom', 'photo'].includes(mode) && <div className="stack">
      <Amount label="确认水量 (mL)" value={ml} onChange={setMl} />
      {mode === 'custom' && <label className="check"><input type="checkbox" checked={savedShortcut} onChange={e => setSavedShortcut(e.target.checked)} />设为首页常用水量</label>}
      <button className="primary" disabled={!valid || busy} onClick={() => perform(async () => {
        await onAdd(Number(ml), mode === 'photo' ? memo : '');
        if (savedShortcut && mode === 'custom') await onSettings({ ...settings, customWater: Number(ml) });
        setMl(''); setEstimate(null); setSavedShortcut(false); setMode('');
      })}>添加</button>
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
    <h3>当天饮水明细</h3>
    {byDate.map(record => <button key={record.id} className="secondary row" onClick={() => onEdit(record)}>
      <span>{time(record.created)} · {record.name}</span><span>{number(summarize([record]).fluid.value)} mL</span>
    </button>)}
  </section>;
}

export function Supplement({ config, kind, preset, back, save, remember }) {
  const [name, unit] = supplementNames[kind];
  const [label, setLabel] = useState(null);
  const [labelOpen, setLabelOpen] = useState(false);
  const [grams, setGrams] = useState(preset?.grams ?? '');
  const [count, setCount] = useState(1);
  const [values, setValues] = useState(preset?.values ?? {});
  const [favorite, setFavorite] = useState(Boolean(preset));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const useful = kind === 'creatine' ? ['creatine'] : ['kcal', 'protein', 'carbs', 'fat', 'sugar', 'caffeine'];
  async function submit() {
    if (!validAmount(amount(count)) || Number(count) <= 0) return;
    setBusy(true);
    setError('');
    try {
      const data = Object.fromEntries(useful.map(key => [key, amount(values[key])]).filter(([, n]) => validAmount(n)));
      const item = { ...blankItem('supplement'), name, served: 1, consumed: Number(count), unit,
        nutrition: data, label, gramsPerUnit: amount(grams), sportsKind: kind };
      await save(item);
      if (favorite) await remember({ grams, values });
    } catch { setError('记录未能保存，请重试。'); }
    finally { setBusy(false); }
  }
  return <section className="screen">
    <Top title={name} back={back} />
    <div className="chips">{[0.5, 1, 1.5, 2].map(n => <button key={n} aria-pressed={Number(count) === n} onClick={() => setCount(n)}>{n} {unit}</button>)}</div>
    <Amount label={`食用了多少${unit}`} value={count} onChange={setCount} max={100} />
    <Amount label={`每${unit}重量 (g)`} value={grams} onChange={setGrams} />
    <button className="secondary" onClick={() => setLabelOpen(!labelOpen)}>拍营养表或填标签</button>
    {labelOpen && <LabelEditor initial={label} allowAI={config.ai && kind !== 'creatine'} onUse={next => { setLabel(next); setLabelOpen(false); }} />}
    {label?.basis === 'g' && <button className="text" disabled={!Number(grams)} onClick={() => setValues(Object.fromEntries(
      useful.filter(key => validAmount(label.values[key])).map(key => [key, label.values[key] * Number(grams) / 100]),
    ))}>{`按标签换算每${unit}含量`}</button>}
    <div className="columns">{fields.filter(([key]) => useful.includes(key)).map(([key, title, u]) =>
      <Amount key={key} label={`每${unit}${title} (${u})`} value={values[key]} onChange={v => setValues({ ...values, [key]: v })} />)}</div>
    <label className="check"><input type="checkbox" checked={favorite} onChange={e => setFavorite(e.target.checked)} />记为常用配方</label>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="primary" disabled={busy} onClick={submit}>保存</button>
  </section>;
}

export function DrinkTag({ seed, config, back, onSave }) {
  const [item, setItem] = useState(seed ?? blankItem('drink'));
  const [photos, setPhotos] = useState([]);
  const [manual, setManual] = useState(Boolean(seed));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function recognize() {
    setBusy(true); setError('');
    try {
      const result = await api('/estimate', { method: 'POST', body: { kind: 'drink', source: 'label',
        photos: photos.map(photo => photo.data), note: '读杯贴或包装，保留杯型、糖度和奶类的未知项。' } });
      if (!result.items.length) throw new Error('这张杯贴未读出饮品。可以重拍或手填。');
      setItem({ ...item, ...result.items[0] });
      setManual(true);
    } catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="screen">
    <Top title="新建饮品标签" back={back} />
    <Capture photos={photos} onChange={setPhotos} more={2} mode="label" />
    <button className="secondary" disabled={!config.ai || !photos.length || busy} onClick={recognize}>识别杯贴</button>
    <button className="text" onClick={() => setManual(!manual)}>手动填写</button>
    {manual && <ItemInputs item={item} change={setItem} />}
    {error && <p role="alert" className="error">{error}</p>}
    <button className="primary" disabled={!item.name.trim() || !validAmount(item.served) || item.served <= 0 || busy}
      onClick={() => onSave({ ...item, consumed: item.served, id: item.id ?? crypto.randomUUID() })
        .catch(issue => setError(issue.message))}>保存标签</button>
  </section>;
}

export function Skills({ custom, save, close }) {
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  async function inspect(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      if (file.size > 20_000) throw new Error('技能文件太大。');
      setDraft(parseSkill(JSON.parse(await file.text())));
    } catch (issue) { setError(issue instanceof SyntaxError ? '技能文件需要使用 JSON 格式。' : issue.message); }
  }
  return <section className="screen">
    <Top title="技能库" back={close} />
    {builtInSkills.map(skill => <div className="record-edit-row" key={skill.id}><strong>{skill.name}</strong><Meta>{skill.purpose}</Meta></div>)}
    {custom.map(skill => <div className="record-edit-row row" key={skill.id}><span>{skill.name}</span><button className="text" onClick={() => save(custom.filter(s => s.id !== skill.id))}>移除技能</button></div>)}
    <label className="secondary file">导入 JSON 技能<input type="file" accept=".json,application/json" onChange={inspect} /></label>
    {draft && <div className="sheet stack"><h3>{draft.name}</h3><p>{draft.purpose}</p><p>{draft.instruction}</p>
      <button className="primary" onClick={async () => {
        if (builtInSkills.some(skill => skill.id === draft.id)) { setError('这个 ID 已用于内置技能。'); return; }
        try { await save([...custom.filter(skill => skill.id !== draft.id), draft]); setDraft(null); }
        catch (issue) { setError(issue.message); }
      }}>确认安装</button></div>}
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}
