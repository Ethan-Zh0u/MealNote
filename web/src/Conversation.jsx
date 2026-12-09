import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, Plus, ScanLine, Send, Sparkles, Trash2 } from 'lucide-react';
import { amountUnit, fields, intake, nutrients, proposedChange, recordItems, roundAmount, summarize, validAmount } from '../shared/nutrition.js';
import { api } from './api.js';
import { localizeSkill, nutrientLabel, nutrientUnit, useI18n } from './i18n.js';
import { ItemInputs } from './RecordEditor.jsx';
import { foodCountReply } from '../shared/portion-text.js';
import {
  applyPortion,
  drinkPreset,
  genericWheyPer100g,
  journalContext,
  mealName,
  resolveOperations,
  revisedRecord,
  supplementNames,
} from '../shared/journal-context.js';
import { getLocal, setLocal } from './local.js';
import { pushSetting, recordLocalSettingTime } from './sync.js';
import { Disclosure, Meta, number, portionText, Sources, SupplementAmounts, Top } from './ui.jsx';

const savedTurns = record => record.conversation ?? [];

function lookup(question, record, dayCaffeine, lang, draft) {
  const zh = lang === 'zh';
  const q = question.trim().replace(/[？?。.]$/, '');
  const qLower = q.toLowerCase();
  const matches = pattern => pattern.test(q);
  if (matches(/^(?:帮我(?:查一下|看看)\s*)?(?:我)?今天(?:摄入了?|喝了|记录了?|有)?多少咖啡因$|^how much caffeine (did i log|today)( today)?$/i)) {
    if (!dayCaffeine?.known) return zh ? '当天还没有咖啡因含量记录。' : 'No caffeine has been logged for this day.';
    const partial = dayCaffeine.known < dayCaffeine.total ? (zh ? '部分条目缺少含量。' : ' Some entries have missing values.') : '';
    return zh ? `已记录 ${number(dayCaffeine.value)} mg 咖啡因。${partial}` : `Logged ${number(dayCaffeine.value)} mg of caffeine.${partial}`;
  }
  if (!record) return null;
  const metric = nutrients.find(([key]) => {
    const enName = nutrientLabel(key, 'en').toLowerCase();
    const zhName = nutrientLabel(key, 'zh');
    return q === zhName || q === `这餐有多少${zhName}` || q === `这餐${zhName}是多少` || q === `${zhName}是多少` || q === `这餐吃了多少${zhName}` ||
      qLower === enName || qLower === `how much ${enName}` || qLower === `how many ${enName}` || qLower === `how much ${enName} in this meal` || qLower === `how many ${enName} in this meal`;
  });
  if (metric && !record.pending) {
    const [key] = metric;
    const label = nutrientLabel(key, lang);
    const unit = nutrientUnit(key, lang);
    const value = summarize([record])[key];
    if (value.value == null || !value.total) {
      return zh ? `这餐还没有可计算的${label}记录。` : `No calculable ${label.toLowerCase()} recorded for this meal yet.`;
    }
    const partial = value.known < value.total ? (zh ? '部分食物缺少这个数值。' : ' Some items are missing this value.') : '';
    if (draft) return zh ? `这餐预览的${label}是 ${number(value.value)} ${unit}。${partial}`
      : `Meal preview ${label.toLowerCase()}: ${number(value.value)} ${unit}.${partial}`;
    return zh ? `这餐已记录${label} ${number(value.value)} ${unit}。${partial}` : `Recorded ${label.toLowerCase()} for this meal: ${number(value.value)} ${unit}.${partial}`;
  }
  const items = recordItems(record);
  if (items.length !== 1) return null;
  if (matches(/^(?:我)?(?:刚才|这次)?(?:实际)?(?:吃了|喝了)多少(?:克|毫升)?$|^how much did i (eat|drink)$/i)) {
    if (record.pending) return zh ? '这杯还没确认实际饮用量。你喝了多少毫升？'
      : 'The amount for this drink is still unconfirmed. How many mL did you drink?';
    return items[0].consumed == null && items[0].servingFraction == null
      ? (zh ? '这餐还没确认实际份量。' : 'Actual consumed portion has not been confirmed yet.')
      : (zh ? `目前是${portionText(items[0])}。` : `Current portion is ${portionText(items[0])}.`);
  }
  if (matches(/^(?:我)?(?:还)?剩(?:下|了)?多少(?:克|毫升)?$|^how much (?:is|was) left$/i)) {
    return record.pending || items[0].served == null || items[0].consumed == null
      ? (zh ? '这餐还缺整份或实际份量。' : 'Served or consumed portion is missing for this meal.')
      : (zh ? `日记里剩下 ${number(items[0].served - items[0].consumed)} ${amountUnit(items[0])}。` : `${number(items[0].served - items[0].consumed)} ${amountUnit(items[0])} left in this entry.`);
  }
  return null;
}

