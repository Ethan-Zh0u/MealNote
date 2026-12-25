import React, { useEffect, useState } from 'react';
import { Check, Sparkles, Trash2 } from 'lucide-react';
import { LogIcon } from './LogIcon.jsx';
import { amountUnit, recordItems, summarize } from '../shared/nutrition.js';
import { canSaveDrink, canSaveMealPreset, hasIntake } from '../shared/entry-input.js';
import { alternativeFor } from '../shared/record-sync.js';
import { PortionFields } from './ItemInputs.jsx';
import { entryIssue, MealRow } from './MealRow.jsx';
import { MacroStrip, tierBadge } from './MealProposal.jsx';
import { localizeSkill, nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { recordPhotos } from './local.js';
import { AskEntry, Disclosure, MealPhotos, Meta, number, portionText, PortionRuler, Sources, SupplementAmounts, time, Top } from './ui.jsx';

function ItemReading({ item, hideEnergy }) {
  const { tr } = useI18n();
  const unit = amountUnit(item);
  const whole = item.portionSize ?? item.served;
  const source = tierBadge(item, tr);
  const showRuler = item.kind !== 'supplement' && whole > 0 && item.consumed != null && item.consumed < whole;
  return <>
    {showRuler && <PortionRuler served={whole} original={item.original?.served} consumed={item.consumed} unit={unit} />}
    {item.kind === 'supplement' ? <SupplementAmounts item={item} /> : <MacroStrip item={item} hideEnergy={hideEnergy} />}
    {item.referenceRecipe && <Meta>{tr('Usual order', '常用点单')} · {item.referenceRecipe}</Meta>}
    {item.label && <Meta>{(item.source === 'reference' && item.sources?.length
      ? tr('Published data · per 100 ', '公开资料 · 每 100 ') : tr('Package label · per 100 ', '包装标签 · 每 100 ')) + item.label.basis}</Meta>}
    {item.fallbackLabel ? <Meta>{tr('Estimated from ', '同类估算 · ') + item.fallbackLabel}</Meta>
      : item.label && item.referenceFields?.length > 0 ? <Meta>{tr('Includes category estimates.', '部分营养值为同类估算。')}</Meta>
        : !item.label && source && <Meta>{source}</Meta>}
    {item.estimatedWeight && <Meta>{tr('Estimated weight per ' + unit, '每' + unit + '重量为估算值')}</Meta>}
    {item.sources?.length > 0 && <Disclosure title={tr('Sources', '查看数据来源')}><Sources links={item.sources} /></Disclosure>}
  </>;
}

function MealTotals({ summary }) {
  const { lang } = useI18n();
  const keys = ['protein', 'carbs', 'fat'].filter(key => summary[key].known);
  if (!keys.length) return null;
  return <dl className="detail-macros">
    {keys.map(key => <div key={key} data-macro={key}><dt>{nutrientLabel(key, lang)}</dt>
      <dd>{number(summary[key].value)} {nutrientUnit(key, lang)}{summary[key].known < summary[key].total && '*'}</dd>
    </div>)}
  </dl>;
}

export function EntryDetails({ record, close, edit, ask, remove, onSaveUsual, skills, onEdit, ai, questions }) {
  const { lang, tr } = useI18n();
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [savedRevision, setSavedRevision] = useState(null);
  const [usualNotice, setUsualNotice] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!savedRevision) return;
    const timer = setTimeout(() => setSavedRevision(null), 4000);
    return () => clearTimeout(timer);
  }, [savedRevision]);
  const items = recordItems(record);
  const conflicted = items.find(item => alternativeFor(record, item));
  const multi = items.length > 1;
  const changedElsewhere = editing && (editing.source.revision !== record.revision ||
    editing.source.updatedAt !== record.updatedAt);
  const changes = [...(editing?.changes.values() ?? [])];
  const unfinished = changes.find(item => !hasIntake(item));
  const valid = !changedElsewhere && !unfinished;
  const draftItems = items.map(item => editing?.changes.get(item.id) ?? item);
  const summary = summarize([{ items: draftItems }]);
  const total = summary.kcal;
  const drink = record.kind === 'drink';
  const supplement = record.kind === 'supplement';
  const title = drink ? tr('Drink details', '饮品详情') : supplement ? tr('Supplement details', '补剂详情') : tr('Meal details', '餐食详情');
  const canSaveUsual = !!onSaveUsual && !record.pending && record.kind !== 'water' && !supplement &&
    (items.length === 1 && items[0].kind === 'drink' ? canSaveDrink(items[0]) : canSaveMealPreset(items));
  const availableSkills = skills.filter(raw => questions || record.conversation?.some(turn => turn.task === raw.id));
  const hasHistory = items.some(item => item.original) ||
    (record.portionHistory ?? []).length > 0 ||
    (record.conversation ?? []).some(turn => turn.saved) ||
    availableSkills.length > 0;

  const change = item => {
    setEditing(active => ({ ...active, changes: new Map(active.changes).set(item.id, item) }));
    setError('');
  };
  function openItem(item) {
    setSavedRevision(null); setError(''); setUsualNotice('');
    setEditing(current => current?.selected === item.id && !current.changes.size ? null : ({
      source: current?.source ?? record,
      changes: current?.changes ?? new Map(),
      selected: current?.selected === item.id ? null : item.id,
    }));
  }
  const cancel = () => { setEditing(null); setError(''); };
  async function deleteRecord() {
    if (busy) return;
    setBusy(true); setError(''); setSavedRevision(null); setUsualNotice('');
    try { await remove(); }
    catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  async function saveAsUsual() {
    if (busy || !canSaveUsual) return;
    setBusy(true); setError(''); setUsualNotice('');
    try {
      await onSaveUsual(record);
      setUsualNotice(tr('Saved to My usuals.', '已存入「我的常用」。'));
    } catch (issue) {
      setError(issue.message || tr('Could not save usual. Try again.', '未能存入常用，请重试。'));
    } finally { setBusy(false); }
  }
  async function save() {
    if (!valid || busy || !changes.length) return;
    setBusy(true); setError('');
    try {
      const updates = changes.map(item => ({ ...item, name: item.name.trim() }));
      const saved = await onEdit(editing.source, updates);
      setSavedRevision(saved.revision);
      setEditing(null);
    } catch (issue) {
      setError(issue.message || tr('Couldn’t save changes. Try again.', '修改未保存，请重试。'));
    } finally { setBusy(false); }
  }
  function back() {
    if (!editing) return close();
    if (!changes.length || window.confirm(tr('Discard unsaved changes?', '放弃未保存的修改？'))) cancel();
  }
  return <section className="screen conversation entry-details" aria-busy={busy}>
    <Top title={title} back={back} backDisabled={busy}
      action={!editing && <button className="text" onClick={edit} disabled={busy}>{tr('Edit', '编辑')}</button>} />
    <div className="sheet detail-summary-card">
      <header className="detail-head">
        <h2 className="detail-name">{record.name}</h2>
        <Meta>{record.day} · {time(record)}</Meta>
        {!editing && <MealPhotos photos={recordPhotos(record)} name={record.name} disabled={busy} />}
      </header>
      <div className="detail-energy" aria-live="polite">
        {(editing || total.known < total.total) && <Meta>{editing ? tr('New total', '修改后合计') : tr('Known calories', '已知热量')}</Meta>}
        <div className="energy-figure">
          <strong className={total.known && valid ? undefined : 'is-empty'}>{total.known && valid ? number(total.value) : '—'}</strong>
          <span>{nutrientUnit('kcal', lang)}</span>
        </div>
        {multi && valid && <MealTotals summary={summary} />}
        {multi && ['protein', 'carbs', 'fat'].some(key => summary[key].known && summary[key].known < summary[key].total) &&
          <Meta>{tr('* Only known values are included.', '* 仅合计已知数值。')}</Meta>}
      </div>
    </div>
    <div className="sheet detail-items">
      <div className="meal-list-note">
        <small>{multi ? tr('Items', '餐食明细') : tr('Portion', '本次份量')}</small>
        {(!editing || multi) && <small>{editing ? tr('Tap another item to switch', '点选可切换') : tr('Tap to edit portions', '点选可改份量')}</small>}
      </div>
      {draftItems.map(item => {
        const focused = item.id === editing?.selected;
        return <section key={item.id} className="detail-item">
          <MealRow item={item} active={focused} onClick={() => openItem(item)} disabled={busy || !!changedElsewhere}
            issue={editing?.changes.has(item.id) && !hasIntake(item) && entryIssue(item, tr)} showEnergy={multi} />
          {focused ? <fieldset className="detail-adjust stack" disabled={busy || changedElsewhere}>
            <PortionFields item={item} change={change} ai={ai} />
            {valid && !multi && (item.kind === 'supplement'
              ? <SupplementAmounts item={item} /> : <MacroStrip item={item} hideEnergy />)}
          </fieldset> : !multi && <ItemReading item={item} hideEnergy />}
        </section>;
      })}
    </div>
    {record.note && <p className="note">{record.note}</p>}
    <div className="detail-secondary" data-dimmed={editing ? 'true' : undefined}>
      {!editing && usualNotice && <p role="status" className="feedback"><Check size={15} /> {usualNotice}</p>}
      {!editing && error && <p role="alert" className="error">{error}</p>}
      <div className="row detail-actions-bar">
        {canSaveUsual && <button type="button" className="secondary" disabled={busy || !!editing} onClick={saveAsUsual}>
          <LogIcon icon="usuals" size={17} />{tr('Save as usual', '存为常用')}
        </button>}
        <button type="button" className="text danger-action" onClick={deleteRecord} disabled={busy || !!editing}>
          <Trash2 size={16} />{tr('Delete entry', '删除记录')}
        </button>
      </div>
      <div className="detail-more">
        {multi && <Disclosure title={tr('Item nutrition & sources', '查看各项营养与来源')}>
          {items.map(item => <div className="item-reading" key={item.id}>
            <h3>{item.name} · {portionText(item)}</h3><ItemReading item={item} />
          </div>)}
        </Disclosure>}
        {hasHistory && <Disclosure title={tr('History and meal tools', '修改历史与餐食工具')}>
          {items.filter(item => item.original).map(item => <p key={item.id}>{tr('Original estimate ', '原始估算 ') + item.original.name} · {number(item.original.served)} {amountUnit(item)}</p>)}
          {(record.portionHistory ?? []).map((update, i) => <p key={i}>{time(update.when)} · {update.name} · {portionText({ ...update, consumed: update.amount })}</p>)}
          {(record.conversation ?? []).filter(turn => turn.saved).map(turn => <p key={turn.id}>{turn.answer}</p>)}
          {!questions && <Meta>{tr('Skills are unavailable. You can still read previous answers.', '技能暂不可用，已有回答仍可查看。')}</Meta>}
          <div className="chips">{availableSkills.map(raw => {
            const skill = localizeSkill(raw, lang);
            return <button className="skill-chip" key={skill.id} disabled={busy || !!editing} onClick={() => ask(raw)}><Sparkles size={14} aria-hidden="true" />{skill.name}</button>;
          })}</div>
        </Disclosure>}
      </div>
    </div>
    <div className="chat-composer">
      {savedRevision && savedRevision === record.revision && <p role="status" className="feedback">
        <Check size={16} aria-hidden="true" />{tr('Changes saved.', '修改已保存。')}
      </p>}
      {editing ? <>
        {changedElsewhere ? <p className="error" role="alert">{tr('This entry changed. Cancel to check the latest version.', '这笔记录有更新，取消后可查看最新内容。')}</p>
          : unfinished && <Meta>{multi && unfinished.name.trim() && unfinished.name + ' · '}{entryIssue(unfinished, tr)}</Meta>}
        {error && <p role="alert" className="error">{error}</p>}
        <div className="columns">
          <button className="secondary" disabled={busy} onClick={cancel}>{tr('Cancel', '取消')}</button>
          <button className="primary" disabled={!valid || busy || !changes.length} onClick={save}><Check size={16} />{tr('Save changes', '保存修改')}</button>
        </div>
      </> : <AskEntry onClick={() => ask()} disabled={busy}>{conflicted
        ? tr('Try “Restore the other version of ' + conflicted.name + '”', '可以说「恢复' + conflicted.name + '的另一版」')
        : drink ? tr('Try “I only drank half.”', '试试说「我只喝了半杯」')
        : supplement ? tr('Ask about this supplement or change the dose.', '查补剂营养，或直接说实际用量。')
          : tr('Ask about this meal or change a portion.', '问问这餐，或说说哪项要改。')}</AskEntry>}
    </div>
  </section>;
}
