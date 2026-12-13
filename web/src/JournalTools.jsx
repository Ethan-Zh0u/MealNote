import React, { useState } from 'react';
import { Camera, ChevronRight, Coffee, Droplet, Plus, ScanLine } from 'lucide-react';
import { localizeSkill, useI18n } from './i18n.js';
import { applyPortion, supplementItem, supplementNames } from '../shared/journal-context.js';
import { AmountOnlyLog, SupplementRecipe } from './SupplementRecipe.jsx';
import { useLogReceipt } from './useLogReceipt.jsx';
import { hasRecipeData, readyRecipe, recipeFromItem, recipesFor, supplementKinds } from '../shared/supplements.js';
import { validPreviewItem } from '../shared/conversation.js';
import { canSaveDrink, hasIntake } from '../shared/entry-input.js';
import { MacroStrip } from './MealProposal.jsx';
import { amount, intake, recordItems, validAmount } from '../shared/nutrition.js';
import { parseSkill } from '../shared/skills.js';
import audit from '../shared/portion-audit.json';
import recipe from '../shared/recipe-question.json';
import { Amount, AskEntry, Disclosure, Meta, number, Top, time } from './ui.jsx';

export const builtInSkills = [audit, recipe].map(parseSkill);

function ShortcutSummary({ tag, add }) {
  const { tr } = useI18n();
  const { kcal, caffeine } = intake(tag);
  const details = [tag.served > 0 ? (add ? '+' : '') + number(tag.served) + ' mL'
    : add ? tr('+1 drink', '+1 杯') : tr('Cup size needed', '待填容量')];
  if (kcal != null) details.push(tr(`${number(kcal)} kcal`, `${number(kcal)} 千卡`));
  if (caffeine != null) details.push(tr(`${number(caffeine)} mg caffeine`, `咖啡因 ${number(caffeine)} mg`));
  return <span className="shortcut-copy">
    <strong className="shortcut-name">{tag.name}</strong>
    <small className="shortcut-meta">{details.join(' · ')}</small>
  </span>;
}

export function DrinkLibrary({ tags, edit, add, back }) {
  const { tr } = useI18n();
  const [status, setStatus] = useState('');
  return <section className="screen shortcuts">
    <Top title={tr('My drinks', '常用饮品')} back={back}
      action={<button type="button" className="text" onClick={() => add(setStatus)}><Plus size={15} />{tr('New', '新建')}</button>} />
    {status && <p className="feedback" role="status">{status}</p>}
    {!tags.length && <Meta>{tr('Add a drink to log it in one tap.', '新建常用饮品后，点一下就能记录。')}</Meta>}
    <div className="settings-list">
      {tags.map(tag => <button className="setting" type="button" key={tag.id} onClick={() => edit(tag, setStatus)}>
        <ShortcutSummary tag={tag} /><ChevronRight size={17} />
      </button>)}
    </div>
  </section>;
}