function formatFactForUser(fact, lang) {
  if (!fact?.text) return null;
  const zh = lang === 'zh';
  const { id, text } = fact;
  if (id === 'view' || id === 'device-time' || id === 'shortcuts' || id.startsWith('web-source-')) return null;
  if (id === 'water-goal') {
    const ml = text.match(/(\d+)\s*mL/)?.[1];
    return ml ? (zh ? `每日饮水参考目标：${ml} mL（以白水为主）` : `Hydration target: ${ml} mL (primarily plain water)`) : null;
  }
  if (id === 'user-weight') {
    const kg = text.match(/(\d+(?:\.\d+)?)\s*kg/)?.[1];
    return kg ? (zh ? `体重设置：${kg} kg` : `Body weight: ${kg} kg`) : null;
  }
  if (id === 'journal-day') {
    const date = text.match(/(\d{4}-\d{2}-\d{2})/)?.[1];
    const historical = text.includes('historical');
    return date
      ? (zh ? `查看日期：${date}${historical ? '（历史记录）' : ''}` : `Selected date: ${date}${historical ? ' (historical)' : ''}`)
      : null;
  }
  if (id === 'today-totals') {
    const body = text.replace(/^Actual today \(([^)]+)\) recorded summary:\s*/i, '');
    return zh ? `今天真实已记：${body}` : `Today's actual log: ${body}`;
  }
  if (id === 'recent-7d') {
    const body = text.replace(/^Recent 7-day summary[^:]*:\s*/i, '');
    return zh ? `近 7 天记录摘要：${body}` : `Recent 7-day summary: ${body}`;
  }
  if (id === 'day-totals') {
    const picks = [];
    const grab = (key, labelZh, labelEn, unit) => {
      const m = text.match(new RegExp(`${key}:\\s*(\\d+(?:\\.\\d+)?)\\s*${unit}`));
      if (m) picks.push(zh ? `${labelZh} ${m[1]} ${unit}` : `${labelEn} ${m[1]} ${unit}`);
    };
    grab('kcal', '热量', 'Calories', 'kcal');
    grab('protein', '蛋白质', 'Protein', 'g');
    grab('caffeine', '咖啡因', 'Caffeine', 'mg');
    grab('fluid', '总液体', 'Fluid', 'mL');
    if (!picks.length) return zh ? '当日其他记录暂无可计算营养合计' : 'No calculable totals in other day entries';
    return (zh ? '当日汇总：' : 'Day totals: ') + picks.join(' · ');
  }
  if (id.startsWith('day-foods-')) {
    return (zh ? '当日已记项目：' : 'Logged items: ') + text;
  }
  if (id.startsWith('item-')) {
    const m = text.match(/^(current|saved|proposal)\s+\S*\s+\S+\s+([^,]+),\s*served\s+([^,]+),\s*consumed\s+([^.]+)\./);
    if (m) {
      const [, origin, name, , consumed] = m;
      const prefix = origin === 'current' ? (zh ? '当前条目：' : 'Current entry: ') : (zh ? '记录条目：' : 'Entry: ');
      return `${prefix}${name}（${consumed}）`;
    }
  }
  return text;
}

function FormattedAnswer({ text }) {
  const blocks = String(text ?? '').split(/\n+/).map(line => line.trim()).filter(Boolean);
  if (blocks.length <= 1) return <>{text}</>;
  const groups = [];
  for (const line of blocks) {
    const isBullet = /^[-•·]\s+/.test(line);
    const content = isBullet ? line.replace(/^[-•·]\s+/, '') : line;
    const prev = groups[groups.length - 1];
    if (isBullet && prev?.type === 'list') prev.items.push(content);
    else if (isBullet) groups.push({ type: 'list', items: [content] });
    else groups.push({ type: 'p', text: content });
  }
  return <div className="bubble-lines">
    {groups.map((group, idx) => group.type === 'list'
      ? <ul key={idx} className="bubble-list">{group.items.map((item, j) => <li key={j}>{item}</li>)}</ul>
      : <p key={idx}>{group.text}</p>)}
  </div>;
}

function tierBadge(item, tr) {
  if (item.estimateTier === 'verified' || item.estimateTier === 'verified_partial') {
    return { label: tr('Verified source', '公开数据核实'), tone: 'verified' };
  }
  if (item.estimateTier === 'category_estimate') {
    return { label: tr('Standard reference', '常规参考估算'), tone: 'reference' };
  }
  if (item.source === 'estimate' && Object.values(item.nutrition ?? {}).some(validAmount)) {
    return { label: tr('AI estimate', 'AI 估算'), tone: 'estimate' };
  }
  return null;
}

function MacroStrip({ item, lang }) {
  const values = intake(item);
  const keys = item.kind === 'drink'
    ? ['kcal', 'caffeine', 'sugar', 'protein', 'carbs', 'fat']
    : ['kcal', 'protein', 'carbs', 'fat', 'sugar'];
  const shown = keys.filter(key => values[key] != null && (key === 'kcal' || key === 'caffeine' || values[key] > 0 || key === 'protein'));
  if (!shown.length) return null;
  return <div className="macro-strip">
    {shown.map(key => <span key={key} className="macro-pill">
      <small>{nutrientLabel(key, lang)}</small>
      <b>{number(values[key])} {nutrientUnit(key, lang)}</b>
    </span>)}
  </div>;
}

function ContextStrip({ record, day, todayDay, lang, tr }) {
  const items = recordItems(record);
  const total = summarize([record]);
  const isHistorical = Boolean(todayDay && day !== todayDay);
  const parts = [];
  if (items.length === 1) {
    const item = items[0];
    parts.push(record.pending ? tr('Amount unconfirmed', '饮用量待确认') : portionText(item, lang));
    if (total.kcal.known) parts.push(`${number(total.kcal.value)} ${nutrientUnit('kcal', lang)}`);
    if (item.kind === 'drink') {
      const caf = intake(item).caffeine;
      parts.push(caf != null ? `${tr('Caffeine', '咖啡因')} ${number(caf)} mg` : tr('Caffeine not logged', '咖啡因未记录'));
    } else if (total.protein.known) {
      parts.push(`${nutrientLabel('protein', lang)} ${number(total.protein.value)} g`);
    }
  } else {
    parts.push(tr(`${items.length} items`, `${items.length} 项`));
    if (total.kcal.known) parts.push(`${number(total.kcal.value)} ${nutrientUnit('kcal', lang)}`);
    if (total.protein.known) parts.push(`${nutrientLabel('protein', lang)} ${number(total.protein.value)} g`);
  }
  return <div className="context-strip">
    {isHistorical && <span className="tier-badge tone-reference">{tr(`Past · ${day}`, `历史记录 · ${day}`)}</span>}
    <span className="muted">{parts.join(' · ')}</span>
  </div>;
}

