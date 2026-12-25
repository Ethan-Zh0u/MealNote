import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Camera, Check, ChevronRight, Coffee, PencilLine, Sparkles, Undo2, X } from 'lucide-react';
import { amount, recordItems, roundAmount, summarize, validAmount, waterRange } from '../shared/nutrition.js';
import { revisedRecord } from '../shared/journal-context.js';
import { validJournalDay } from '../shared/journal-date.js';
import { api } from './api.js';
import { Capture } from './Capture.jsx';
import { useI18n } from './i18n.js';
import { entryTime, localDay, sameRecordVersion } from './local.js';
import { Amount, AskEntry, Disclosure, Meta, number, time, Top } from './ui.jsx';
import { VesselIcon, WaterOverview } from './WaterGraphics.jsx';

const validVolume = ml => validAmount(amount(ml)) && amount(ml) >= 0.1 && amount(ml) <= 5000;
const present = value => value !== '' && value != null;

function GoalEditor({ settings, save, cancel, busy }) {
  const { tr } = useI18n();
  const [weight, setWeight] = useState(settings.weight ?? '');
  const [goal, setGoal] = useState(settings.waterGoal ?? '');
  const range = waterRange(weight);
  const validWeight = !present(weight) || !!range;
  const validGoal = validAmount(amount(goal)) && amount(goal) > 0;
  return <div className="water-panel stack">
    <Amount label={tr('Daily goal (mL)', '每日饮水目标 (mL)')} name="waterGoal" value={goal} onChange={setGoal} />
    <div className="chips">{[1500, 2000, 2500].map(n => <button type="button" key={n} aria-pressed={Number(goal) === n}
      onClick={() => setGoal(n)}>{number(n)} mL</button>)}</div>
    <Disclosure title={tr('Estimate from weight', '按体重估算')} defaultOpen={!validWeight}>
      <Amount label={tr('Body weight (kg)', '体重 (kg)')} value={weight} onChange={setWeight} max={500} />
      {range && <><Meta>{tr('Rough estimate', '粗略参考')} · {number(range.low)}–{number(range.high)} mL</Meta>
        <button className="text" onClick={() => setGoal(range.goal)}>{tr('Use ', '使用 ') + number(range.goal)} mL</button></>}
    </Disclosure>
    {(!validWeight || (present(goal) && !validGoal)) && <Meta>{tr('Check the goal and weight.', '请核对饮水目标和体重。')}</Meta>}
    <div className="columns">
      <button className="secondary" disabled={busy} onClick={cancel}>{tr('Cancel', '取消')}</button>
      <button className="primary" disabled={busy || !validGoal || !validWeight}
        onClick={() => save({ weight: amount(weight), waterGoal: amount(goal) })}>{tr('Save goal', '保存目标')}</button>
    </div>
    {settings.waterGoal > 0 && <button className="text" disabled={busy} onClick={() => save({ waterGoal: null })}>
      {tr('Remove goal', '取消饮水目标')}</button>}
  </div>;
}

function VolumeEditor({ photo, ai, add, cancel, busy }) {
  const { tr } = useI18n();
  const [ml, setMl] = useState('');
  const [photos, setPhotos] = useState([]);
  const [memo, setMemo] = useState('');
  const [estimated, setEstimated] = useState(false);
  const [shortcut, setShortcut] = useState(false);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState('');
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  const changePhoto = next => {
    setPhotos(next); setMl(''); setEstimated(false); setProblem('');
  };
  async function estimate() {
    const controller = new AbortController();
    request.current = controller;
    setReading(true); setProblem(''); setEstimated(false); setMl('');
    try {
      const result = await api('/estimate', { method: 'POST', signal: controller.signal, body: {
        kind: 'drink', source: 'photo', photos: [photos[0].data],
        note: 'Estimate only the actual water volume shown, leaving unknown values null. ' + memo,
      } });
      if (controller.signal.aborted) return;
      const value = result.items?.[0]?.served;
      if (!validVolume(value)) throw Error(tr('Could not read the amount. Enter it below.', '没看清水量，可以直接填毫升数。'));
      setEstimated(true); setMl(roundAmount(value));
    } catch (issue) { if (!controller.signal.aborted) setProblem(issue.message); }
    finally { if (!controller.signal.aborted) setReading(false); }
  }
  return <div className="water-panel stack">
    {photo && <>
      <Capture mode="label" more={1} photos={photos} disabled={reading || busy} onChange={changePhoto} />
      <label>{tr('Note (optional)', '备注（选填）')}<input value={memo} disabled={reading || busy} maxLength={600}
        onChange={e => setMemo(e.target.value)} placeholder={tr('e.g., 500 mL bottle', '例如，瓶身标注 500 mL')} /></label>
      {ai ? <button className="secondary ai-inline-btn" disabled={reading || busy || !photos.length} onClick={estimate}>
        <Sparkles size={17} />{reading ? tr('Estimating…', '正在估算…') : tr('Send photo to estimate', '发送照片并估算')}
      </button> : <Meta>{tr('Enter the amount shown on the bottle. The photo is for reference only.', '请对照瓶身刻度填写水量，照片只用于核对。')}</Meta>}
      {estimated && <Meta>{tr('Check the estimated amount before adding.', '这是估算值，请核对实际喝了多少。')}</Meta>}
      {problem && <p role="alert" className="error">{problem}</p>}
    </>}
    <Amount name="waterVolume" max={5000} label={tr('Amount you drank (mL)', '实际喝了多少 (mL)')}
      value={ml} disabled={busy || reading} onChange={setMl} />
    {present(ml) && !validVolume(ml) && <Meta>{tr('Enter 0.1–5,000 mL per entry.', '每笔可填 0.1–5,000 mL。')}</Meta>}
    {!photo && <label className="check"><input type="checkbox" checked={shortcut} onChange={e => setShortcut(e.target.checked)} />
      {tr('Save as a quick amount', '设为常用水量')}</label>}
    <div className="columns">
      <button className="secondary" disabled={busy} onClick={cancel}>{tr('Cancel', '取消')}</button>
      <button className="primary" disabled={busy || reading || !validVolume(ml)}
        onClick={() => add(roundAmount(amount(ml)), memo, shortcut)}>{tr('Add', '添加')}</button>
    </div>
  </div>;
}