export function DrinkShortcuts({ tags, log, onManage, onAdd, records, undo }) {
  const { tr } = useI18n();
  const [all, setAll] = useState(false);
  const { busy, setBusy, setStatus, receipt } = useLogReceipt(records, undo);
  if (!tags?.length && !onAdd) return null;
  async function choose(tag) {
    if (busy) return;
    if (!canSaveDrink(tag)) {
      setStatus(tr('Open Manage in Drinks to complete this shortcut.', '请前往饮品页的「管理」补全这个标签。')); return;
    }
    setBusy(true);
    setStatus('');
    try {
      const entry = await log(tag);
      setStatus(tr(`Logged one ${tag.name}.`, `已记录一杯${tag.name}。`), entry);
    } catch (issue) { setStatus(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="stack shortcuts">
    <div className="row">{!!tags?.length && <h2>{tr('My drinks', '常用饮品')}</h2>}
      <div className="row">
        {onAdd && <button className="text" disabled={busy} onClick={() => onAdd(setStatus)}><Plus size={15} />{tags?.length ? tr('New', '新建') : tr('New shortcut', '新建常用饮品')}</button>}
        {onManage && tags?.length > 0 && <button className="text" disabled={busy} onClick={onManage}>{tr('Manage', '管理')}</button>}
      </div>
    </div>
    {tags?.length > 0 && <div className="shortcut-list">{(all ? tags : tags.slice(0, 3)).map(tag =>
      <button key={tag.id} className="vessel-button shortcut-card" title={tag.name} disabled={busy} onClick={() => choose(tag)}>
        <Coffee size={18} /><ShortcutSummary tag={tag} add /><Plus size={16} />
      </button>)}
    </div>}
    {receipt}
    {tags?.length > 3 && <button type="button" className="text" aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? tr('Show less', '收起') : tr('All my drinks', '全部常用饮品') + ' (' + tags.length + ')'}
    </button>}
  </section>;
}

export function DrinkSources({ open, ask, water, localOnly }) {
  const { tr } = useI18n();
  return <>
    <AskEntry onClick={ask}>{localOnly ? tr('Log a drink or check caffeine.', '记饮品或查咖啡因。')
      : tr('Log a drink, save a shortcut or check caffeine.', '说说喝了什么，建标签或查咖啡因。')}</AskEntry>
    <div className="entry-methods">
      <button onClick={() => open('capture', 'drink')}><Camera />{tr('Take photo', '拍饮品')}</button>
      <button onClick={() => open('label', 'drink')}><ScanLine />{tr('Scan label', '拍杯贴或标签')}</button>
      <button onClick={water}><Droplet />{tr('Water', '记白水')}</button>
    </div>
  </>;
}

export function SupplementShelf({ day, settings, open, back, ask, localOnly }) {
  const { lang, tr } = useI18n();
  const saved = supplementKinds.flatMap(kind => recipesFor(settings, kind).map(recipe => ({ kind, recipe })))
    .sort((a, b) => (b.recipe.updatedAt ?? 0) - (a.recipe.updatedAt ?? 0));
  return <section className="screen supplement-shelf">
    <Top title={tr('Supplements', '记补剂')} day={day} back={back} />
    <AskEntry onClick={ask}>{localOnly ? tr('Use a saved recipe or check your totals.', '用常用配方记录，或查当天营养。')
      : tr('Save a recipe by brand and flavor.', '说出品牌和口味，建常用配方。')}</AskEntry>
    {saved.length > 0 && <div className="recipe-shelf">
      <h2>{tr('My recipes', '我的配方')}</h2>
      {saved.map(({ kind, recipe }) => {
        const item = supplementItem(kind, 1, lang, recipe);
        const values = intake(item);
        const category = supplementNames[kind][lang][0];
        const details = item.name === category ? [] : [category];
        if (item.gramsPerUnit) details.push(number(item.gramsPerUnit) + ' g/' + item.unit);
        if (values.kcal != null) details.push(number(values.kcal) + tr(' kcal', ' 千卡'));
        if (values.protein > 0) details.push(tr('Protein ', '蛋白质 ') + number(values.protein) + ' g');
        return <button key={recipe.id} className="recipe-choice" onClick={() => open(kind, recipe.id)}>
          <span><strong>{item.name}</strong><small>{details.join(' · ')}</small></span>
          {(recipe.draft || !readyRecipe(item)) && <em>{tr('Draft', '草稿')}</em>}<ChevronRight size={17} />
        </button>;
      })}
    </div>}
    <section className="stack">
      <h2>{saved.length ? tr('New supplement', '添加新补剂') : tr('Choose a supplement', '选择补剂')}</h2>
      <div className="supplement-types">
        {supplementKinds.map(kind => <button key={kind} onClick={() => open(kind)}>
          {supplementNames[kind][lang][0]}<ChevronRight size={17} /></button>)}
      </div>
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
  const fullKnown = validAmount(full) && full > 0 && full <= 5000;
  const actual = preset == null ? amount(consumed) : fullKnown ? full * preset : null;
  const withinCup = full == null || fullKnown && actual <= full;
  const item = { ...drink, served:full, portionSize:undefined };
  const next = applyPortion(item, { kind:'amount', unit:'mL', value:actual });
  const valid = next && withinCup && hasIntake(next);
  const size = <Amount name="cupVolume" label={tr('Full cup volume (mL)', '整杯容量 (mL)')} value={whole} max={5000}
    disabled={busy} onChange={v => { setWhole(v); setError(''); }} />;
  async function work(action) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); } catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="screen">
    <Top title={tr('Confirm drink', '确认饮用量')} back={close} backDisabled={busy} />
    <header className="detail-head"><h2>{record.name}</h2><Meta>{record.day} · {time(record)}</Meta></header>
    <div className="sheet stack">
      {!(drink.served > 0) && size}
      <Amount name="drank" label={tr('Amount consumed (mL)', '实际喝了 (mL)')} value={preset == null ? consumed : actual}
        max={fullKnown ? full : 5000} disabled={busy} onChange={v => { setPreset(null); setConsumed(v); setError(''); }} />
      {fullKnown && <div className="segments">
        <button disabled={busy} onClick={() => setPreset(0.5)} aria-pressed={preset === 0.5}>{tr('Half cup', '半杯')}</button>
        <button disabled={busy} onClick={() => setPreset(1)} aria-pressed={preset === 1}>{tr('Full cup', '全杯')}</button>
      </div>}
      {drink.served > 0 && <Disclosure title={tr('Cup size', '整杯容量') + (fullKnown ? ' · ' + number(full) + ' mL' : '')}
        className="size-setting">{size}</Disclosure>}
      {!withinCup && <Meta>{tr('Check the cup size or the amount you drank.', '实际饮用量不能超过整杯容量，可以先调整容量。')}</Meta>}
      {valid && <div aria-live="polite"><MacroStrip item={next} /></div>}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" disabled={!valid || busy} onClick={() => work(() => confirm({
        ...record, revision:crypto.randomUUID(), pending:false, remindAt:null, items:[next],
      }))}>{tr('Save drink', '保存饮用量')}</button>
    </div>
    <AskEntry onClick={ask} disabled={busy}>{tr('Say “I drank half” or save a shortcut.', '说「我喝了半杯」，或存为常用饮品。')}</AskEntry>
    {record.remindAt > Date.now() && <Meta>{tr(`Reminder at ${time(record.remindAt)}`, `提醒时间 ${time(record.remindAt)}`)}</Meta>}
    <div className="stack">
      {reminders && <button className="secondary" disabled={busy} onClick={() => work(postpone)}>{tr('Remind me in 20 min', '20 分钟后提醒')}</button>}
      {record.remindAt && <button className="text" disabled={busy} onClick={() => work(cancel)}>{tr('Cancel reminder', '关闭这条提醒')}</button>}
      <button className="text" disabled={busy} onClick={() => work(remove)}>{tr('Delete pending drink', '删除待确认饮品')}</button>
    </div>
  </section>;
}

