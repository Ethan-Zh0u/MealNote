import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Clock3, Plus, Sparkles } from 'lucide-react';
import { api } from './api.js';
import { Capture } from './Capture.jsx';
import { LabelMatch, LabelSheet, LabelSummary } from './NutritionInput.jsx';
import { ItemInputs, PortionFields } from './ItemInputs.jsx';
import { PhotoItems } from './PhotoItems.jsx';
import { entryIssue, MealRow } from './MealRow.jsx';
import { nutrientUnit, useI18n } from './i18n.js';
import { applyLabelUpdate, drinkPreset, estimatedItem, mealName, mealPreset } from '../shared/journal-context.js';
import { canSaveDrink, canSaveMealPreset, hasIntake, includeSelection, validEntry } from '../shared/entry-input.js';
import { validJournalDay } from '../shared/journal-date.js';
import { blankItem, CatalogPicker } from './CatalogPicker.jsx';
import { amountUnit, readLabel, recordItems, summarize } from '../shared/nutrition.js';
import { entryTime, localDay, recordPhotos } from './local.js';
import { AskEntry, Disclosure, MealPhotos, Meta, number, Top } from './ui.jsx';

export function RecordEditor({ entry, day, config, tags, onSave, onSavePreset, onSaveMealPreset, onClose, onDraft, onAsk, onSearch, sources, shortcuts, renderAsk }) {
  const { lang, tr } = useI18n();
  const previous = entry.record;
  const preset = Boolean(entry.asPreset);
  const mealPresetMode = Boolean(entry.asMealPreset);
  const scan = ['capture', 'label'].includes(entry.path);
  const firstMode = scan ? 'capture' : entry.path === 'evidence' ? 'evidence' : 'manual';
  const [stage, setStage] = useState(entry.draft?.stage ?? firstMode);
  const [entryDay, setEntryDay] = useState(entry.draft?.day ?? previous?.day ?? day);
  const [manualOrigin, setManualOrigin] = useState(entry.draft?.manualOrigin);
  const [format, setFormat] = useState(entry.draft?.format ?? (entry.path === 'label' ? 'label' : 'single'));
  const [source, setSource] = useState(entry.draft?.source ?? previous?.source ?? (entry.path === 'evidence' ? 'receipt' : scan ? 'camera' : 'manual'));
  const [otherPhotos, setOtherPhotos] = useState(entry.draft?.otherPhotos ?? {});
  const [photos, setPhotos] = useState(() => entry.draft?.photos?.filter(photo => photo.include !== false) ?? recordPhotos(previous));
  const [title, setTitle] = useState(entry.draft?.title ?? entry.meal?.name ?? previous?.name ?? entry.prefill?.title ?? '');
  const [note, setNote] = useState(entry.draft?.note ?? previous?.note ?? entry.prefill?.note ?? '');
  const [items, setItems] = useState(entry.draft?.items ?? (entry.meal ? entry.meal.items.map(i => ({ ...i })) : previous ? recordItems(previous) : []));
  const [excluded, setExcluded] = useState(() => entry.draft?.excluded ??
    (preset && items.length > 1 ? items.map(i => i.id) : []));
  const [uncertainties, setUncertainties] = useState(entry.draft?.uncertainties ?? previous?.uncertainties ?? []);
  const [selection, setSelection] = useState(() => entry.draft?.selection ?? entry.tag ?? entry.prefill?.selection ??
    (preset && stage === 'manual' ? items[0] ?? { ...blankItem('drink'), name: entry.draft?.title ?? '' } : null));
  const [manualId, setManualId] = useState(entry.draft?.manualId ?? (selection?.source === 'manual' ? selection.id : null));
  const [adding, setAdding] = useState(() => entry.draft?.adding ?? (!selection && !items.length && !preset));
  const [pickerKind, setPickerKind] = useState(entry.draft?.pickerKind ?? (entry.kind === 'drink' ? 'drink' : 'food'));
  const [filter, setFilter] = useState(entry.draft?.filter ?? '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [labelEdit, setLabelEdit] = useState(false);
  const [label, setLabel] = useState(entry.draft?.label ?? null);
  const [pendingLabel, setPendingLabel] = useState(entry.draft?.pendingLabel ?? null);
  const matchingLabel = stage === 'result' && !!pendingLabel && !!label;
  const [conversation, setConversation] = useState(entry.draft?.conversation ?? previous?.conversation ?? []);
  const [history, setHistory] = useState(entry.draft?.portionHistory ?? previous?.portionHistory ?? []);
  const [revision, setRevision] = useState(entry.draft?.revision ?? previous?.revision);
  const [startedAt] = useState(() => previous?.created ?? entry.draft?.startedAt ?? Date.now());
  const [at, setAt] = useState(entry.draft?.at ?? new Date(startedAt).toTimeString().slice(0, 5));
  const request = useRef(null);
  const picked = useRef(null);
  const isDrink = entry.kind === 'drink';
  const cameraMode = format === 'double' ? 'overhead' : format === 'label' ? 'label' : isDrink ? 'drink' : 'single';
  const visible = includeSelection(items, stage === 'manual' ? selection : null).filter(item => !excluded.includes(item.id));
  const single = visible.length === 1 ? visible[0] : null;
  const today = localDay();
  const validDay = validJournalDay(entryDay, today);
  const dateTime = validDay ? entryTime(entryDay, at, startedAt) : Infinity;
  const validTime = validDay && !!at && dateTime <= Date.now();
  const unfinished = visible.find(item => !hasIntake(item));
  const canLog = !matchingLabel && !preset && !mealPresetMode && validTime && visible.length > 0 && !unfinished;
  const canDefer = !matchingLabel && !preset && !mealPresetMode && !previous && entryDay === today && single?.kind === 'drink' &&
    validEntry(single) && single.served > 0;
  const canSavePreset = !matchingLabel && preset && !!onSavePreset && canSaveDrink(single);
  const canSaveMeal = !matchingLabel && mealPresetMode && !!onSaveMealPreset && canSaveMealPreset(visible);
  const estimatedBefore = previous && recordItems(previous).some(item => item.original || item.source === 'estimate');
  const hasDraft = useRef(!!entry.draft);
  const saving = useRef(false);
  const started = previous ? hasUnsavedChanges() : photos.length || Object.values(otherPhotos).some(list => list.length) ||
    items.length || label || note.trim() && note !== entry.prefill?.note || title.trim() && title !== entry.prefill?.title ||
    selection && selection !== entry.prefill?.selection && (selection.name.trim() || selection.served != null ||
      selection.consumed != null || selection.label || Object.keys(selection.nutrition ?? {}).length);
  const draftable = !entry.tag && !entry.meal && !mealPresetMode;
  const snapshot = { stage, day: entryDay, manualOrigin, format, source, photos, otherPhotos, title, note, items, selection,
    manualId, adding, filter, pickerKind, excluded, label, pendingLabel, uncertainties, conversation, portionHistory: history, revision, at, startedAt };

  useEffect(() => () => request.current?.abort(), []);
  // Save during normal use too. A phone may close the tab without a pagehide event.
  useLayoutEffect(() => {
    if (!draftable || !started || !onDraft || saving.current) return;
    let written = false;
    async function checkpoint() {
      if (written || saving.current) return;
      written = true;
      hasDraft.current = true;
      try { await onDraft(snapshot, true); }
      catch {
        written = false;
        if (!entry.draft) hasDraft.current = false;
        setFeedback(tr('Draft not saved. Keep this page open and try saving again.', '草稿未能保存，请保留此页面并重试保存。'));
      }
    }
    const hide = () => { if (document.hidden) void checkpoint(); };
    const timer = setTimeout(checkpoint, 500);
    window.addEventListener('pagehide', checkpoint);
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', checkpoint);
      document.removeEventListener('visibilitychange', hide);
    };
  });
  async function closeDraft(discard = false) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setFeedback('');
    try {
      await onDraft(discard ? null : snapshot);
      onClose();
    } catch {
      saving.current = false;
      setFeedback(discard ? tr('Could not delete draft.', '草稿未删除。')
        : tr('Could not save draft. Your changes are still here.', '草稿未能保存，填写的内容还在这里。'));
      setBusy(false);
    }
  }
  function returnToPicker() {
    setSelection(null);
    setAdding(true);
    setFilter(picked.current?.filter ?? '');
    setFeedback('');
    picked.current = null;
  }
  function continueManually() {
    setManualOrigin(stage);
    setStage('manual');
    setAdding(!preset);
    setSelection(preset ? { ...blankItem('drink'), name: title || note.trim().slice(0,100) } : null);
    setItems([]); setExcluded([]); setUncertainties([]);
    setConversation([]); setRevision(crypto.randomUUID());
    setLabelEdit(false); setFeedback('');
  }
  const back = () => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    if (stage === 'result' && previous) { setStage('manual'); return; }
    if (stage === 'result' && scan && photos.length) { setStage('review'); return; }
    if (stage === 'result' && entry.path === 'evidence') { setStage('evidence'); return; }
    if (stage === 'manual' && adding && items.length) { setAdding(false); setFilter(''); return; }
    if (stage === 'manual' && selection && selection === picked.current?.item) {
      returnToPicker();
      return;
    }
    if (stage === 'manual' && manualOrigin && !items.length && !selection) {
      setStage(manualOrigin);
      setManualOrigin(null);
      setFilter('');
      return;
    }
    if (previous && started && !window.confirm(tr('Discard unsaved changes?', '放弃未保存的修改？'))) return;
    if (draftable && !previous && started) return closeDraft();
    if (hasDraft.current) return closeDraft(true);
    onClose();
  };
  function pageTitle() {
    if (entry.tag) return tr('Edit shortcut', '编辑常用饮品');
    if (entry.meal) return tr('Edit meal usual', '编辑常用餐食');
    if (mealPresetMode) return tr('New meal usual', '新建常用餐食');
    if (preset && ['manual', 'result'].includes(stage)) return tr('New drink shortcut', '新建常用饮品');
    if (stage === 'capture') return entry.kind === 'drink' ? tr('Snap drink', '拍饮品') : tr('Snap food', '拍食物');
    if (stage === 'review') return format === 'label' ? tr('Check label', '核对营养表') : tr('Review photos', '确认照片');
    if (stage === 'result') return visible.length === 1 && visible[0].kind === 'drink' ? tr('Confirm drink', '确认饮品') : tr('Estimate', '估算结果');
    if (stage === 'evidence') return tr('Library, order, or text', '相册、订单或文字');
    if (entry.mixed && !previous) return tr('Log manually', '手动记一笔');
    return previous ? tr('Edit entry', '修改记录') : entry.kind === 'drink' ? tr('Log drink', '记饮品') : tr('Log food', '记食物');
  }
  function setItem(item) {
    setItems(current => includeSelection(current, item));
    setRevision(crypto.randomUUID());
  }
  function choose(item) {
    if (selection && selection.id !== item?.id) setItem(selection);
    picked.current = item && !items.some(row => row.id === item.id) ? { item, filter } : null;
    setManualId(item?.source === 'manual' ? item.id : null);
    setSelection(item);
    setAdding(!item);
    setFilter('');
    setFeedback('');
  }
  function changeSource(next) {
    if (next === source) return;
    const stash = { ...otherPhotos, [source]: photos };
    setPhotos(stash[next] ?? []);
    delete stash[next];
    setOtherPhotos(stash);
    setSource(next);
    setFeedback('');
  }
  function includeItem(id, checked) {
    setExcluded(preset ? items.filter(item => item.id !== id).map(item => item.id) :
      checked ? excluded.filter(value => value !== id) : [...excluded, id]);
    setRevision(crypto.randomUUID());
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
      setSelection(current => current && !removed.has(current.id) ? nextById.get(current.id) ?? current : null);
      setConversation(next.conversation ?? []);
      setHistory(next.portionHistory ?? []);
      setRevision(next.revision);
      if (title.trim() && next.name !== preview.name) setTitle(next.name);
    });
  }
  function renderRecord(pending = false) {
    const recorded = visible.map(item => pending ? { ...item, consumed: null, servingFraction: null } : item);
    const originals = recordPhotos(previous);
    const photosChanged = originals.length !== photos.length || originals.some((p, i) => p.data !== photos[i].data);
    const factChanged = previous && (photosChanged || previous.note !== note || JSON.stringify(recordItems(previous)) !== JSON.stringify(recorded));
    const { photo, ...rest } = previous ?? {};
    return {
      ...rest,
      revision: factChanged && revision === previous.revision ? crypto.randomUUID() : revision, portionHistory: history,
      id: previous?.id ?? entry.id, day: entryDay, kind: recorded.length === 1 ? recorded[0].kind : recorded.length ? 'both' : entry.kind,
      name: mealName(recorded, { lang, previous, title: title.trim() }),
      created: dateTime,
      ...(previous?.period && (dateTime !== startedAt || entryDay !== previous.day) && { period: undefined }),
      items: recorded, conversation,
      photos: source === 'receipt' ? [] : photos.map(({ data }) => ({ data })),
      note, pending, source, uncertainties,
    };
  }
  function hasUnsavedChanges() {
    if (!previous) return false;
    const originals = recordPhotos(previous);
    const photosChanged = originals.length !== photos.length || originals.some((photo, index) => photo.data !== photos[index]?.data);
    return entryDay !== previous.day || dateTime !== (previous.created ?? startedAt) ||
      title !== (previous.name ?? '') || note !== (previous.note ?? '') ||
      source !== (previous.source ?? 'manual') || photosChanged ||
      JSON.stringify(recordItems(previous)) !== JSON.stringify(visible) ||
      JSON.stringify(previous.conversation ?? []) !== JSON.stringify(conversation) ||
      JSON.stringify(previous.portionHistory ?? []) !== JSON.stringify(history) ||
      JSON.stringify(previous.uncertainties ?? []) !== JSON.stringify(uncertainties);
  }
  async function commitMealPreset(remove = false) {
    if (busy || (remove ? !entry.meal : !canSaveMeal)) return;
    if (remove && !window.confirm(tr(`Remove “${entry.meal.name}” from My usuals? Existing entries stay unchanged.`,
      `从「我的常用」中移除「${entry.meal.name}」？已有记录会保留。`))) return;
    setBusy(true);
    setFeedback('');
    try {
      await onSaveMealPreset(remove ? null : {
        ...mealPreset(visible, title, lang),
        ...(entry.meal?.id ? { id: entry.meal.id } : {}),
      });
    } catch (issue) {
      setFeedback(issue.message || tr('Could not save meal usual. Try again.', '常用餐食未能保存，请重试。'));
    } finally {
      setBusy(false);
    }
  }
  async function commitPreset(remove = false) {
    if (busy || (remove ? !entry.tag : !canSavePreset)) return;
    if (remove && !window.confirm(tr(`Remove “${entry.tag.name}” from My drinks? Existing entries stay unchanged.`,
      `从常用饮品中移除「${entry.tag.name}」？已有记录会保留。`))) return;
    saving.current = true;
    setBusy(true);
    setFeedback('');
    try {
      await onSavePreset(remove ? null : drinkPreset({ ...single, name: single.name.trim() }));
    } catch (issue) {
      saving.current = false;
      setFeedback(issue.message || tr('Could not save shortcut. Try again.', '常用饮品未能保存，请重试。'));
    } finally {
      setBusy(false);
    }
  }
  async function commit(pending = false) {
    if (busy || saving.current || (pending ? !canDefer || !validTime : !canLog)) return;
    saving.current = true;
    setBusy(true);
    setFeedback('');
    try { await onSave(renderRecord(pending)); }
    catch (issue) {
      saving.current = false;
      setFeedback(issue.message || tr('Could not save. Your previous entry is unchanged.', '保存失败，原记录已保留。'));
    }
    finally { setBusy(false); }
  }
  async function estimate(revise = false) {
    const picked = revise ? [] : photos.map(photo => photo.data);
    const previousFacts = revise ? recordItems(previous).map(item => ({ name: item.name, kind: item.kind, served: item.served, consumed: item.consumed, nutrition: item.nutrition })).slice(0, 7) : null;
    if (!picked.length && !note.trim()) return;
    setBusy(true);
    setFeedback('');
    const control = new AbortController();
    request.current = control;
    try {
      const reply = await api('/estimate', { method: 'POST', signal: control.signal, body: {
        kind: isDrink ? 'drink' : format === 'label' ? 'food' : 'both',
        source: revise ? 'text' : format === 'label' ? 'label' : source,
        note: [note, previousFacts && `Previous estimate and confirmed portions: ${JSON.stringify(previousFacts).slice(0, 1600)}`].filter(Boolean).join('\n').slice(0, 2400),
        photos: picked,
      } });
      if (control.signal.aborted) return;
      if (!reply.items.length) {
        setFeedback(tr('No food detected. Retake, add a note, or scan the nutrition label.', '未识别到食物。可以重拍、补充说明，或拍清楚包装标签后重试。'));
        return;
      }
      const results = reply.items.map(item => {
        let next = estimatedItem(item, item.sources ?? reply.sources);
        if (reply.items.length === 1 && label && label.basis === amountUnit(next)) {
          next = applyLabelUpdate(next, label) ?? next;
        }
        if ((format === 'label' || label) && next.label && item.consumed == null) {
          next.consumed = null;
          next.servingFraction = null;
        }
        if (revise) {
          const old = recordItems(previous).find(old => old.kind === item.kind && old.name === item.name);
          next.consumed = old?.consumed != null && old.consumed <= (item.served ?? Infinity) ? old.consumed : null;
          next.servingFraction = old?.servingFraction ?? null;
          next.original = old?.original ?? next.original;
        }
        return next;
      });
      // Do not infer a match from the order of the model's response. Preserve
      // which amounts came from a package size until a label is assigned.
      setPendingLabel(label && (results.length > 1 || label.basis !== amountUnit(results[0]))
        ? { unmeasured:results.filter((_, i) => reply.items[i].consumed == null).map(item => item.id) } : null);
      setItems(results);
      setSelection(null); setAdding(false);
      setConversation([]); setRevision(crypto.randomUUID());
      setUncertainties(reply.uncertainties ?? []);
      setExcluded(preset && results.length > 1 ? results.map(item => item.id) : []);
      setStage('result');
    } catch (issue) {
      if (!control.signal.aborted) setFeedback(issue.message);
    } finally {
      if (request.current === control) { request.current = null; setBusy(false); }
    }
  }
  function matchLabel(item) {
    if (item) {
      const next = applyLabelUpdate(item, label);
      if (!next) return;
      setItem(pendingLabel.unmeasured.includes(item.id) ? { ...next, consumed:null, servingFraction:null } : next);
    }
    setPendingLabel(null);
  }
  function useLocalLabel(confirmed) {
    const kind = isDrink || confirmed.basis === 'mL' ? 'drink' : 'food';
    const name = title.trim() || note.trim().slice(0, 100) ||
      (kind === 'drink' ? tr('Packaged drink', '包装饮品') : tr('Packaged food', '包装食品'));
    setItems([{ ...blankItem(kind), name, label: confirmed, source: 'label' }]);
    setLabelEdit(false);
    setFeedback('');
    setRevision(crypto.randomUUID());
    setConversation([]);
    setLabel(confirmed);
    setPendingLabel(null);
    setExcluded([]);
    setUncertainties([]);
    setStage('result');
  }
  const summary = summarize(visible.map(item => ({ items: [item] })));
  const energy = summary.kcal.known ? number(summary.kcal.value) + ' ' + nutrientUnit('kcal', lang) : null;
  const incomplete = !!unfinished || summary.kcal.known < summary.kcal.total;
  const saveActions = <div className="screen-actions">
    {preset ? <>
      <Meta>{single?.kind !== 'drink' ? tr('Select one drink.', '请只选一款饮品。')
        : canSavePreset ? tr('Shortcut only. No intake logged.', '只保存常用饮品，不计入当天摄入。')
        : entryIssue(single, tr, true)}</Meta>
      <button className="primary" disabled={busy || !canSavePreset} onClick={() => commitPreset()}>
        <Check size={18} />{entry.tag ? tr('Save changes', '保存修改') : tr('Save shortcut', '存为常用饮品')}</button>
    </> : mealPresetMode ? <>
      <Meta>{unfinished ? entryIssue(unfinished, tr)
        : canSaveMeal ? tr('Usual only. No intake logged.', '只保存为常用餐食，不计入当天摄入。')
        : tr('Add at least one food or drink.', '请至少添加一项食物或饮品。')}</Meta>
      <button className="primary" disabled={busy || !canSaveMeal} onClick={() => commitMealPreset()}>
        <Check size={18} />{entry.meal ? tr('Save changes', '保存修改') : tr('Save usual', '存为常用餐食')}</button>
    </> : <>
      {!validTime ? <Meta>{tr('Choose a valid date and time that has passed.', '请选择今天或之前的有效日期和时间。')}</Meta>
        : unfinished ? <Meta>{!single && unfinished.name?.trim() && unfinished.name + ' · '}{entryIssue(unfinished, tr)}</Meta>
        : incomplete && <Meta>{tr('Only known nutrients count towards totals.', '缺少热量的项目只记录已知信息。')}</Meta>}
      <button className="primary" disabled={busy || !canLog} onClick={() => commit()}>
        <Check size={18} />{previous ? tr('Save changes', '保存修改') : stage === 'result' ? tr('Save to journal', '保存到日志')
          : tr('Save', '保存')}</button>
    </>}
  </div>;
  const later = canDefer && <button className="text" disabled={busy || !validTime} onClick={() => commit(true)}>
    <Clock3 size={16} />{config.pushKey ? tr('Remind me in 20 min', '20 分钟后提醒我') : tr('Confirm amount later', '稍后确认饮用量')}</button>;
  const manualRoute = !busy && !config.loading && (!config.ai || feedback) &&
    <button type="button" className={config.ai ? 'secondary' : 'primary'} onClick={continueManually}>
      {tr('Log manually', '手动记录')}</button>;
  return <section className="screen" aria-label={pageTitle()} aria-busy={busy}>
    <Top title={pageTitle()} day={!preset && !mealPresetMode && entryDay} back={back} backText={entry.tag || entry.meal ? tr('Cancel', '取消') : undefined} backDisabled={busy && !request.current} action={draftable && !previous && started ? <button className="text" disabled={busy}
      onClick={() => closeDraft()}>{tr('Save draft', '存草稿')}</button> : null} />
    {feedback && <p role="status" className="feedback sticky-feedback">{feedback}</p>}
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
          if (entry.draft) {
            if (window.confirm(tr('Delete this draft?', '删除这份草稿？'))) void closeDraft(true);
            return;
          }
          if (hasDraft.current) void closeDraft(true);
          else onClose();
        }}>{tr('Discard photos', '放弃照片')}</button>
      </div>
      <label>{isDrink ? tr('Brand or size (optional)', '品牌或杯型（选填）') : tr('Note (optional)', '补充说明（选填）')}
        <input maxLength={600} value={note} disabled={busy} onChange={e => setNote(e.target.value)} placeholder={isDrink ? tr('Large Americano', '例如，瑞幸大杯美式') : ''} /></label>
      {format === 'label' && <>
        <div className="row">
        <button className="text" aria-haspopup="dialog" disabled={busy || !photos[0]} onClick={async () => {
          const controller = new AbortController();
          request.current = controller;
          setBusy(true);
          setFeedback(tr('Loading scanner…', '正在准备本机识别…'));
          try {
            const { readPackage } = await import('./ocr.js');
            const text = await readPackage(photos[0].data, progress => {
              if (!controller.signal.aborted) setFeedback(tr(`Reading label ${progress}%`, `本机识别 ${progress}%`));
            });
            if (controller.signal.aborted) return;
            const parsed = readLabel(text, isDrink ? 'mL' : 'g');
            setLabelEdit(parsed.confirmed && (!isDrink || parsed.basis === 'mL')
              ? { initial:{ basis:parsed.basis, values:parsed.values, servingSize:parsed.servingSize },
                message:tr('Check these values against the photo.', '请对照照片核对数值。') }
              : { message:tr('Check the label units and enter the values below.', '没读清计量单位或数值，请对照包装填写。') });
          } catch {
            if (!controller.signal.aborted) setLabelEdit({ message:tr('Scanner unavailable. Enter the values below.', '本机识别暂不可用，请对照包装填写。') });
          } finally {
            if (request.current === controller) { request.current = null; setBusy(false); setFeedback(''); }
          }
        }}>{tr('Read nutrition table on device', '在本机识别营养表')}</button>
        <button className="text" aria-haspopup="dialog" disabled={busy}
          onClick={() => setLabelEdit({ initial:label })}>{tr('Enter or paste', '手填或粘贴')}</button>
        </div>
        {labelEdit && <LabelSheet {...labelEdit} previewPhoto={photos[0]?.data} unit={isDrink ? 'mL' : 'g'}
          fixedBasis={isDrink} allowUpload={false} onDismiss={() => setLabelEdit(false)} onUse={useLocalLabel} />}
      </>}
      {format !== 'label' && config.ai && manualRoute}
      {!config.loading && !config.ai && format !== 'label' &&
        <Meta>{tr('AI is unavailable. You can log manually or save a draft.', 'AI 暂不可用，可以手动记录或存为草稿。')}</Meta>}
      {(busy || config.ai || format !== 'label') && <div className="screen-actions">
        {busy ? <><Meta>{tr('Reading photo…', '正在识别…')}</Meta><button className="text" onClick={() => {
          request.current?.abort(); setBusy(false); setFeedback('');
        }}>{tr('Cancel', '取消')}</button></> :
          !config.ai ? manualRoute : <><Meta>{tr('This sends the photo and note to DeepSeek.', '确认后将照片和说明发送给 DeepSeek。')}</Meta>
          <button className="primary ai-primary-btn" disabled={!config.ai || !photos.length} onClick={() => estimate()}>
            <Sparkles size={18} aria-hidden="true" />
            {format === 'label' ? tr('Identify label', '识别标签') : isDrink ? tr('Identify drink', '识别饮品') : tr('Identify food', '识别食物')}
          </button></>}
      </div>}
    </div>}
    {stage === 'evidence' && <>
      <div className="segments" aria-label={tr('Input source', '资料来源')}>
        {[['receipt', tr('Order / receipt', '订单截图')], ['photo', tr('Meal photo', '餐食照片')], ['text', tr('Text note', '文字描述')]].map(([value, text]) =>
          <button key={value} disabled={busy} aria-pressed={source === value} onClick={() => changeSource(value)}>{text}</button>)}
      </div>
      {source !== 'text' && <Capture key={source} photos={photos} onChange={setPhotos} disabled={busy}
        mode={source === 'receipt' ? 'receipt' : 'single'} more={source === 'receipt' ? 1 : 4} />}
      <label>{source === 'receipt' ? tr('Which items from this order did you have?', '你吃了订单上的哪些？') : tr('Meal note', '餐食备注')}<textarea disabled={busy} maxLength={600} value={note} onChange={e => setNote(e.target.value)} /></label>
      <div className="row">
        <button className="text" aria-haspopup="dialog" disabled={busy} onClick={() => setLabelEdit(true)}>
          {label ? tr('Edit label', '修改包装标签') : tr('Add nutrition label', '添加包装标签')}</button>
        {label && <button className="text" disabled={busy} onClick={() => setLabel(null)}>{tr('Remove label', '移除标签')}</button>}
      </div>
      {label && <LabelSummary label={label} />}
      {labelEdit && <LabelSheet initial={label} onDismiss={() => setLabelEdit(false)}
        onUse={next => { setLabel(next); setLabelEdit(false); }} />}
      {config.ai && !label && manualRoute}
      {!config.loading && !config.ai && format !== 'label' &&
        <Meta>{tr('AI is unavailable. You can log manually or save a draft.', 'AI 暂不可用，可以手动记录或存为草稿。')}</Meta>}
      <div className="screen-actions">
        {label && <button className="primary" disabled={busy} onClick={() => useLocalLabel(label)}>{tr('Log from label', '按标签记录')}</button>}
        {!label && !config.ai && manualRoute}
        {config.ai && (!label || photos.length > 0 || note.trim()) && <button className={label ? 'secondary ai-inline-btn' : 'primary ai-primary-btn'} disabled={busy || (!note.trim() && !photos.length)}
          onClick={() => estimate()}><Sparkles size={18} aria-hidden="true" />{tr('Estimate meal', '开始估算餐食')}</button>}
        {busy && <button onClick={() => { request.current?.abort(); setBusy(false); }}>{tr('Cancel request', '取消请求')}</button>}
      </div>
    </>}
    {stage === 'manual' && <>
      {entry.request && <p className="ask-request">{entry.request}</p>}
      {!preset && visible.length > 0 && <div className="sheet detail-items">
        {visible.length > 1 && <div className="meal-list-note">
          <small>{tr('Items', '餐食明细')}</small>
          <small>{tr('Tap to edit portions', '点选可改份量')}</small>
        </div>}
        {visible.map(item => {
          const active = selection?.id === item.id;
          const existing = items.some(saved => saved.id === item.id);
          const manual = active && !existing && item.id === manualId;
          return <section className="detail-item" key={item.id}>
            {!manual && (active && single ? <h2 className="selected-name">{item.name}</h2> :
              <MealRow item={item} active={active} disabled={busy || !!selection && !hasIntake(selection)}
                issue={!hasIntake(item) && entryIssue(item,tr)}
                onClick={() => {
                  if (!active) choose(item);
                  else { setItem(item); setSelection(null); }
                }} />)}
            {active && <fieldset className="detail-adjust stack" disabled={busy}>
              {manual ? <ItemInputs item={item} change={setSelection} allowAI={config.ai} />
                : <PortionFields item={item} change={setSelection} ai={config.ai} />}
              {existing && <div className="row item-tools">
                <button type="button" className="text" onClick={() => setSelection(null)}>{tr('Cancel edit', '取消修改')}</button>
                <button type="button" className="text" onClick={() => {
                  setItems(all => all.filter(i => i.id !== item.id));
                  setSelection(null);
                  setAdding(items.length === 1);
                  setRevision(crypto.randomUUID());
                }}>{tr('Remove item', '移除此项')}</button>
              </div>}
            </fieldset>}
          </section>;
        })}
      </div>}
      {adding && !items.length && manualOrigin && <Meta>{source === 'receipt'
        ? tr('Choose what you ate. The receipt stays out of your journal.', '选出实际吃喝的项目，订单截图不会存进日记。')
        : photos.length ? tr('Your meal photo will be saved with the entry.', '照片会随这笔记录一起保存。')
          : tr('Your note will be saved with the entry.', '备注会随这笔记录一起保存。')}</Meta>}
      {adding && !items.length && !manualOrigin && sources}
      {adding && !preset && <CatalogPicker kind={pickerKind} setKind={setPickerKind}
        filter={filter} setFilter={setFilter} tags={tags} choose={choose}
        shortcuts={!items.length && shortcuts} ask={!items.length && !previous && !mealPresetMode && config.questions && onSearch}
        mixed={!!entry.mixed || mealPresetMode || !!items.length || !!entry.request || !!manualOrigin && !isDrink} standalone={!items.length && !!sources} />}
      {adding && !items.length && !filter.trim() && renderAsk && renderAsk(pickerKind)}
      {preset && selection && <div className="sheet stack"><ItemInputs key={selection.id} item={selection} change={setSelection} preset={preset} allowAI={config.ai} /></div>}
      {entry.tag && <button type="button" className="text danger-action" disabled={busy} onClick={() => commitPreset(true)}>
        {tr('Remove shortcut', '移除常用饮品')}
      </button>}
      {mealPresetMode && visible.length > 0 && <label>
        {tr('Usual name (optional)', '常用名称（选填）')}
        <input maxLength={100} value={title} onChange={e => setTitle(e.target.value)} placeholder={mealName(visible, { lang })} />
      </label>}
      {entry.meal && <button type="button" className="text danger-action" disabled={busy} onClick={() => commitMealPreset(true)}>
        {tr('Remove meal usual', '移除常用餐食')}
      </button>}
      {!preset && <>
        {!adding && <div className="row">
          {selection && !items.some(i => i.id === selection.id) && <button className="text"
            onClick={returnToPicker}>{tr('Choose another', '重新选择')}</button>}
          <button className="text" disabled={!!selection && !hasIntake(selection)} onClick={() => choose(null)}>
            <Plus size={17} />{tr('Add another', '再加一项')}</button>
        </div>}
        {energy && <div className="row meal-total" aria-live="polite">
          <span>{incomplete ? tr('Known calories', '已知热量') : tr('Total', '本次合计')}</span><strong>{energy}</strong>
        </div>}
        {!mealPresetMode && (visible.length > 0 || previous) && <Disclosure title={tr('Date, time, title, note & photo', '日期、时间、名称、备注和照片') + ' · ' + at} defaultOpen={!validTime}>
          <div className="columns">
            <label>{tr('Date', '日期')}<input type="date" value={entryDay} max={today} onChange={e => setEntryDay(e.target.value)} required /></label>
            <label>{tr('Time', '用餐时间')}<input type="time" value={at} onChange={e => setAt(e.target.value)} required /></label>
          </div>
          <label>{tr('Title (optional)', '名称（选填）')}<input maxLength={100} value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label>{tr('Note', '备注')}<textarea maxLength={600} value={note} onChange={e => setNote(e.target.value)} /></label>
          {estimatedBefore && <button className="secondary ai-inline-btn" disabled={busy || !config.ai || !note.trim()}
            onClick={() => estimate(true)}><Sparkles size={17} />{tr('Re-estimate from note', '按备注重新估算')}</button>}
          {source === 'receipt' ? <Meta>{tr('Order screenshots aren’t saved with the meal.', '订单截图不会存入餐记。')}</Meta>
            : <Capture mode="label" more={1} photos={photos} onChange={setPhotos} />}
        </Disclosure>}
        {later}
      </>}
      {(visible.length > 0 || preset || mealPresetMode) && saveActions}
    </>}
    {stage === 'result' && <>
      {source !== 'receipt' && <MealPhotos photos={photos} name={items.map(item => item.name).join(', ')} disabled={busy} />}
      <section className="sheet result-list">
        {matchingLabel && <LabelMatch label={label} items={items} choose={matchLabel} />}
        <PhotoItems key={String(matchingLabel)} items={items} excluded={excluded} select={includeItem} change={setItem}
          busy={busy || matchingLabel} preset={preset} ai={config.ai} />
        {visible.length > 0 && <div className="row result-energy" aria-live="polite">
          <span>{preset ? tr('Per cup', '整杯热量') : incomplete ? tr('Known calories', '已知热量') : tr('Total', '本次合计')}</span>
          <strong>{energy ?? '—'}</strong>
        </div>}
      </section>
      {uncertainties[0] && <Meta>{uncertainties[0]}</Meta>}
      {!preset && onAsk && !matchingLabel && <AskEntry onClick={ask} disabled={busy || !visible.length || !visible.every(validEntry)}>
        {single?.kind === 'drink'
          ? tr('Change the portion or save a shortcut.', '说「我只喝了半杯」改份量，也可以存为常用。')
          : tr('Name the item and how much you ate.', '告诉我哪一样吃了多少。')}
      </AskEntry>}
      {later}
      {saveActions}
    </>}
  </section>;
}
