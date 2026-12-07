import React, { useState } from 'react';
import { Bookmark, Camera, Coffee, Droplet, Pencil, Plus, ScanLine, Sparkles, X } from 'lucide-react';
import { api } from './api.js';
import { Capture } from './Capture.jsx';
import { localizeSkill, nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { applyPortion, drinkPreset, supplementItem, supplementNames } from '../shared/journal-context.js';
import { ItemInputs, LabelEditor } from './RecordEditor.jsx';
import { amount, fields, intake, recordItems, summarize, validAmount, waterRange } from '../shared/nutrition.js';
import { parseSkill } from '../shared/skills.js';
import audit from '../shared/portion-audit.json';
import recipe from '../shared/recipe-question.json';
import { Amount, AskEntry, Disclosure, Meta, number, Top, time } from './ui.jsx';
import { VesselIcon, WaterBottleProgress } from './WaterGraphics.jsx';

export const builtInSkills = [audit, recipe].map(parseSkill);
function DrinkShortcuts({ tags, log, remove, update, onAdd }) {
  const { tr } = useI18n();
  const [manage, setManage] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  if (!tags?.length && !onAdd) return null;
  async function choose(tag) {
    if (busy || manage) return;
    setBusy(true);
    setStatus('');
    try {
      await log(tag);
      setStatus(tr(`Logged one ${tag.name}.`, `已记录一杯${tag.name}。`));
    } catch (issue) { setStatus(issue.message); }
    finally { setBusy(false); }
  }
  async function removeOne(tag) {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try {
      await remove(tag);
      if (editing?.id === tag.id) setEditing(null);
      if (tags.length <= 1) setManage(false);
    } catch (issue) { setStatus(issue.message); }
    finally { setBusy(false); }
  }
  async function saveEdit() {
    if (!editing?.name?.trim() || busy || !update) return;
    setBusy(true);
    setStatus('');
    try {
      await update(editing.id, drinkPreset(editing));
      setEditing(null);
      setStatus(tr(`Updated ${editing.name}.`, `已更新「${editing.name}」。`));
    } catch (issue) { setStatus(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="stack shortcuts">
    <div className="row"><h3>{tr('My drinks', '常用饮品')}</h3>
      <div className="row">
        {onAdd && !tags?.length && <button className="text" disabled={busy} onClick={onAdd}><Plus size={15} />{tr('New shortcut', '新建常用饮品')}</button>}
        {remove && tags?.length > 0 && <button className="text" disabled={busy} onClick={() => { setStatus(''); setEditing(null); setManage(!manage); }}>
          {manage ? tr('Done', '完成') : tr('Manage', '管理')}</button>}
      </div>
    </div>
    {editing ? (
      <div className="sheet stack">
        <ItemInputs item={editing} change={setEditing} />
        <div className="chips">
          <button type="button" disabled={busy} onClick={() => setEditing(null)}>{tr('Cancel', '取消')}</button>
          <button type="button" className="primary" disabled={busy || !editing.name?.trim()} onClick={saveEdit}>{tr('Save shortcut', '保存修改')}</button>
        </div>
      </div>
    ) : (
      <>
        {tags?.length > 0 && <div className={manage ? 'stack' : 'shortcut-list'}>{tags.map(tag => {
          const { kcal, caffeine } = intake(tag);
          const details = [tag.served > 0 ? `+${number(tag.served)} mL` : tr('+1 drink', '+1 杯')];
          if (kcal != null) details.push(tr(`${number(kcal)} kcal`, `${number(kcal)} 千卡`));
          if (caffeine != null) details.push(tr(`${number(caffeine)} mg caffeine`, `咖啡因 ${number(caffeine)} mg`));
          if (manage) {
            return <div key={tag.id} className="shortcut-manage-row row">
              <span className="shortcut-manage-name"><strong>{tag.name}</strong><small>{details.join(' · ')}</small></span>
              <span className="row">
                {update && <button type="button" className="text" disabled={busy} onClick={() => setEditing({ ...tag, consumed: tag.served ?? tag.consumed })}><Pencil size={15} />{tr('Edit', '编辑')}</button>}
                <button type="button" className="text" disabled={busy} onClick={() => removeOne(tag)}><X size={15} />{tr('Remove', '删除')}</button>
              </span>
            </div>;
          }
          return <button key={tag.id} className="vessel-button shortcut-card" title={tag.name} disabled={busy} onClick={() => choose(tag)}>
            <Coffee size={18} />
            <span className="shortcut-copy">
              <strong className="shortcut-name">{tag.name}</strong>
              <small className="shortcut-meta">{details.join(' · ')}</small>
            </span>
            <Plus size={16} />
          </button>;
        })}</div>}
        {manage && onAdd && <button type="button" className="secondary" disabled={busy} onClick={onAdd}><Plus size={16} />{tr('Add shortcut manually', '手动新建常用饮品')}</button>}
      </>
    )}
    {status && <p role="status" className="muted">{status}</p>}
  </section>;
}

export function Drinks({ back, open, ask, sports, water, tags, log, remove, updateTag, addTag }) {
  const { lang, tr } = useI18n();
  return <section className="screen drinks">
    <Top title={tr('Log a drink', '记饮品')} back={back} />
    <div className="columns">
      <button className="primary" onClick={() => open('capture')}><Camera size={20} />{tr('Take photo', '拍饮品')}</button>
      <button className="secondary" onClick={() => open('label')}><ScanLine size={20} />{tr('Scan label', '拍杯贴或标签')}</button>
    </div>
    <AskEntry onClick={ask} capabilities={[
      tr('Log drink', '文字记饮品'),
      tr('Save shortcut', '存常用按钮'),
      tr('Caffeine check', '查品牌咖啡因'),
    ]}>{tr('Describe a drink, save a 1-tap shortcut, or ask about caffeine.', '说说喝了什么、创建常用快捷按钮，或查咖啡因。')}</AskEntry>
    <DrinkShortcuts tags={tags} log={log} remove={remove} update={updateTag} onAdd={addTag} />
    <div className="row drink-links">
      <button className="text" onClick={water}><Droplet size={17} />{tr('Water', '记白水')}</button>
      <button className="text" onClick={() => open('manual')}>{tr('Drink list & manual entry', '饮品库与手动记录')}</button>
    </div>
    <section className="stack sports"><h3>{tr('Training supplements', '训练补给')}</h3>
      <div className="chips">{Object.entries(supplementNames).map(([kind, names]) =>
        <button key={kind} onClick={() => sports(kind)}>{names[lang][0]}</button>)}</div>
    </section>
  </section>;
}

export function PendingDrink({ record, close, confirm, postpone, cancel, remove, ask, reminders }) {
  const { tr } = useI18n();
  const drink = recordItems(record)[0];
  const [whole, setWhole] = useState(drink.served ?? '');
  const [consumed, setConsumed] = useState('');
  const [preset, setPreset] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const full = amount(whole);
  const item = { ...drink, served: full };
  const next = preset != null ? applyPortion(item, { kind: 'fraction', value: preset })
    : applyPortion(item, { kind: 'amount', value: amount(consumed), unit: 'mL' });
  const valid = next && (next.consumed > 0 || next.servingFraction > 0) && (full == null || full > 0 && validAmount(full));
  async function work(action) {
    setBusy(true);
    setError('');
    try { await action(); } catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="screen">
    <Top title={tr('Confirm drink', '确认饮用量')} back={close} />
    <h3>{record.name}</h3><Meta>{record.day} {time(record.created)}</Meta>
    <AskEntry onClick={ask} capabilities={[
      tr('Confirm amount', '确认饮用量'),
      tr('Save shortcut', '存为常用'),
      tr('Caffeine Q&A', '问咖啡因'),
    ]}>{tr('Tell me how much you drank, or save a shortcut.', '说「我喝了半杯」确认份量，或存为常用饮品。')}</AskEntry>
    {drink.served > 0 && <Meta>{tr(`Full cup reference ${number(drink.served)} mL`, `整杯参考容量 ${number(drink.served)} mL`)}</Meta>}
    <div className="chips">
      <button onClick={() => setPreset(0.5)} aria-pressed={preset === 0.5}>{tr('Half cup', '半杯')}</button>
      <button onClick={() => setPreset(1)} aria-pressed={preset === 1}>{tr('Full cup', '全杯')}</button>
    </div>
    <Disclosure title={tr('Enter mL', '按毫升记录')} className="more-options">
      <div className="stack">
        {!drink.served && <Amount label={tr('Full cup volume (optional)', '整杯容量（选填）')} value={whole} onChange={setWhole} />}
        <Amount label={tr('Amount consumed (mL)', '实际饮用量（mL）')} value={preset == null ? consumed : next?.consumed}
          onChange={v => { setPreset(null); setConsumed(v); }} />
      </div>
    </Disclosure>
    {record.remindAt > Date.now() && <Meta>{tr(`Reminder at ${time(record.remindAt)}`, `提醒时间 ${time(record.remindAt)}`)}</Meta>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="stack">
      <button className="primary" disabled={!valid || busy} onClick={() => work(() => confirm({ ...record, pending: false, remindAt: null, items: [next] }))}>{tr('Save drink', '保存饮用量')}</button>
      {reminders && <button className="secondary" disabled={busy} onClick={() => work(postpone)}>{tr('Remind me in 20 min', '20 分钟后提醒')}</button>}
      {record.remindAt && <button className="text" disabled={busy} onClick={() => work(cancel)}>{tr('Cancel reminder', '关闭这条提醒')}</button>}
      <button className="text" disabled={busy} onClick={remove}>{tr('Delete pending drink', '删除待确认饮品')}</button>
    </div>
  </section>;
}

export function WaterLog({ records, settings, config, back, onAdd, onUndo, onEdit, onDrink, onSettings, logDrink, ask }) {
  const { tr } = useI18n();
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
  const [pour, setPour] = useState(null);
  const byDate = records.filter(record => !record.pending && recordItems(record).some(item => item.kind === 'drink' || item.kind === 'water'));
  const latestWater = byDate.find(record => record.kind === 'water');
  const summary = summarize(byDate).fluid;
  const water = waterRange(weight);
  const valid = validAmount(amount(ml)) && Number(ml) > 0;
  async function perform(action) {
    setBusy(true); setError('');
    try { await action(); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  async function addWater(volume, note = '') {
    await perform(async () => {
      await onAdd(volume, note);
      setPour({ id: crypto.randomUUID(), added: volume });
    });
  }
  return <section className="screen">
    <Top title={tr('Water log', '饮水记录')} back={back} />
    <div className="water-summary">
      <Droplet size={36} aria-hidden="true" />
      <strong>{number(summary.value)} mL</strong>
      <Meta>{settings.waterGoal ? tr(`Goal ${number(settings.waterGoal)} mL`, `目标 ${number(settings.waterGoal)} mL`) : tr('Set a water goal', '设置饮水目标')}</Meta>
    </div>
    <WaterBottleProgress volume={summary.value} goal={settings.waterGoal} pour={pour} onSetGoal={() => setMode(mode === 'goal' ? '' : 'goal')} />
    <AskEntry onClick={ask} capabilities={[
      tr('Log water', '一句话记水'),
      tr('Drink shortcut', '存常用饮品'),
      tr('Hydration Q&A', '补水建议'),
    ]}>{tr('Log water by text, save your usual drink, or ask about hydration.', '说说喝了多少水、存常用饮品，或问问今日饮水量。')}</AskEntry>
    <DrinkShortcuts tags={settings.tags} log={logDrink} />
    <div className="water-vessels">
      {[
        [250, tr('Small cup', '小杯'), '250 mL'],
        [500, tr('Large cup', '大杯'), '500 mL'],
        [550, tr('Bottle', '水瓶'), '550 mL'],
        [1500, tr('Large bottle', '大瓶'), '1.5 L'],
      ].map(([volume, name, label]) =>
        <button key={volume} className="vessel-button" disabled={busy} onClick={() => addWater(volume)}>
          <VesselIcon volume={volume} />
          <span><small>{name}</small><strong>+{label}</strong></span>
        </button>)}
    </div>
    {settings.customWater > 0 && <button className="vessel-button vessel-custom" disabled={busy} onClick={() => addWater(settings.customWater)}>
      <Bookmark size={18} aria-hidden="true" />
      <span>{tr('Saved', '常用水量')}</span>
      <strong>+{number(settings.customWater)} mL</strong>
    </button>}
    <div className="chips">
      <button onClick={() => setMode(mode === 'custom' ? '' : 'custom')}>{tr('Custom', '自定')}</button>
      <button onClick={() => setMode(mode === 'photo' ? '' : 'photo')}>{tr('Estimate from photo', '拍照估水量')}</button>
      <button onClick={() => setMode(mode === 'goal' ? '' : 'goal')}>{tr('Goal', '目标')}</button>
      <button onClick={onDrink}>{tr('Coffee & drinks', '咖啡与饮品')}</button>
    </div>
    {latestWater && onUndo && <div className="row">
      <Meta>{tr(`Latest water: ${number(summarize([latestWater]).fluid.value)} mL`, `最近白水：${number(summarize([latestWater]).fluid.value)} mL`)}</Meta>
      <button className="text" disabled={busy} onClick={() => perform(async () => { setPour(null); await onUndo(latestWater); })}>{tr('Undo', '撤销')}</button>
    </div>}
    {mode === 'goal' && <div className="sheet stack">
      <Amount label={tr('Body weight (kg)', '体重 (kg)')} value={weight} onChange={setWeight} max={500} />
      {water && <><Meta>{tr(`Most adults get roughly ${water.low}-${water.high} mL/day from drinks; actual needs vary with activity.`, `一般成人从饮品获得约 ${water.low}–${water.high} mL／天，实际需求随活动等情况改变。`)}</Meta>
        <button className="text" onClick={() => setGoal(water.goal)}>{tr(`Use reference ${water.goal} mL`, `使用参考值 ${water.goal} mL`)}</button></>}
      <Amount label={tr('Water goal (mL)', '饮水目标 (mL)')} value={goal} onChange={setGoal} />
      <button className="primary" disabled={busy} onClick={() => perform(async () => {
        await onSettings({ ...settings, weight: amount(weight), waterGoal: amount(goal) }); setMode('');
      })}>{tr('Save goal', '保存目标')}</button>
    </div>}
    {mode === 'photo' && <div className="sheet stack">
      <Capture mode="label" more={1} photos={photos} onChange={setPhotos} />
      <label>{tr('Note', '说明')}<textarea value={memo} maxLength={600} onChange={e => setMemo(e.target.value)} placeholder={tr('e.g., bottle says 500 mL', '例如，瓶身标注 500 mL')} /></label>
      <button className="secondary ai-inline-btn" disabled={busy || !config.ai || !photos.length} onClick={() => perform(async () => {
        const result = await api('/estimate', { method: 'POST', body: { kind: 'drink', source: 'photo',
          photos: [photos[0].data], note: `Estimate only the actual water volume shown, leaving unknown values null. ${memo}` } });
        const volume = result.items[0]?.served;
        if (!volume) throw new Error(tr('Could not estimate volume. Enter mL manually.', '无法估出容量。请手动确认毫升数。'));
        setEstimate(volume); setMl(volume);
      })}><Sparkles size={17} aria-hidden="true" />{tr('Send photo to estimate', '发送照片并估算')}</button>
      {estimate != null && <Meta>{tr(`Estimated ${number(estimate)} mL. Confirm before adding.`, `估算 ${number(estimate)} mL，请核对后添加。`)}</Meta>}
    </div>}
    {['custom', 'photo'].includes(mode) && <div className="stack">
      <Amount label={tr('Confirm volume (mL)', '确认水量 (mL)')} value={ml} onChange={setMl} />
      {mode === 'custom' && <label className="check"><input type="checkbox" checked={savedShortcut} onChange={e => setSavedShortcut(e.target.checked)} />{tr('Save as quick amount', '设为常用水量')}</label>}
      <button className="primary" disabled={!valid || busy} onClick={() => perform(async () => {
        const added = Number(ml);
        await onAdd(added, mode === 'photo' ? memo : '');
        setPour({ id: crypto.randomUUID(), added });
        if (savedShortcut && mode === 'custom') await onSettings({ ...settings, customWater: added });
        setMl(''); setEstimate(null); setSavedShortcut(false); setMode('');
      })}>{tr('Add', '添加')}</button>
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
    <h3>{tr('Fluid log', '当天饮水明细')}</h3>
    {byDate.map(record => <button key={record.id} className="secondary row" onClick={() => onEdit(record)}>
      <span>{time(record.created)} · {record.name}</span><span>{number(summarize([record]).fluid.value)} mL</span>
    </button>)}
  </section>;
}

export function Supplement({ config, ask, kind, preset, back, save, remember }) {
  const { lang, tr } = useI18n();
  const [name, unit] = supplementNames[kind][lang];
  const [productName, setProductName] = useState(preset?.name ?? '');
  const [label, setLabel] = useState(preset?.label ?? null);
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
      const recipe = { name: productName.trim(), grams, values, label };
      const item = supplementItem(kind, Number(count), lang, recipe);
      if (favorite) await remember(recipe);
      await save(item);
    } catch { setError(tr('Could not save entry. Try again.', '记录未能保存，请重试。')); }
    finally { setBusy(false); }
  }
  return <section className="screen">
    <Top title={name} back={back} />
    <AskEntry onClick={ask} capabilities={[
      tr('Log servings', '一句话记份数'),
      tr('Training timing', '训练搭配'),
      tr('Nutrition Q&A', '配方答疑'),
    ]}>{tr(`Log servings of ${name} or ask how to pair with training.`, `说说用了几份${name}，或聊聊和力量训练的搭配。`)}</AskEntry>
    <div className="chips">{[0.5, 1, 1.5, 2].map(n => <button key={n} aria-pressed={Number(count) === n} onClick={() => setCount(n)}>{n} {unit}</button>)}</div>
    <Amount label={tr(`Amount (${unit})`, `食用了多少${unit}`)} value={count} onChange={setCount} max={100} />
    {!preset && <Meta>{tr('Add the label to include nutrients. You can also save just the serving count.', '有包装就按标签换算，也可以先记份数。')}</Meta>}
    <Disclosure title={tr('Recipe & nutrition label', '配方和营养标签')} className="more-options">
    <div className="stack"><label>{tr('Product name', '产品名称')}<input maxLength={100} value={productName} onChange={e => setProductName(e.target.value)} /></label>
    <Amount label={tr(`Weight per ${unit} (g)`, `每${unit}重量 (g)`)} value={grams} onChange={setGrams} />
    <button className="secondary" onClick={() => setLabelOpen(!labelOpen)}>{tr('Scan or enter nutrition label', '拍营养表或填标签')}</button>
    {labelOpen && <LabelEditor initial={label} allowAI={config.ai && kind !== 'creatine'} onUse={next => { setLabel(next); setLabelOpen(false); }} />}
    {label?.basis === 'g' && <button className="text" disabled={!Number(grams)} onClick={() => setValues(Object.fromEntries(
      useful.filter(key => validAmount(label.values[key])).map(key => [key, label.values[key] * Number(grams) / 100]),
    ))}>{tr(`Calculate per ${unit} from label`, `按标签换算每${unit}含量`)}</button>}
    <div className="columns">{fields.filter(([key]) => useful.includes(key)).map(([key]) =>
      <Amount key={key} label={tr(`${nutrientLabel(key, lang)} per ${unit} (${nutrientUnit(key, lang)})`, `每${unit}${nutrientLabel(key, lang)} (${nutrientUnit(key, lang)})`)} value={values[key]} onChange={v => setValues({ ...values, [key]: v })} />)}</div>
    <label className="check"><input type="checkbox" checked={favorite} onChange={e => setFavorite(e.target.checked)} />{tr('Save as preset', '记为常用配方')}</label></div></Disclosure>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="primary" disabled={busy || !validAmount(amount(count)) || Number(count) <= 0 || Number(count) > 100} onClick={submit}>{tr('Save', '保存')}</button>
  </section>;
}

export function Skills({ custom, save, close }) {
  const { lang, tr } = useI18n();
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  async function inspect(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      if (file.size > 20_000) throw new Error(tr('Skill file is too large.', '技能文件太大。'));
      setDraft(parseSkill(JSON.parse(await file.text())));
    } catch (issue) { setError(issue instanceof SyntaxError ? tr('Skill file must be valid JSON.', '技能文件需要使用 JSON 格式。') : issue.message); }
  }
  return <section className="screen">
    <Top title={tr('Skill library', '技能库')} back={close} />
    {builtInSkills.map(raw => {
      const skill = localizeSkill(raw, lang);
      return <div className="record-edit-row" key={skill.id}><strong>{skill.name}</strong><Meta>{skill.purpose}</Meta></div>;
    })}
    {custom.map(skill => <div className="record-edit-row row" key={skill.id}><span>{skill.name}</span><button className="text" onClick={() => save(custom.filter(s => s.id !== skill.id))}>{tr('Remove', '移除技能')}</button></div>)}
    <label className="secondary file">{tr('Import JSON skill', '导入 JSON 技能')}<input type="file" accept=".json,application/json" onChange={inspect} /></label>
    {draft && <div className="sheet stack"><h3>{draft.name}</h3><p>{draft.purpose}</p><p>{draft.instruction}</p>
      <button className="primary" onClick={async () => {
        if (builtInSkills.some(skill => skill.id === draft.id)) { setError(tr('This ID is reserved for a built-in skill.', '这个 ID 已用于内置技能。')); return; }
        try { await save([...custom.filter(skill => skill.id !== draft.id), draft]); setDraft(null); }
        catch (issue) { setError(issue.message); }
      }}>{tr('Install skill', '确认安装')}</button></div>}
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}