export function Supplement({ day, config, ask, kind, recipes, preferredId, back, save, remember }) {
  const { lang, tr } = useI18n();
  const make = recipe => supplementItem(kind, 1, lang, recipe);
  const [original, setOriginal] = useState(() => recipes.find(r => r.id === preferredId));
  const [item, setItem] = useState(() => make(original));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [beforeEdit, setBeforeEdit] = useState(null);
  const recipeItem = { ...item, consumed: 1 };
  const ready = readyRecipe(recipeItem);
  const [hasSavedRecipe, setHasSavedRecipe] = useState(!!item.recipeId && ready);
  const valid = validPreviewItem(item);
  const filled = hasRecipeData(item);
  async function run(action) {
    if (busy) return;
    setBusy(true); setStatus('');
    try { await action(); }
    catch (error) { setStatus(error.message); }
    finally { setBusy(false); }
  }
  const usingSaved = hasSavedRecipe && !beforeEdit;
  function cancelEdit() {
    setItem(beforeEdit);
    setBeforeEdit(null);
    setStatus('');
  }
  async function saveRecipe() {
    const recipe = { ...recipeFromItem(item), id: item.recipeId ?? crypto.randomUUID(), draft: !ready };
    const saved = await remember(recipe, original);
    setOriginal(saved ?? recipe);
    setItem({ ...item, recipeId: recipe.id });
    setHasSavedRecipe(ready);
    setBeforeEdit(null);
    setStatus(tr('Saved without logging intake.', '已保存配方，未计入日记。'));
  }
  return <section className="screen stack">
    <Top title={beforeEdit ? tr('Edit recipe', '编辑配方') : tr('Log supplement', '记补剂')} day={!beforeEdit && day}
      back={beforeEdit ? cancelEdit : back} backText={beforeEdit ? tr('Cancel', '取消') : undefined} backDisabled={busy} />
    {!beforeEdit && !usingSaved && config.questions && <AskEntry onClick={ask} disabled={busy}>
      {tr('Give me the brand and flavor to look up.', '说出品牌和口味，我来查配方。')}
    </AskEntry>}
    <SupplementRecipe key={item.id + (beforeEdit ? '-edit' : '')} item={beforeEdit ? recipeItem : item} disabled={busy}
      change={next => { setStatus(''); setItem(beforeEdit ? { ...next, consumed: item.consumed } : next); }} ai={config.ai} log={!beforeEdit}
      onEdit={usingSaved ? () => { setBeforeEdit(item); setStatus(''); } : undefined} />
    {status && <p role="status">{status}</p>}
    {filled && !usingSaved && <button className={beforeEdit ? 'primary' : ready ? 'secondary' : 'text recipe-draft'}
      disabled={busy || !validPreviewItem(recipeItem) || (beforeEdit && !ready)} onClick={() => run(saveRecipe)}>
      {beforeEdit ? tr('Save changes', '保存修改') : ready ? tr('Save recipe only', '只保存常用配方') : tr('Save recipe draft', '存为配方草稿')}
    </button>}
    {!beforeEdit && (ready ? <button className="primary" disabled={busy || !valid} onClick={() => run(() => save(item))}>
      {tr('Log this intake', '记录本次摄入')}
    </button> : <AmountOnlyLog disabled={busy || !valid} onLog={() => run(() => save(item))} />)}
    {item.recipeId && !usingSaved && <button className="text" disabled={busy} onClick={() => run(async () => {
      if (!window.confirm(tr('Remove this recipe? Existing entries stay unchanged.', '删除此配方？已有日记会保留。'))) return;
      await remember({ id: item.recipeId, deleted: true }, original); back();
    })}>{tr('Remove recipe', '删除配方')}</button>}
  </section>;
}