export function WaterLog({ records, settings, config, day, back, onAdd, onUndo, onEdit, onSettings, onDrink, ask, children }) {
  const { tr } = useI18n();
  const [mode, setMode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [event, setEvent] = useState(null);
  const [added, setAdded] = useState([]);
  const screen = useRef(null);
  useEffect(() => {
    if (mode) screen.current?.querySelector('.water-panel')?.scrollIntoView({ block: 'nearest' });
  }, [mode]);
  const byDate = records.filter(row => !row.pending && recordItems(row).some(item => ['drink', 'water'].includes(item.kind)));
  const summary = summarize(byDate).fluid;
  const fluids = byDate.flatMap(recordItems);
  const totalFor = kind => summarize(fluids.filter(item => item.kind === kind)).fluid.value;
  // Never infer the last action from the displayed time. It can be backdated,
  // tied to the second, or superseded by an edit on another device.
  const last = added.at(-1);
  const latest = last && byDate.find(row => row.kind === 'water' && sameRecordVersion(row, last));
  const toggle = next => { if (!busy) { setMode(mode === next ? '' : next); setError(''); } };
  async function perform(action) {
    if (busy) return;
    setBusy(true); setError('');
    try { await action(); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  function addWater(volume, note = '', shortcut = false) {
    if (!validVolume(volume)) return;
    return perform(async () => {
      const saved = await onAdd(volume, note);
      if (saved) setAdded(history => [...history, {
        id: saved.id, revision: saved.revision, created: saved.created, updatedAt: saved.updatedAt, volume,
      }]);
      setEvent({ key: crypto.randomUUID(), volume });
      setMode('');
      if (shortcut) {
        try { await onSettings({ ...settings, customWater: volume }); }
        catch { setError(tr('Water logged. Couldn’t save the shortcut.', '水量已记录，常用水量未能保存。')); }
      }
    });
  }
  function undo() {
    if (!latest) return;
    return perform(async () => {
      await onUndo(latest);
      setAdded(history => history.slice(0, -1));
      setEvent({ key: crypto.randomUUID(), volume: -last.volume });
    });
  }
  const choices = [
    [250, tr('Glass', '玻璃杯'), '250 mL'],
    [500, tr('Tall glass', '高杯'), '500 mL'],
    [550, tr('Bottle', '随身瓶'), '550 mL'],
    [1500, tr('Large bottle', '大瓶'), '1.5 L'],
  ];
  return <section className="screen water-page" ref={screen}>
    <Top title={tr('Water log', '饮水记录')} back={mode ? () => toggle('') : back} backDisabled={busy}
      action={<button className="text" onClick={onDrink} disabled={busy}><Coffee size={17} />{tr('Drinks', '饮品')}</button>} />
    <WaterOverview day={day} summary={summary} plain={totalFor('water')} drinks={totalFor('drink')}
      goal={settings.waterGoal} event={event} setGoal={() => toggle('goal')} />
    {mode === 'goal' && <GoalEditor settings={settings} busy={busy} cancel={() => toggle('')} save={patch => perform(async () => {
      await onSettings({ ...settings, ...patch }); setMode('');
    })} />}
    {error && <p role="alert" className="error">{error}</p>}
    <section className="water-quick">
      <div className="water-heading row">
        <h2>{tr('Add water', '记白水')}</h2>
        {latest && onUndo && <div className="water-receipt" role="status">
          <span><Check size={15} /> +{number(last.volume)} mL</span>
          <button className="text water-undo" disabled={busy} onClick={undo}><Undo2 size={16} />{tr('Undo', '撤销')}</button>
        </div>}
      </div>
      <div className="water-vessels">
        {choices.map(([volume, title, label]) =>
          <button key={volume} type="button" disabled={busy} data-volume={volume} onClick={() => addWater(volume)}>
            <VesselIcon volume={volume} active={event?.volume === volume ? event.key : null} />
            <span><small>{title}</small><strong>+{label}</strong></span>
          </button>)}
      </div>
      {validVolume(settings.customWater) && <div className="water-custom">
        <button type="button" className="vessel-custom" disabled={busy} onClick={() => addWater(settings.customWater)}>
          <Bookmark size={17} />{tr('Saved amount', '常用水量')}<strong>+{number(settings.customWater)} mL</strong>
        </button>
        <button type="button" aria-label={tr('Remove quick amount', '移除常用水量')} className="icon" disabled={busy}
          onClick={() => perform(() => onSettings({ ...settings, customWater: null }))}><X size={17} /></button>
      </div>}
      <div className="water-options">
        <button type="button" disabled={busy} aria-expanded={mode === 'custom'} onClick={() => toggle('custom')}>
          <PencilLine size={17} />{tr('Custom amount', '自定水量')}</button>
        <button type="button" disabled={busy} aria-expanded={mode === 'photo'} onClick={() => toggle('photo')}>
          <Camera size={18} />{config.ai ? tr('Use a photo', '拍照估水量') : tr('Check a photo', '对照照片')}</button>
      </div>
      {['custom', 'photo'].includes(mode) && <VolumeEditor key={mode} photo={mode === 'photo'} busy={busy}
        ai={config.ai} add={addWater} cancel={() => toggle('')} />}
    </section>
    {children}
    {!!byDate.length && <div className="fluid-log">
      <h2>{tr('Fluid log', '饮水明细')}</h2>
      <div className="fluid-list">{byDate.map(record => {
        const fluid = summarize([record]).fluid;
        return <button type="button" key={record.id} onClick={() => onEdit(record)}>
          <time>{time(record)}</time><span>{record.name}</span>
          <strong>{fluid.value == null ? tr('Unknown', '水量未知') : number(fluid.value) + ' mL' + (fluid.known < fluid.total ? '*' : '')}</strong>
          <ChevronRight size={16} />
        </button>;
      })}</div>
    </div>}
    <AskEntry onClick={ask} disabled={busy}>{tr('Log water or check your total.', '记水量，也能查总量。')}</AskEntry>
  </section>;
}

export function WaterEdit({ record, close, save, remove, ask }) {
  const { tr } = useI18n();
  const today = localDay();
  const [entryDay, setEntryDay] = useState(record.day);
  const [clock, setClock] = useState(new Date(record.created).toTimeString().slice(0, 5));
  const current = recordItems(record)[0];
  const [ml, setMl] = useState(current.consumed ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const validDay = validJournalDay(entryDay, today);
  const created = validDay ? entryTime(entryDay, clock, record.created) : Infinity;
  const valid = validVolume(ml) && validDay && !!clock && created <= Date.now();
  async function work(action) {
    if (busy) return;
    setBusy(true); setError('');
    try { await action(); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  function commit() {
    if (!valid) return;
    const value = roundAmount(Number(ml));
    const served = current.served > current.consumed ? Math.max(current.served, value) : value;
    const next = revisedRecord(record, { ...current, served, consumed: value, servingFraction: null });
    return work(() => save({
      ...next,
      day: entryDay,
      created,
      ...((created !== record.created || entryDay !== record.day) && { period: undefined }),
    }));
  }
  function back() {
    const initialClock = new Date(record.created).toTimeString().slice(0, 5);
    const changed = entryDay !== record.day || clock !== initialClock || String(ml) !== String(current.consumed ?? '');
    if (changed && !window.confirm(tr('Discard unsaved changes?', '放弃未保存的修改？'))) return;
    close();
  }
  return <section className="screen water-page">
    <Top title={tr('Edit water', '修改饮水')} day={entryDay} back={back} backDisabled={busy} />
    <div className="sheet stack">
      <div className="columns">
        <Amount name="waterVolume" label={tr('Volume (mL)', '水量 (mL)')} max={5000} value={ml} onChange={setMl} />
        <label>{tr('Time', '时间')}<input type="time" value={clock} onChange={e => setClock(e.target.value)} /></label>
      </div>
      <label>{tr('Date', '日期')}<input type="date" value={entryDay} max={today} onChange={e => setEntryDay(e.target.value)} /></label>
      <div className="chips">{[250, 500, 550, 1500].map(n => <button key={n} aria-pressed={Number(ml) === n}
        onClick={() => setMl(n)}>{n === 1500 ? '1.5 L' : n + ' mL'}</button>)}</div>
      {!valid && <Meta>{tr('Check the amount, date and time.', '请核对水量、日期和时间。')}</Meta>}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" disabled={busy || !valid} onClick={commit}>{tr('Save', '保存')}</button>
    </div>
    {ask && <AskEntry onClick={ask} disabled={busy}>{tr('Change the amount or ask about fluids.', '改水量或查当天的饮水记录。')}</AskEntry>}
    <button className="text danger-action" onClick={() => work(remove)} disabled={busy}>{tr('Delete water entry', '删除这笔白水')}</button>
  </section>;
}