export function Conversation({
  initial, today, dayCaffeine, config, save, back, skill: rawSkill, editPortion = false,
  account, view, day, todayDay, rows, allRecords, settings,
  onConfirmPending, onPreset, onLog, onEdit, onDeleteEntry, onSaveSupplementPreset, onOpenCapture,
  draft = false, children,
}) {
  const { lang, tr } = useI18n();
  const skill = rawSkill ? localizeSkill(rawSkill, lang) : null;
  const [record, setRecord] = useState(initial ?? { conversation: [] });
  const [text, setText] = useState('');
  const [pending, setPending] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState(editPortion ? recordItems(initial).length === 1 ? 'edit' : 'items' : 'chat');
  const [editing, setEditing] = useState(editPortion ? recordItems(initial)[0] : null);
  const [prompts, setPrompts] = useState({});
  const [preview, setPreview] = useState(null);
  const [previewQueue, setPreviewQueue] = useState([]);
  const [stepMeta, setStepMeta] = useState({ current: 1, total: 1 });
  const [alsoSavePreset, setAlsoSavePreset] = useState(false);
  const [alsoSaveSuppPreset, setAlsoSaveSuppPreset] = useState(false);
  const [ready, setReady] = useState(!!initial);
  const inFlight = useRef(null);
  const latest = useRef(null);
  const inputRef = useRef(null);
  const storageKey = 'chat-' + view + '-' + day;
  const items = initial ? recordItems(record) : [];

  useEffect(() => {
    if (initial) return;
    let live = true;
    getLocal(account, storageKey).then(saved => {
      if (live && Array.isArray(saved?.turns)) setRecord({ conversation: saved.turns });
    }).catch(() => {}).finally(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [account, storageKey]);
  useEffect(() => () => inFlight.current?.abort(), []);
  useEffect(() => {
    if (!editPortion && (preview || pending || savedTurns(record).length)) {
      latest.current?.scrollIntoView({ block: 'end' });
    }
  }, [preview, pending, record]);

  async function update(next) {
    if (initial) await save(next);
    else {
      const payload = { turns: next.conversation.slice(-24) };
      const updatedAt = Date.now();
      await Promise.all([
        setLocal(account, storageKey, payload),
        recordLocalSettingTime(account, storageKey, updatedAt),
      ]).catch(() =>
        setError(tr('This conversation is only available while it’s open.', '这次对话仅在当前页面保留。')));
      void pushSetting(storageKey, payload, updatedAt).catch(() => {});
    }
    setRecord(next);
  }

  function context() {
    const data = journalContext({
      records: rows,
      allRecords,
      settings,
      day,
      todayDay,
      current: initial ? record : null,
      view,
      draft,
      pendingItems: preview?.items ?? [],
    });
    if (skill) data.facts = data.facts.filter(f => f.id === 'note' || f.id.startsWith('item-'));
    return data;
  }

  function append(question, reply, next = record) {
    const turn = { ...reply, task: skill?.id, question, revision: next.revision, id: crypto.randomUUID(), date: Date.now() };
    return update({ ...next, conversation: [...savedTurns(next), turn] });
  }

  function startQueue(list, question) {
    if (!list.length) return;
    const afterTurnIndex = savedTurns(record).filter(turn => turn.task === skill?.id).length;
    setPreview({ ...list[0], question, afterTurnIndex });
    setPreviewQueue(list.slice(1));
    setStepMeta({ current: 1, total: list.length });
    setAlsoSavePreset(false);
    setAlsoSaveSuppPreset(false);
    setText('');
  }

  function propose(next, question) {
    startQueue([next], question);
  }

  function advanceQueue() {
    if (previewQueue.length > 0) {
      const [nextStep, ...rest] = previewQueue;
      const afterTurnIndex = savedTurns(record).filter(turn => turn.task === skill?.id).length;
      setPreview({ ...nextStep, question: preview?.question ?? '', afterTurnIndex });
      setPreviewQueue(rest);
      setStepMeta(meta => ({ ...meta, current: meta.current + 1 }));
      setAlsoSavePreset(false);
      setAlsoSaveSuppPreset(false);
      return true;
    }
    setPreview(null);
    setPreviewQueue([]);
    setStepMeta({ current: 1, total: 1 });
    setAlsoSavePreset(false);
    setAlsoSaveSuppPreset(false);
    return false;
  }

  async function ask(value) {
    const q = (skill ? skill.name : value).trim();
    if (!ready || busy || saving || inFlight.current || !q || (skill && skill.fields.some(field => field.required && !prompts[field.id]?.trim()))) return;
    setError('');
    const current = preview?.items ?? items;
    if (!skill && current.length === 1) {
      const item = current[0];
      const change = preview?.type === 'preset' ? null : proposedChange(q, item);
      if (change) {
        propose(preview ? { ...preview, items: [change], before: item } : { type: 'update', items: [change], before: item }, q);
        return;
      }
      if (item.kind === 'drink' && /^(?:把这杯)?(?:设为常用|存为常用饮品|存为常用|保存标签|save (?:as )?(?:a )?(?:drink )?(?:shortcut|preset))[。!.]?$/i.test(q)) {
        propose({ type: 'preset', items: [drinkPreset(item)] }, q);
        return;
      }
    }
    const direct = !skill && !preview ? lookup(q, initial ? record : null, dayCaffeine ?? today, lang, draft) : null;
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    setPending(q);
    setText('');
    try {
      const { facts, byId } = context();
      const countReply = !skill && initial && (!preview || ['update', 'append', 'log'].includes(preview.type))
        ? foodCountReply(q, [...byId].flatMap(([id, { item, origin }]) =>
          origin === (preview ? 'proposal' : 'current') && ['food', 'drink'].includes(item.kind)
            ? [{ id, name: item.name, kind: item.kind, served: item.served }] : []))
        : null;
      if (!direct && !countReply && !config.questions) throw new Error(tr('AI is offline. Saved portions and local edits are available.', 'AI 暂不可用，仍可查已记份量、修改记录。'));
      const history = savedTurns(record).filter(turn => turn.contextual && turn.task === skill?.id &&
        (turn.revision ?? '') === (record.revision ?? '')).slice(-4).map(({ question, answer }) => ({ question, answer }));
      const reply = direct ? { answer: direct, ids: [], contextual: true } : countReply ?? await api('/ask', {
        method: 'POST', signal: controller.signal, body: {
          question: q, facts, history, scope: initial ? 'meal' : 'day',
          ...(skill ? { skill: JSON.stringify({ instruction: skill.instruction, fields: prompts }) } : {}),
        },
      });
      if (controller.signal.aborted) return;
      const hasWrite = reply.change || reply.action || reply.labelUpdate || reply.removeItem || reply.deleteEntry || reply.operations?.length;
      if (hasWrite) {
        const list = await resolveOperations(reply, byId, (kind, note) => api('/estimate', {
          method: 'POST', signal: controller.signal, body: { kind, note, source: 'text' },
        }), settings, lang);
        if (controller.signal.aborted) return;
        if (!list.length) throw new Error(tr('Which item and portion do you mean?', '请说一下具体是哪一项、多少份。'));
        if (list.length === 1 && list[0].target?.origin === 'proposal' && preview) {
          const next = list[0];
          if (preview.type === 'preset') {
            // Preserve preset type when editing cup size/recipe on a drink shortcut preview;
            // only convert to log if user explicitly applied a partial consumption fraction (< 1).
            const isPartialDrink = reply.change?.kind === 'fraction' && reply.change.value < 1;
            const target = next.items[0];
            propose({ ...preview, type: isPartialDrink ? 'log' : 'preset', items: [isPartialDrink ? target : drinkPreset(target)], uncertainties: next.uncertainties }, q);
            return;
          }
          const item = next.items[0];
          propose({ ...preview, items: preview.items.map(old => old.id === item.id ? item : old), before: next.before, uncertainties: next.uncertainties }, q);
        } else {
          startQueue(list, q);
        }
        return;
      }
      if (reply.needsSupplementDetails && preview?.items.some(item => item.kind === 'supplement')) setPreview(null);
      const evidence = (reply.ids ?? [])
        .map(id => facts.find(fact => fact.id === id))
        .map(fact => formatFactForUser(fact, lang))
        .filter(Boolean);
      await append(q, { ...reply, evidence });
    } catch (issue) { if (!controller.signal.aborted) { setError(issue.message); setText(q); } }
    finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) { setBusy(false); setPending(''); }
    }
  }

  function prepare(item) {
    if (!item.name?.trim() || (item.served != null && !validAmount(item.served)) ||
        (item.consumed != null && !validAmount(item.consumed)) ||
        (item.gramsPerUnit != null && !validAmount(item.gramsPerUnit))) {
      setError(tr('Check the item name and consumed amount.', '请核对名称和实际份量。'));
      return;
    }
    const normalized = item.kind !== 'supplement' && item.served != null && item.consumed != null && item.consumed > item.served
      ? { ...item, served: item.consumed } : item;
    const before = items.find(current => current.id === normalized.id);
    const corrected = before && normalized.name !== before.name && before.original && normalized.name !== before.original.name
      ? { ...normalized, nutrition: {}, source: 'manual', fixedCaffeine: null } : normalized;
    propose({ type: 'update', items: [corrected], before }, tr('Portion & label', '份量与标签'));
    setMode('chat');
    setError('');
  }

  const supplement = preview?.type === 'log' && preview.items.length === 1 && preview.items[0].kind === 'supplement'
    ? preview.items[0] : null;
  const supplementValues = supplement && intake(supplement);
  const portionOnly = supplement && fields.every(([key]) => supplementValues[key] == null);
  const invalidSupplement = supplement && (!supplement.name.trim() || !validAmount(supplement.consumed) ||
    supplement.consumed <= 0 || supplement.consumed > 5000 || !validAmount(supplement.served) || supplement.served <= 0 ||
    (supplement.gramsPerUnit != null && !validAmount(supplement.gramsPerUnit)));

  function applyGenericWhey() {
    if (!supplement || supplement.sportsKind !== 'powder') return;
    const grams = supplement.unit === 'g' ? supplement.consumed : (supplement.gramsPerUnit || 30) * supplement.consumed;
    const perUnitGrams = supplement.unit === 'g' ? 1 : (supplement.gramsPerUnit || 30);
    const nutrition = Object.fromEntries(
      Object.entries(genericWheyPer100g).map(([k, v]) => [k, roundAmount(v * perUnitGrams / 100)]),
    );
    setPreview(curr => ({
      ...curr,
      items: [{
        ...supplement,
        gramsPerUnit: supplement.unit === 'g' ? 1 : perUnitGrams,
        nutrition: supplement.unit === 'g'
          ? Object.fromEntries(Object.entries(genericWheyPer100g).map(([k, v]) => [k, roundAmount(v * grams / 100)]))
          : nutrition,
        nutritionBasis: supplement.unit === 'g' ? supplement.consumed : 1,
        source: 'estimate',
        estimateTier: 'category_estimate',
      }],
    }));
  }

  async function confirm(type) {
    if (busy || saving || invalidSupplement) return;
    setSaving(true); setError('');
    const item = preview.items[0];
    const hasMoreSteps = previewQueue.length > 0;
    try {
      let message;
      let revised = record;
      if (type === 'delete_entry') {
        const targetRow = preview.target?.row ?? record;
        if (onDeleteEntry && targetRow) {
          await onDeleteEntry(targetRow);
          setPreview(null);
          setPreviewQueue([]);
          return;
        }
        throw new Error(tr('Could not delete this entry from here.', '当前页面无法直接删除这条记录。'));
      } else if (type === 'remove_item') {
        const remaining = items.filter(value => value.id !== item.id);
        if (!remaining.length && onDeleteEntry && !draft) {
          await onDeleteEntry(record);
          return;
        }
        revised = {
          ...record,
          items: remaining,
          removedItemIds: [item.id],
          revision: crypto.randomUUID(),
          name: mealName(remaining, { lang, previous: record }),
        };
        message = tr(`Removed ${item.name} from this meal.`, `已从这餐移除「${item.name}」。`);
      } else if (type === 'append') {
        const copies = preview.items.map(i => ({ ...i, id: crypto.randomUUID() }));
        if (initial) {
          const merged = [...items, ...copies];
          revised = {
            ...record,
            items: merged,
            revision: crypto.randomUUID(),
            kind: merged.length === 1 ? merged[0].kind : 'both',
            name: mealName(merged, { lang, previous: record }),
          };
          message = tr(`Added ${copies.map(i => i.name).join(', ')} to this meal.`, `已将${copies.map(i => i.name).join('、')}加入这餐。`);
        } else {
          await onLog(copies);
          message = tr(`Logged ${copies.map(i => i.name).join(', ')}.`, `已记录${copies.map(i => i.name).join('、')}。`);
        }
      } else if (type === 'preset') {
        await onPreset(item);
        message = tr(`Added ${item.name} to My drinks. Tap it to log one.`, `已把${item.name}存到常用饮品，点一下就能记一杯。`);
      } else if (type === 'log') {
        await onLog(preview.items);
        if (supplement && alsoSaveSuppPreset && onSaveSupplementPreset) {
          const perUnitValues = supplement.unit === 'g'
            ? {}
            : Object.fromEntries(fields.map(([key]) => [key, supplement.nutrition?.[key]]).filter(([, v]) => validAmount(v)));
          await onSaveSupplementPreset(supplement.sportsKind, {
            name: supplement.name,
            grams: supplement.unit === 'g' ? '' : (supplement.gramsPerUnit ?? ''),
            values: perUnitValues,
            label: supplement.label ?? null,
            sources: supplement.sources,
          });
        }
        message = tr(`Logged ${preview.items.map(i => i.name).join(', ')}.`, `已记录${preview.items.map(i => i.name).join('、')}。`);
      } else {
        const oldName = preview.before?.name;
        message = oldName && oldName !== item.name
          ? tr(`Changed ${oldName} to ${item.name} · ${portionText(item)}.`, `已把「${oldName}」改为「${item.name}」，共 ${portionText(item)}。`)
          : tr(`Updated ${item.name} to ${portionText(item)}.`, `已把${item.name}改为${portionText(item)}。`);
        if (preview.target?.origin === 'saved') {
          await onEdit(preview.target.row, item);
        } else {
          revised = revisedRecord(record, item);
          if (!revised) throw new Error(tr('This item is no longer available.', '当前记录里找不到这项。'));
          if (record.pending) {
            if (alsoSavePreset && item.kind === 'drink') await onPreset(drinkPreset(item));
            await onConfirmPending(revised, !hasMoreSteps);
            if (!hasMoreSteps) return;
          }
        }
      }
      if (type === 'preset' && preview.type === 'log') {
        setPreview({ ...preview, shortcutSaved: true });
      } else {
        advanceQueue();
      }
      await append(preview.question, { answer: message, contextual: true, isActionLog: true }, revised);
    } catch (issue) { setError(issue.message); }
    finally { setSaving(false); }
  }

  const turns = savedTurns(record).filter(turn => turn.task === skill?.id);
  const drinkOnly = items.length === 1 && ['drink', 'water'].includes(items[0].kind);
  const [sports, sportsUnit] = supplementNames[view]?.[lang] ?? [];
  const examples = initial ? [
    drinkOnly ? tr('I drank half', '我只喝了半杯') : tr('I ate half', '我只吃了一半'),
    tr('How does this affect my day?', '对我今天的饮食有什么影响？'),
    ...(drinkOnly && items[0].kind === 'drink' ? [tr('Save as preset', '存为常用饮品')] : []),
  ] :
    view === 'day' ? [tr('What could I eat next?', '下一餐吃什么？'), tr('What if I lift tonight?', '如果今晚练力量呢？'), tr('Review my day', '评价今天吃得怎么样')] :
    view === 'food' ? [tr('What could I eat next?', '下一餐吃什么？'), tr('How are my calories and protein today?', '今天热量和蛋白质够吗？')] :
    view === 'drink' ? [tr('How much caffeine did I log today?', '今天摄入了多少咖啡因？'), tr('Suggest a lower-sugar drink', '推荐一杯低糖饮品')] :
    view === 'water' ? [tr('How is my hydration today?', '今天的饮水量怎么样？')] :
    sports ? [tr(`How should I pair ${sports} with training?`, `${sports}和训练怎么搭配？`)] : [];

  const templates = initial ? [
    { label: tr('Fix food or recipe…', '更正食物或做法…'), fill: tr('Actually this was ', '其实这个是 ') },
  ] : view === 'food' ? [
    { label: tr('Log food by text…', '文字记一餐…'), fill: tr('Log ', '帮我记 ') },
  ] : view === 'drink' ? [
    { label: tr('Log a drink…', '文字记饮品…'), fill: tr('Log ', '帮我记 ') },
    { label: tr('Save shortcut…', '存常用饮品…'), fill: tr('Save shortcut: ', '帮我存为常用饮品：') },
  ] : view === 'water' ? [
    { label: tr('Log water (mL)…', '记饮水 (mL)…'), fill: tr('Log 300 mL of water', '帮我记 300 mL 白水') },
    { label: tr('Save drink shortcut…', '存常用饮品…'), fill: tr('Save shortcut: ', '帮我存为常用饮品：') },
  ] : sports ? [
    { label: view === 'creatine' ? tr('Log 5 g creatine…', '记 5 克肌酸…') : tr(`Log ${sports}…`, `记一${sportsUnit}${sports}…`),
      fill: view === 'creatine' ? tr('Log 5 g of creatine', '帮我记 5 克肌酸') : tr(`Log 1 ${sportsUnit} of ${sports}`, `帮我记 1 ${sportsUnit}${sports}`) },
    { label: tr('Look up a product…', '查产品营养…'), fill: tr('Look up nutrition for ', '帮我查一下 ') },
  ] : [
    { label: tr('Log missed food…', '补记漏掉的食物…'), fill: tr('Log ', '帮我记 ') },
  ];

  const fillTemplate = value => {
    setText(value);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(value.length, value.length);
    });
  };

  const hint = initial
    ? (drinkOnly
      ? tr('Ask about this drink, or say "I drank half"', '问这杯的成分和建议，或说「我只喝了半杯」')
      : items.length === 1
        ? tr('Ask about this meal, or say "I ate half"', '问这餐的营养和建议，或说「我只吃了一半」')
        : tr(`Ask about this meal, or say "I ate half the ${items[0]?.name ?? 'rice'}"`, `问这餐的营养建议，或说「${items[0]?.name ?? '米饭'}只吃了一半」`))
    : sports ? (view === 'creatine' ? tr('Log 5 g of creatine or ask about timing', '说「记 5 克肌酸」或问训练搭配') : tr(`Log one ${sportsUnit} (or grams) of ${sports}`, `说「记一${sportsUnit}」或直接说克数`))
      : view === 'water' ? tr('Log 300 mL of water', '帮我记 300 毫升白水')
        : view === 'day' ? tr('I trained tonight. What else could I eat?', '今晚练完力量，还能吃点什么？')
          : view === 'food' ? tr('Log a bowl of rice and two eggs', '帮我记一碗米饭和两个鸡蛋')
            : tr('Save a large iced latte as a shortcut', '帮我把大杯冰拿铁存为常用饮品');

  const labels = {
    update: record.pending ? tr('Confirm drink', '确认饮用量') : draft ? tr('Apply to preview', '应用到草稿') : tr('Confirm change', '确认修改'),
    preset: tr('Save shortcut', '存为常用饮品'),
    log: tr('Save to journal', '保存到日志'),
    append: initial ? tr('Add to this meal', '加入这餐') : tr('Save to journal', '保存到日志'),
  };

  const title = skill
    ? skill.name
    : <span className="ask-head-title"><Sparkles size={16} className="ask-head-icon" aria-hidden="true" />{view === 'day' ? tr('Daily advice · Ask AI', '今日建议 · Ask AI') : 'Ask AI'}</span>;

  const isDestructive = preview?.type === 'delete_entry' || preview?.type === 'remove_item';
  const editableSingle = preview && !isDestructive && preview.items.length === 1 && ['preset', 'log', 'append', 'update'].includes(preview.type)
    ? preview.items[0] : null;

  return <section className="screen conversation">
    <Top title={title} back={back} backDisabled={saving} backText={tr('Close', '关闭')} />
    {children}
    {initial && <div className="detail-ask-head">
      <h3>{record.name}</h3>
      <ContextStrip record={record} day={day} todayDay={todayDay} lang={lang} tr={tr} />
    </div>}
    {!initial && !children && <Meta>{day} · {sports ?? (view === 'food' ? tr('Food', '食物') : view === 'water' ? tr('Water', '饮水') : tr('Drinks & training', '饮品与训练补给'))}</Meta>}
    {skill && <><Meta>{skill.purpose}</Meta><Disclosure title={tr('Meal facts sent for this run', '本次会发送的餐食记录')}><ul>{context().facts.map(fact => <li key={fact.id}>{formatFactForUser(fact, lang) ?? fact.text}</li>)}</ul></Disclosure></>}

    {!skill && mode === 'items' && <div className="stack">
      {items.map(item => <button className="secondary" key={item.id} onClick={() => { setEditing(item); setMode('edit'); }}>{item.name}</button>)}
    </div>}

    {!skill && mode === 'edit' && editing && <div className="sheet stack">
      <ItemInputs item={editing} change={setEditing} />
      {editing.original && <div className="chips">
        <button onClick={() => setEditing({
          ...applyPortion({ ...editing, served: editing.original.served }, { kind: 'fraction', value: 1 }),
        })}>{tr('Reset portion', '清除份量修改')}</button>
        <button onClick={() => setEditing({ ...editing, name: editing.original.name, nutrition: editing.original.nutrition,
          nutritionBasis: editing.original.served, source: 'estimate' })}>{tr('Restore original food', '恢复原始食物名称')}</button>
      </div>}
      {editing.label && <button className="text" onClick={() => setEditing({ ...editing, label: null })}>{tr('Remove nutrition label', '移除包装标签')}</button>}
      <div className="chips"><button onClick={() => setMode('chat')}>{tr('Cancel', '取消')}</button><button className="primary" onClick={() => prepare(editing)}>{tr('Preview', '预览')}</button></div>
    </div>}

    {mode === 'chat' && !skill && !preview && !turns.length && !pending && <div className="ask-welcome">
      <Meta>{tr('Ask questions, log entries in plain words, or adjust portions.', '可以直接提问、一句话记饮食，或随时改份量。')}</Meta>
      <div className="chips prompts">
        {examples.map(q => <button key={q} disabled={!ready || busy || saving} onClick={() => ask(q)}>{q}</button>)}
        {templates.map(tpl => <button key={tpl.label} type="button" className="template-chip" disabled={!ready || busy || saving} onClick={() => fillTemplate(tpl.fill)}>{tpl.label}</button>)}
      </div>
    </div>}

    <div className="chat-log" aria-live="polite">
      {(() => {
        const previewAnchor = preview
          ? Math.min(preview.afterTurnIndex ?? turns.length, turns.length)
          : turns.length;
        const renderTurn = (turn, idx) => {
          const isLast = idx === turns.length - 1;
          const isAfterPreview = !preview || idx >= previewAnchor;
          const canSaveNote = initial && !turn.isActionLog && !turn.notFoundDrink && turn.contextual !== false;
          return <div key={turn.id} className="chat-turn">
            <div className="bubble user-message">{turn.question}</div>
            <div className="bubble ai-message">
              <FormattedAnswer text={turn.answer} />
              {turn.sources?.length > 0 && <><Meta>{tr('Web sources', '网页来源')}</Meta><Sources links={turn.sources} /></>}
            </div>
            {turn.notFoundDrink && onOpenCapture && <div className="chips action-chips">
              <button type="button" className="primary" disabled={busy || saving} onClick={() => onOpenCapture('capture', turn.notFoundDrink.name, turn.notFoundDrink.kind === 'preset')}>
                <Camera size={16} />{tr('Take photo to estimate', '拍照估算')}
              </button>
              <button type="button" className="secondary" disabled={busy || saving} onClick={() => onOpenCapture('label', turn.notFoundDrink.name, turn.notFoundDrink.kind === 'preset')}>
                <ScanLine size={16} />{tr('Scan label', '拍营养表')}
              </button>
              <button type="button" className="text" disabled={busy || saving} onClick={() => onOpenCapture('manual', turn.notFoundDrink.name, turn.notFoundDrink.kind === 'preset')}>
                {tr('Enter manually', '手动创建')}
              </button>
            </div>}
            {isLast && isAfterPreview && !pending && turn.quickReplies?.length > 0 && <div className="chips">
              {turn.quickReplies.map(option => <button key={option} type="button" disabled={busy || saving} onClick={() => ask(option)}>{option}</button>)}
            </div>}
            {turn.suggestedLog && isAfterPreview && !pending && <div className="chips">
              <button type="button" className="template-chip" disabled={busy || saving} onClick={() => ask(lang === 'zh' ? `帮我记 ${turn.suggestedLog.description}` : `Log ${turn.suggestedLog.description}`)}>
                <Plus size={14} />{lang === 'zh' ? `顺便记一笔：${turn.suggestedLog.label}` : `Log ${turn.suggestedLog.label}`}
              </button>
            </div>}
            {turn.evidence?.length > 0 && <Disclosure title={tr('Journal facts', '记录依据')}><ul>{turn.evidence.map((fact, i) => <li key={i}>{fact}</li>)}</ul></Disclosure>}
            {canSaveNote && <button className="text" disabled={busy || saving} onClick={() => update({ ...record, conversation: savedTurns(record).map(value => value.id === turn.id ? { ...value, saved: !value.saved } : value) })
              .catch(() => setError(tr('Could not save note. Try again.', '笔记未保存，请重试。')))}>{turn.saved ? tr('Remove saved note', '取消保存笔记') : tr('Save note', '保存笔记')}</button>}
          </div>;
        };
        const previewCard = preview && <div className="sheet stack proposal">
      <div className="row">
        <p className="bubble user-message">{preview.question}</p>
        {stepMeta.total > 1 && <span className="step-badge">{tr(`Step ${stepMeta.current} of ${stepMeta.total}`, `第 ${stepMeta.current} / ${stepMeta.total} 步`)}</span>}
      </div>

      {isDestructive ? (
        <div className="stack">
          <h3>
            {preview.type === 'remove_item'
              ? tr(`Remove ${preview.items[0].name} from this meal?`, `从这餐移除「${preview.items[0].name}」？`)
              : tr(`Delete ${preview.items[0].name}?`, `删除这笔「${preview.items[0].name}」记录？`)}
          </h3>
          <Meta>{portionText(preview.items[0], lang)}</Meta>
          <button className="primary" disabled={busy || saving} onClick={() => confirm(preview.type)}>
            <Trash2 size={17} />
            {preview.type === 'remove_item'
              ? tr(`Remove ${preview.items[0].name}`, `确认移除${preview.items[0].name}`)
              : tr(`Delete ${preview.items[0].name}`, `确认删除${preview.items[0].name}`)}
          </button>
          <button className="text" disabled={busy || saving} onClick={advanceQueue}>
            {tr('Keep entry', '保留记录')}
          </button>
        </div>
      ) : <>
        {preview.items.map(item => {
          const badge = tierBadge(item, tr);
          const before = preview.type === 'update' && preview.before && preview.items.length === 1 ? preview.before : null;
          const beforeKcal = before ? intake(before).kcal : null;
          const afterKcal = intake(item).kcal;
          return <div className="stack" key={item.id}>
            <div className="row">
              <h3>{item.name} · {portionText(item, lang)}</h3>
              {badge && <span className={`tier-badge tone-${badge.tone}`}>{badge.label}</span>}
            </div>
            {before && <div className="diff-row">
              <span>{portionText(before, lang)}{beforeKcal != null ? ` (${number(beforeKcal)} ${nutrientUnit('kcal', lang)})` : ''}</span>
              <span aria-hidden="true">→</span>
              <strong>{portionText(item, lang)}{afterKcal != null ? ` (${number(afterKcal)} ${nutrientUnit('kcal', lang)})` : ''}</strong>
            </div>}
            {item.referenceRecipe && <Meta>{tr('Recommended order', '官网推荐点单')} · {item.referenceRecipe}</Meta>}
            {item.fallbackLabel && <Meta>{tr('Reference recipe', '参考标准')} · {item.fallbackLabel}</Meta>}
            {item.kind === 'supplement' ? <SupplementAmounts item={item} /> : <MacroStrip item={item} lang={lang} />}
            {item.kind === 'drink' && item.consumed == null && item.served == null && <Meta>{tr('Volume unknown', '容量未知')}</Meta>}
            {item.sources?.length > 0 && <><Meta>{tr('Web sources', '网页来源')}</Meta><Sources links={item.sources} /></>}
          </div>;
        })}

        {supplement && portionOnly && supplement.sportsKind === 'powder' && (
          <button type="button" className="secondary" disabled={busy || saving} onClick={applyGenericWhey}>
            {tr('Use standard whey reference (~78% protein)', '按常规乳清蛋白参考估算（约 78% 蛋白）')}
          </button>
        )}

        {editableSingle && <Disclosure title={tr('Adjust size or nutrition', '微调规格与营养')}>
          <ItemInputs item={editableSingle} fixedServing={Boolean(supplement && supplement.unit !== 'g')} change={updated => {
            if (!busy && !saving) setPreview(current => ({ ...current, items: [updated] }));
          }} />
        </Disclosure>}

        {record.pending && preview.type === 'update' && preview.items[0]?.kind === 'drink' && (
          <label className="check">
            <input type="checkbox" checked={alsoSavePreset} onChange={e => setAlsoSavePreset(e.target.checked)} />
            {tr('Also save as a drink shortcut', '同时存为常用饮品')}
          </label>
        )}

        {supplement && onSaveSupplementPreset && (
          <label className="check">
            <input type="checkbox" checked={alsoSaveSuppPreset} onChange={e => setAlsoSaveSuppPreset(e.target.checked)} />
            {tr('Save as my usual supplement recipe', '存为我的常用配方')}
          </label>
        )}

        {preview.type === 'preset' && <Meta>{tr('Creates a 1-tap button in Drinks and Water (editable anytime in Manage).', '会在饮品和饮水页创建一键按钮，随时可在「管理」里修改。')}</Meta>}
        {preview.uncertainties?.[0] && <Meta>{preview.uncertainties[0]}</Meta>}

        <button className="primary" disabled={busy || saving || invalidSupplement} onClick={() => confirm(preview.type)}>
          <Check size={17} />
          {portionOnly ? tr('Save portion only', '只记录份量')
            : preview.type === 'preset' && preview.items[0].estimateTier === 'category_estimate'
              ? tr('Save reference shortcut', '按常规参考存为常用')
              : preview.type === 'preset' && preview.items[0].referenceRecipe
                ? tr('Save this order as a shortcut', '按此规格存为常用')
                : labels[preview.type]}
        </button>
        <div className="row">
          <button className="text" disabled={busy || saving} onClick={advanceQueue}>
            {stepMeta.total > 1 ? tr('Skip this step', '跳过这步') : tr('Discard', '放弃')}
          </button>
          {preview.type === 'log' && !preview.shortcutSaved && preview.items.length === 1 && preview.items[0].kind === 'drink' &&
            <button className="text" disabled={busy || saving} onClick={() => confirm('preset')}>{labels.preset}</button>}
        </div>
      </>}
    </div>;
        return <>
          {turns.slice(0, previewAnchor).map((turn, idx) => renderTurn(turn, idx))}
          {previewCard}
          {turns.slice(previewAnchor).map((turn, offset) => renderTurn(turn, previewAnchor + offset))}
          {pending && <div className="chat-turn"><p className="bubble user-message">{pending}</p><Meta>{tr('Preparing an answer…', '正在处理…')}</Meta></div>}
        </>;
      })()}
    </div>

    <div ref={latest} className="chat-end" />
    {mode === 'chat' && <form className="chat-composer" onSubmit={e => { e.preventDefault(); void ask(text); }}>
      {error && <p className="error" role="alert">{error}</p>}
      {skill ? <>
        {skill.fields.map(field => <label key={field.id}>{field.label}<input required={field.required} maxLength={200} placeholder={field.placeholder} value={prompts[field.id] ?? ''} onChange={e => setPrompts({ ...prompts, [field.id]: e.target.value })} /></label>)}
        <button className="primary" disabled={busy || !config.questions}>{tr('Run skill', '运行技能')}</button>
      </> : <>
        {!config.questions && <Meta>{tr('Online AI is unavailable.', '联网问答暂不可用。')}</Meta>}
        <label className="ask-field"><span className="sr-only">Ask AI</span><textarea ref={inputRef} rows={2} placeholder={preview ? tr('Ask or adjust this preview', '继续问，或说说哪里要改') : hint} maxLength={600} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && text.trim()) {
            e.preventDefault();
            void ask(text);
          }
        }} /></label>
        <div className="row">{initial && !preview ? <button type="button" className="text" disabled={busy} onClick={() => {
          if (items.length === 1) { setEditing(items[0]); setMode('edit'); }
          else setMode('items');
        }}>{tr('Edit manually', '手动修改')}</button> : <span />}
          <button className="primary ai-send" disabled={!ready || busy || saving || !text.trim()}><Send size={17} />{tr('Send', '发送')}</button></div>
      </>}
    </form>}
    {error && mode !== 'chat' && <p className="error" role="alert">{error}</p>}
  </section>;
}