export function Skills({ custom, save, close }) {
  const { lang, tr } = useI18n();
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const replaced = draft && custom.find(skill => skill.id === draft.id);
  async function inspect(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file || busy) return;
    setError('');
    setDraft(null);
    setBusy(true);
    try {
      if (file.size > 20_000) throw new Error(tr('Choose a JSON file under 20 KB.', '请选择不超过 20 KB 的 JSON 文件。'));
      const skill = parseSkill(JSON.parse(await file.text()));
      if (builtInSkills.some(item => item.id === skill.id)) throw new Error(tr('This ID is reserved for a built-in skill.', '这个 ID 已用于内置技能。'));
      setDraft(skill);
    } catch (issue) {
      const reason = {
        'Invalid skill file format.': tr('Check the skill ID, version, name, instructions and fields.', '请检查技能 ID、版本、名称、指令和字段。'),
        'Invalid skill form field format.': tr('Check the field IDs and labels.', '请检查表单字段的 ID 和名称。'),
        'Duplicate field IDs in skill form.': tr('Each field needs a different ID.', '表单中的字段 ID 不能重复。'),
      }[issue.message];
      setError(issue instanceof SyntaxError ? tr('Skill file must be valid JSON.', '技能文件需要使用 JSON 格式。') : reason ?? issue.message);
    } finally { setBusy(false); }
  }
  async function change(before, next) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await save(before, next); setDraft(null); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="screen">
    <Top title={tr('Skill library', '技能库')} back={close} backDisabled={busy} />
    <Meta>{tr('To run a skill, open an entry and expand “History and meal tools”.', '要使用技能，请打开一条记录，展开「修改历史与餐食工具」。')}</Meta>
    <div className="skill-list">
      {[...builtInSkills, ...custom].map(raw => {
        const skill = localizeSkill(raw, lang);
        return <div className="skill-item" key={skill.id}>
          <div><strong>{skill.name}</strong>{skill.purpose && <Meta>{skill.purpose}</Meta>}</div>
          {custom.includes(raw) && <button className="text" type="button" disabled={busy || !!draft} onClick={() => {
            if (window.confirm(tr(`Remove “${skill.name}” from your library?`, `确定移除「${skill.name}」？`))) void change(raw, null);
          }}>{tr('Remove', '移除技能')}</button>}
        </div>;
      })}
    </div>
    <label className="secondary file">{tr('Import JSON skill', '导入 JSON 技能')}<input type="file" disabled={busy} accept=".json,application/json" onChange={inspect} /></label>
    {draft && <div className="sheet stack skill-draft">
      <h2>{draft.name}</h2>{draft.purpose && <Meta>{draft.purpose}</Meta>}<p className="note">{draft.instruction}</p>
      {draft.fields.length > 0 && <Meta>{tr('Fields', '需要填写')} · {draft.fields.map(field => field.label).join(lang === 'zh' ? '、' : ', ')}</Meta>}
      {replaced && <p>{tr(`This will replace “${replaced.name}”.`, `将替换已安装的「${replaced.name}」。`)}</p>}
      <div className="row">
        <button type="button" className="text" disabled={busy} onClick={() => { setDraft(null); setError(''); }}>{tr('Cancel', '取消')}</button>
        <button type="button" className="primary" disabled={busy} onClick={() => change(replaced, draft)}>
          {replaced ? tr('Replace skill', '确认替换') : tr('Install skill', '确认安装')}
        </button>
      </div>
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}
