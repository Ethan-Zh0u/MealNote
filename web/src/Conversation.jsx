import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronRight, MessageSquarePlus, Square, Trash2, X } from 'lucide-react';
import { recordItems, summarize } from '../shared/nutrition.js';
import { api } from './api.js';
import { localizeSkill, nutrientUnit, useI18n } from './i18n.js';
import { MealProposal, proposalSummary } from './MealProposal.jsx';
import { AskWelcome, askPrompts } from './AskWelcome.jsx';
import { describedChoice, planLocalTurn } from './planTurn.js';
import { journalAnswer } from './journalAnswer.js';
import { logDate, logPeriod, periodName } from '../shared/journal-date.js';
import { priorIntake, reportedMeal } from '../shared/action-plan.js';
import { useReviewRecovery } from './reviewRecovery.js';
import { canSaveDrink, canSaveMealPreset, hasIntake, validEntry } from '../shared/entry-input.js';
import { foodCountReply } from '../shared/portion-text.js';
import { manualLogRequest, resumeWaterAnswer } from '../shared/quick-log.js';
import {
  drinkPreset,
  journalContext,
  mealName,
  resolveOperations,
  supplementNames,
} from '../shared/journal-context.js';
import { AmountOnlyLog, ServingChoice, SupplementRecipe } from './SupplementRecipe.jsx';
import { perServing } from '../shared/label-input.js';
import { hasRecipeData, readyRecipe, recipeFromItem, missingNutrients, withUnitValues } from '../shared/supplements.js';
import {
  afterCancellation, applyUpdates, choiceNumber, confirmationSteps, confirmsOriginal, rebaseSteps, reviewSteps, pendingDecision, reviewCommand,
  continuedLogDay, narrowRemoval, revisePreview, taskAfterTurn, taskFor, variantReply,
} from '../shared/conversation.js';
import { getLocal, sameRecordVersion } from './local.js';
import { closePrompt, mergeChat, resetChat } from '../shared/setting-sync.js';
import { pushSetting, saveLocalSetting } from './sync.js';
import { ChatThread, ChatTurn, ContextStrip, formatFactForUser, SkillFacts } from './ChatThread.jsx';
import { AskMark } from './AskMark.jsx';
import { AskText, Meta, number, portionText, Top } from './ui.jsx';

const savedTurns = record => record.conversation ?? [];
const dayChat = ({ conversation, task, clearedAt, clearedAhead }) => ({
  turns: (conversation ?? []).slice(-24), task, ...(clearedAt && { clearedAt }), ...(clearedAhead && { clearedAhead }),
});
const chatRecord = ({ turns, task, clearedAt, clearedAhead }) => ({ conversation: turns, task, clearedAt, clearedAhead });

export function Conversation({
  initial, config, save, back, skill: rawSkill,
  account, view, day, todayDay, rows, allRecords, settings,
  onConfirmPending, onPreset, onSaveMealPreset, onLog, onEdit, onReplaceRow, onDeleteEntry, onSaveSupplementPreset, onOpenCapture, onManualLog,
  draft = false, onNutrition, initialQuestion = '', recoverable = false,
  resume, template = '', onLeave, onOpenEntry, offline = false, syncedAt, onRefresh, onSyncError,
}) {
  const { lang, tr } = useI18n();
  const skill = rawSkill ? localizeSkill(rawSkill, lang) : null;
  const [record, setRecord] = useState(initial ?? { conversation: [] });
  const [text, setText] = useState(initialQuestion ? '' : resume?.text ?? template);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [pending, setPending] = useState(null);
  const [choices, setChoices] = useState(null);
  const opened = useRef(Date.now());
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(() => resume?.stale
    ? tr('The entry changed. Review your question and send it again.', '记录已更新，请核对输入框里的问题后重新发送。') : '');
  const [prompts, setPrompts] = useState({});
  const [preview, setPreview] = useState(resume?.preview ?? null);
  const [previewQueue, setPreviewQueue] = useState(resume?.previewQueue ?? []);
  const [stepMeta, setStepMeta] = useState(resume?.stepMeta ?? { current: 1, total: 1 });
  useReviewRecovery(account, day, recoverable, saving ? null : preview, previewQueue, stepMeta.current);
  const [alsoSavePreset, setAlsoSavePreset] = useState(resume?.alsoSavePreset ?? false);
  const [alsoSaveSuppPreset, setAlsoSaveSuppPreset] = useState(resume?.alsoSaveSuppPreset ?? false);
  const [ready, setReady] = useState(!!initial);
  const inFlight = useRef(null);
  const latest = useRef(null);
  const proposalTop = useRef(null);
  const seeded = useRef(false);
  const [retry, setRetry] = useState(null);
  const inputRef = useRef(null);
  const storageKey = 'chat-day-' + day;
  const legacyKey = view && view !== 'day' ? 'chat-' + view + '-' + day : null;
  const items = initial ? recordItems(record) : [];
  const previousSource = useRef(initial);

  useEffect(() => {
    if (draft || !initial || saving || busy || sameRecordVersion(initial, previousSource.current)) return;
    previousSource.current = initial;
    if (sameRecordVersion(initial, record)) return;
    setRecord(initial);
    if (preview || choices) {
      setText(current => current || choices?.question || (!preview?.manual && preview?.question) || '');
      setChoices(null);
      setPreview(null);
      setPreviewQueue([]);
      setStepMeta({ current:1, total:1 });
      setError(tr('This entry changed on another device. Check the new values before editing.', '这条记录有更新，请按最新份量重新核对。'));
    }
  }, [initial, saving, busy, draft, record, preview, choices, tr]);

  useEffect(() => {
    const key = preview?.sourceTurn ?? (preview?.type === 'log' ? preview.turnId : null);
    if (!key || initial || saving || busy || !ready) return;
    const completed = preview.sourceTurn && savedTurns(record).some(t=>t.id === preview.sourceTurn && t.completed);
    const saved = allRecords?.find(r=>r.id === 'ask-' + key);
    if (!saved && !completed) return;
    setError(saved ? tr('This meal is already in the journal.', '这餐已经记入日记了。')
      : tr('This request was closed on another device.', '另一个设备已结束这次记录。'));
    setChoices(null);
    advanceQueue(record,saved);
  },[initial, saving, busy, ready, record, allRecords, preview, previewQueue, tr]);

  useEffect(() => {
    if (initial) return;
    let live = true;
    Promise.all([
      getLocal(account, storageKey),
      legacyKey ? getLocal(account, legacyKey) : Promise.resolve(null),
    ]).then(([saved, legacy]) => {
      if (!live) return;
      const mergedSaved = Array.isArray(saved?.turns) && Array.isArray(legacy?.turns)
        ? mergeChat(legacy, saved)
        : Array.isArray(saved?.turns) ? saved : Array.isArray(legacy?.turns) ? legacy : null;
      if (!mergedSaved?.turns) return;
      setRecord(current => {
        const local = dayChat(current);
        const newerLocal = local.turns.at(-1)?.date > (mergedSaved.turns.at(-1)?.date ?? 0);
        const merged = newerLocal ? mergeChat(mergedSaved, local) : mergeChat(local, mergedSaved);
        return chatRecord(merged);
      });
    }).catch(() => {}).finally(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [account, storageKey, legacyKey, syncedAt]);
  useEffect(() => () => inFlight.current?.abort(), []);
  useEffect(() => {
    if (ready && !config.loading && initialQuestion && !seeded.current) {
      seeded.current = true;
      void ask(initialQuestion);
    }
  }, [ready, config.loading, initialQuestion]);
  // Follow new replies. Editing a field in the same card must not move the page.
  const lastTurn = savedTurns(record).at(-1)?.id;
  const previousReply = useRef(null);
  useEffect(() => {
    if (!ready) return;
    const next = { lastTurn, proposal: preview?.once, question: preview?.question };
    const old = previousReply.current;
    previousReply.current = next;
    if (!pending && preview && (old?.proposal !== preview.once || old?.question !== preview.question)) {
      proposalTop.current?.scrollIntoView({ block: 'start' });
    } else if (pending || choices || (lastTurn && old?.lastTurn !== lastTurn)) {
      const end = latest.current;
      if (end && !end.closest('[hidden]')) {
        // Include the live composer (offline notice, suggestions and safe area)
        // so the last answer comes to rest above the sticky controls.
        end.style.scrollMarginBottom = (end.nextElementSibling?.offsetHeight ?? 0) + 'px';
        end.scrollIntoView({ block: 'end' });
      }
    }
  }, [ready, pending, choices, lastTurn, preview?.once, preview?.question]);

  async function update(next, expected = record) {
    if (initial) {
      const saved = await save(next, expected);
      if (saved?.id && saved.id === next.id) next = saved;
    } else {
      const payload = dayChat(next);
      try {
        const { value, updatedAt } = await saveLocalSetting(account, storageKey, payload);
        next = { ...next, ...chatRecord(value) };
        if (!offline) void pushSetting(storageKey, value, updatedAt).then(refresh=>{
          if (refresh) return onRefresh?.();
        }).catch(() => onSyncError?.());
      } catch {
        setError(tr('This conversation is only available while it’s open.', '这次对话仅在当前页面保留。'));
      }
    }
    setRecord(next);
    return next;
  }

  function context(question = '', openPreview = preview) {
    const data = journalContext({
      records: rows,
      allRecords,
      settings,
      day,
      todayDay,
      current: initial ? record : null,
      view,
      draft,
      question, task: taskFor(openPreview) ?? record.task,
      preview: openPreview, last: skill ? null : savedTurns(record).at(-1),
      pendingItems: openPreview?.items ?? [],
    });
    if (skill) data.facts = data.facts.filter(f => f.id === 'note' || f.id.startsWith('item-'));
    return data;
  }

  function withTurn(question, reply, next, id = crypto.randomUUID()) {
    const turn = { ...reply, task: skill?.id, question, revision: next.revision, id, date: Math.max(Date.now(), (next.clearedAt ?? 0) + 1) };
    const active = taskAfterTurn(next.task, reply, question, day, todayDay);
    // The prompt ID doubles as the later journal entry key. A detour or a
    // portion correction must not fork a shared meal into two device writes.
    const sameMeal = active?.intent==='water_amount' && active.sourceTurn &&
      next.task?.intent==='water_amount' && active.sourceTurn===next.task.sourceTurn && active.day===next.task.day;
    const task = active && reply.task && !sameMeal ? { ...active, sourceTurn:id } : active;
    const turns = sameMeal || active === next.task ? savedTurns(next) : closePrompt(savedTurns(next),next.task?.sourceTurn);
    return { ...next, task, conversation: [...turns, turn] };
  }

  function append(question, reply, next = record, id, expected = record) {
    return update(withTurn(question, reply, next, id), expected);
  }

  async function toggleNote(turn) {
    if (busy || saving) return;
    const conversation = savedTurns(record).map(value => value.id === turn.id ? { ...value, saved: !value.saved } : value);
    setSaving(true);
    setError('');
    try { await update({ ...record, conversation }); }
    catch (error) { setError(error.message || tr('Could not save note. Try again.', '笔记未保存，请重试。')); }
    finally { setSaving(false); }
  }

  function finishDrink(turn, path) {
    const { name, kind } = turn.notFoundDrink;
    const preset = kind === 'preset';
    const targetDay = preset ? day : turn.requestedDay ?? logDate(turn.question, day, todayDay).day;
    onOpenCapture(path, name, preset, targetDay, (entry, message) => finishEntry(turn, entry, message));
  }

  async function finishEntry(turn, entry, message) {
    setText(current => current.trim() === turn.question ? '' : current);
    setRetry(null);
    setError('');
    // The editor already committed the entry or shortcut. A failed chat
    // update must never invite a second submission of the same drink.
    let answer = message;
    if (entry?.pending) answer = tr(`${entry.name} is pending. No intake logged yet.`, `「${entry.name}」待确认，暂未计入摄入。`);
    else if (entry) answer = [tr(`Logged ${entry.name}.`, `已记录「${entry.name}」。`), proposalSummary(entry.items, lang)].filter(Boolean).join('\n');
    if (entry && entry.day !== day) answer = entry.day + ' · ' + answer;
    const receipt = { id:turn.id, question:turn.question, task:turn.task, date:Math.max(Date.now(), (record.clearedAt ?? 0) + 1),
      revision:record.revision, answer, contextual:true, isActionLog:true, entryId:entry?.id, entryRevision:entry?.revision };
    const prior = closePrompt(savedTurns(record),record.task?.sourceTurn);
    const next = { ...record, task:null, conversation:[...prior.filter(t => t.id !== turn.id), receipt] };
    try { await update(next); }
    catch {
      setRecord(next);
      setError(tr('Saved. This reply is only available while the chat is open.', '保存成功，这条回复只在本次对话中保留。'));
    }
  }

  function dateIssue(issue) {
    return issue === 'multiple' ? tr('Log one date at a time.', '请按日期分开记。')
      : tr('Choose a valid date today or earlier.', '请填写今天或之前的有效日期。');
  }

  function startQueue(list, question, turnId = crypto.randomUUID(), openPreview = preview) {
    if (!list.length) return;
    list = reviewSteps(list, initial ? record : null);
    if (!list) {
      setText(current => current || question);
      setError(tr('The same item would be edited and deleted. Choose one action.', '同一项同时要求修改和删除，请选一个操作。'));
      return;
    }
    const previous = !initial && !openPreview && priorIntake(question, savedTurns(record).at(-1)?.question);
    const when = previous ? previous.original + ' ' + question : reportedMeal(question) || question;
    const requested = logDate(when, day, todayDay);
    if (requested.issue && list.some(step => step.type === 'log' || (!initial && step.type === 'append'))) {
      setText(current => current || question);
      setError(dateIssue(requested.issue));
      return;
    }
    const period = logPeriod(when);
    list = list.map(step => step.type === 'log' || (!initial && step.type === 'append')
      ? { ...step, day: step.day ?? requested.day, period: step.initialQuestion ? step.period : period ?? step.period } : step);
    // Allocate each confirmation ID before the first pagehide. Replaying a
    // checkpoint must identify the same later meals, even across two tabs.
    list = list.map((step, index) => ({ ...step, turnId: index === 0 ? turnId : crypto.randomUUID() }));
    if (openPreview) {
      // A new request must not silently replace the unfinished one.
      setPreviewQueue(queue => [...queue, ...list.map(step => ({ ...step, initialQuestion: question }))]);
      setStepMeta(meta => ({ ...meta, total: meta.total + list.length }));
      return;
    }
    const afterTurnIndex = savedTurns(record).filter(turn => turn.task === skill?.id).length;
    setPreview({ ...list[0], turnId, once: confirmationSteps(), question, initialQuestion: question, afterTurnIndex });
    setPreviewQueue(list.slice(1));
    setStepMeta({ current: 1, total: list.length });
    setAlsoSavePreset(false);
    setAlsoSaveSuppPreset(false);
  }

  function propose(next, question, openPreview = preview) {
    if (openPreview && next.once === openPreview.once) {
      setPreview({ ...next, question }); return;
    }
    startQueue([next], question, undefined, openPreview);
  }

  function correctPortion(change, question, openPreview = preview) {
    setChoices(null);
    setError('');
    if (change.target.origin === 'proposal' && openPreview) {
      propose(revisePreview(openPreview, change, question), question, openPreview);
    } else {
      propose(change, question, openPreview);
    }
  }

  function selectChoice(match) {
    if (!choices.logging) return correctPortion(match, choices.question);
    setError(''); setChoices(null); startQueue([match], choices.question);
  }

  async function reviewOperations(operations, question, turnId, openPreview = preview) {
    const here = operations.filter(op => op.target?.origin === 'proposal');
    if (openPreview && here.length) {
      const revised = here.reduce((current, op) => current && revisePreview(current, op, question), openPreview);
      const later = operations.filter(op => op.target?.origin !== 'proposal');
      if (!revised) {
        if (!later.length) return discardStep();
        throw new Error(tr('Finish the current review before starting another.', '请先处理这张核对单，再继续下一笔。'));
      }
      propose(revised, question, openPreview);
      if (later.length) startQueue(later, question, turnId, revised);
    } else startQueue(operations, question, turnId, openPreview);
  }

  function advanceQueue(latestRecord = record, savedEntry) {
    if (previewQueue.length > 0) {
      const [nextStep, ...rest] = rebaseSteps(previewQueue, savedEntry ?? latestRecord);
      const afterTurnIndex = savedTurns(latestRecord).filter(turn => turn.task === skill?.id).length;
      const request = nextStep.initialQuestion ?? preview.initialQuestion ?? preview.question;
      setPreview({ ...nextStep, turnId: nextStep.turnId ?? crypto.randomUUID(), once: confirmationSteps(), initialQuestion: request, question: request, afterTurnIndex });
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

  async function discardAll() {
    if (saving) return;
    setError('');
    setChoices(null);
    setPreview(null);
    setPreviewQueue([]);
    setStepMeta({ current: 1, total: 1 });
    setAlsoSavePreset(false);
    setAlsoSaveSuppPreset(false);
    if (record.task) {
      setSaving(true);
      try {
        const turns = savedTurns(record);
        await update({ ...record, task: null, conversation: closePrompt(turns, record.task.sourceTurn ?? turns.at(-1)?.id) });
      } catch (issue) { setError(issue.message); }
      finally { setSaving(false); }
    }
  }

  async function clearChat() {
    if (initial || busy || saving) return;
    if ((preview || choices) && !window.confirm(tr(
      'Discard the unfinished review and clear this day’s chat?', '放弃未完成的核对，并清空这一天的对话？',
    ))) return;
    setError('');
    setRetry(null);
    setChoices(null);
    setPreview(null);
    setPreviewQueue([]);
    setStepMeta({ current: 1, total: 1 });
    setAlsoSavePreset(false);
    setAlsoSaveSuppPreset(false);
    setSaving(true);
    try {
      await update(chatRecord(resetChat(dayChat(record))));
    } catch (issue) {
      setError(issue.message);
    } finally {
      setSaving(false);
    }
  }
  async function discardStep() {
    if (saving) return;
    setError('');
    setChoices(null);
    if (record.task && !previewQueue.length) {
      setSaving(true);
      try {
        const turns = savedTurns(record);
        await update({ ...record, task:null, conversation:closePrompt(turns,record.task.sourceTurn ?? turns.at(-1)?.id) });
      } catch (issue) { setError(issue.message); return; }
      finally { setSaving(false); }
    }
    advanceQueue();
  }

  function stop(event) {
    // A click must never become a submit when React renders the send action.
    event.preventDefault();
    inFlight.current?.abort();
    inFlight.current = null;
    if (!skill) setText(current => current || pending?.question || '');
    setPending(null);
    setBusy(false);
  }

  function leave() {
    if (saving) return;
    inFlight.current?.abort();
    onLeave?.({
      text: text || choices?.question || pending?.question || (!seeded.current ? initialQuestion : ''),
      revision:record.revision, updatedAt:record.updatedAt,
      preview, previewQueue, stepMeta, alsoSavePreset, alsoSaveSuppPreset,
    });
    back();
  }

  async function ask(value) {
    let q = (skill ? skill.name : value).trim();
    if (!ready || busy || saving || inFlight.current || !q || (skill && skill.fields.some(field => field.required && !prompts[field.id]?.trim()))) return;
    setError('');
    setRetry(null);
    if (!skill && text.trim() === q) {
      setSelectedTemplate('');
      setText('');
    }
    const position = !skill && !choices && variants.length && /^(?:选|第|(?:就)?(?:用|选|要|是)(?:第|最后)|最后|the |first|second|third|last)/i.test(q)
      ? choiceNumber(q, variants.length) : null;
    if (position === 0) {
      setError(tr('Choose one of the listed products.', '请从上面的产品中选一款。'));
      return;
    }
    if (position) q = variants[position - 1];
    const selecting = !skill && variants.includes(q);
    if (selecting && !recipeOnly && !(supplement.consumed > 0)) {
      setError(tr('Enter the amount you had first.', '请先填本次用量。'));
      return;
    }
    const follow = !skill && afterCancellation(q);
    const last = savedTurns(record).at(-1);
    const command = !skill && (follow ? 'cancel' : confirmsOriginal(q,preview,last) ? 'confirm' : reviewCommand(q));
    if (choices && !follow) {
      const index = choiceNumber(q, choices.matches.length);
      if (command === 'confirm' || index === 0) {
        setError(tr('Choose one of the items above.', '请先从上面的选项里选一项。'));
        return;
      }
      if (index) { selectChoice(choices.matches[index - 1]); return; }
      if (command === 'cancel' || command === 'skip') { setChoices(null); return; }
      const match = describedChoice(q,choices.matches,day,todayDay);
      if (match) { selectChoice(match); return; }
      if (match === false) {
        setError(tr('Choose one of the items above.', '请先从上面的选项里选一项。'));
        return;
      }
    }
    if (command === 'skip') {
      if (preview) await discardStep();
      else setError(tr('Nothing is waiting for confirmation.', '目前没有待确认的内容。'));
      return;
    }
    const promote = !initial && !preview && !last?.isActionLog && !last?.cancel && priorIntake(q,last?.question);
    if (command === 'confirm' && !promote) {
      if (!preview && record.task?.intent==='water_amount') {
        setError(tr('How many mL of water did you drink?', '这次水喝了多少毫升？'));
      } else if (!preview) setError(tr('Nothing is waiting for confirmation.', '目前没有待确认的内容。'));
      else if (isDestructive) setError(tr('Use the removal button to confirm.', '请核对删除范围，再点上方的删除按钮。'));
      else if (preview.unscaledServing) setError(tr('Choose the serving size first.', '先选择每份对应的用量。'));
      else if (invalidPreview) setError(tr('Check the missing details above.', '请先补全上方标出的信息。'));
      else if (incompleteRecipe) setError(tr('Add the missing nutrients or choose Save recipe draft.', '补全营养值后可以保存常用配方，也可以点「存为配方草稿」。'));
      else if (portionOnly) setError(tr('Check nutrition first or choose Just log the amount.', '请先核对营养值，或点开「只记用量」。'));
      else { await confirm(preview.type); return; }
      proposalTop.current?.scrollIntoView({ block:'start' });
      return;
    }
    if (command === 'cancel') {
      const read = follow && journalAnswer(follow,{rows,allRecords,settings,lang,day,todayDay});
      setPreview(null); setPreviewQueue([]); setChoices(null); setText(follow && !read ? follow : '');
      setStepMeta({ current: 1, total: 1 });
      setSaving(true);
      const response = [tr('Cancelled.', '已取消。'),read?.answer].filter(Boolean).join(' ');
      try { await append(q, { ...read, cancel: true, contextual: !!read, answer:response }); }
      catch (issue) { setError(issue.message); }
      finally { setSaving(false); }
      return;
    }
    let activePreview = preview;
    if (isDestructive) {
      const restriction = narrowRemoval(q, preview);
      if (restriction) {
        if (restriction.cancel) {
          await discardStep();
          setError(tr('Removal cancelled. Specify one item to remove.', '已取消这次删除。请说清楚只要移除哪一项。'));
        } else setPreview(restriction.preview);
        proposalTop.current?.scrollIntoView({ block: 'start' });
        return;
      }
      // Dismiss unconfirmed deletion without removing anything so the user is never trapped.
      setPreview(null);
      setPreviewQueue([]);
      setStepMeta({ current: 1, total: 1 });
      activePreview = null;
    }
    const plan = skill || selecting ? {} : planLocalTurn(q, {
      current: initial ? record : null, preview: activePreview, last: savedTurns(record).at(-1), task: record.task,
      day, todayDay, rows, allRecords, settings, draft, lang, view, localOnly: !config.questions && !config.loading,
    });
    if (choices && !plan.answer?.dayRead && !plan.answer?.mealRead && !plan.answer?.rangeRead) setChoices(null);
    if (plan.invalidLabel) {
      setError(tr('Check the serving size and nutrition values. Your draft is unchanged.', '请核对每份用量和营养值，草稿已保留。'));
      setText(q);
      return;
    }
    if (plan.unavailableVersion) {
      setError(preview ? tr('Finish the current review first.', '请先处理当前核对单。')
        : tr('No other synced version of this item is available here.', '当前记录里没有这项的另一版。'));
      return;
    }
    if (plan.dateIssue) { setError(dateIssue(plan.dateIssue)); return; }
    if (plan.discard) { await discardStep(); return; }
    if (plan.meals) { startQueue(plan.meals, plan.meals[0].initialQuestion, undefined, activePreview); return; }
    if (plan.units) { chooseServing(plan.units); return; }
    if (plan.changes) { await reviewOperations(plan.changes, q, undefined, activePreview); return; }
    if (plan.correction) { correctPortion(plan.correction, q, activePreview); return; }
    if (plan.proposal) { propose(plan.proposal, q, activePreview); return; }
    if (plan.choices) {
      setChoices({ question:q, matches:plan.choices, id:crypto.randomUUID(), logging:plan.logging });
      return;
    }
    const { answer, choice } = plan;
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    const turnId = crypto.randomUUID();
    setPending({ question: q, id: turnId });
    try {
      if (answer) {
        if (plan.revisedPreview) setPreview(plan.revisedPreview);
        else if (plan.missingAmount) setPreview(active=>active && { ...active, items:active.items.map(item=>
          item.id === plan.missingAmount ? {...item,consumed:null,servingFraction:null} : item) });
        await append(q, answer, record, turnId);
        return;
      }
      const { facts, byId, scope, dayRead, mealRead } = context(q, activePreview);
      const countReply = !skill && initial && (!activePreview || ['update', 'append', 'log'].includes(activePreview.type))
        ? foodCountReply(q, [...byId].flatMap(([id, { item, origin }]) =>
          origin === (activePreview ? 'proposal' : 'current') && ['food', 'drink'].includes(item.kind)
            ? [{ id, name: item.name, kind: item.kind, served: item.served }] : []))
        : null;
      if (!choice && !countReply && !config.questions) throw new Error(tr('AI is offline. Saved portions and local edits are available.', 'AI 暂不可用，仍可查已记份量、修改记录。'));
      const history = savedTurns(record).filter(turn => turn.contextual && turn.task === skill?.id &&
        (turn.revision ?? '') === (record.revision ?? '')).slice(-4).map(({ question, original, answer }) => ({
          question: original && original !== question ? (original + '\n' + question).slice(-600) : question, answer,
        }));
      const raw = choice || countReply || await api('/ask', {
        method: 'POST', signal: controller.signal, body: {
          question: q, facts, history, scope,
          ...(skill ? { skill: JSON.stringify({ instruction: skill.instruction, fields: prompts }) } : {}),
        },
      });
      if (controller.signal.aborted) return;
      const resumedWater = !activePreview && !initial && !skill && resumeWaterAnswer(q, record.task, raw, { day, todayDay, lang });
      if (resumedWater?.type === 'log') { propose(resumedWater, q, activePreview); return; }
      const reply = resumedWater || raw;
      if (!selecting && reply.cancel) { setPreview(null); setPreviewQueue([]); }
      const hasWrite = reply.change || reply.action || reply.waterChoice || reply.labelUpdate || reply.removeItem || reply.deleteEntry || reply.operations?.length;
      if (hasWrite) {
        const result = selecting ? variantReply(activePreview, q, reply) : reply;
        if (!result) throw new Error(tr('Could not verify this product. Your draft is unchanged.', '暂时无法核对这款产品，已保留原草稿。'));
        const list = await resolveOperations(result, byId, (kind, note) => api('/estimate', {
          method: 'POST', signal: controller.signal, body: { kind, note, source: 'text' },
        }), settings, lang, activePreview ? undefined : record.task);
        if (controller.signal.aborted) return;
        if (!list.length) throw new Error(tr('Which item and portion do you mean?', '请说一下具体是哪一项、多少份。'));
        const resumed = !activePreview && continuedLogDay(q, record.task, reply, day, todayDay);
        if (resumed) for (const op of list) if (op.type === 'log') {
          op.day = resumed;
          op.period = record.task.period;
          if (list.length === 1) op.sourceTurn = record.task.sourceTurn;
        }
        if (activePreview && list.length === 1 && (recipeOnly || selecting) && list[0].type === activePreview.type) {
          const replacement = list[0].items[0];
          propose({ ...activePreview, ...list[0], unscaledServing: null, items: [{ ...replacement,
            gramsPerUnit: replacement.gramsPerUnit ?? (replacement.unit === supplement.unit ? supplement.gramsPerUnit : undefined) }] }, q, activePreview);
        } else {
          await reviewOperations(list, q, turnId, activePreview);
        }
        return;
      }
      const excludesCurrent = facts.some(fact => fact.id === 'day-including-current');
      const evidence = (reply.ids ?? [])
        .map(id => facts.find(fact => fact.id === id))
        .map(fact => formatFactForUser(fact, lang, byId.get(fact?.id), excludesCurrent))
        .filter(Boolean);
      const requested = reply.notFoundDrink && logDate(q, day, todayDay);
      if (requested?.issue) throw new Error(dateIssue(requested.issue));
      const requestedDay = requested?.day;
      const anchor = !skill && reply.contextual && !reply.task && !reply.notFoundDrink
        ? { ...(dayRead && {dayRead}), ...(mealRead && {mealRead}) } : {};
      await append(q, { ...reply, ...anchor, evidence, ...(requestedDay && { requestedDay }) }, record, turnId);
    } catch (issue) {
      if (!controller.signal.aborted) {
        setError(issue.message);
        if (!skill) {
          setText(current => current || q);
          const unavailable = !config.questions || issue.status === 0 || issue.status >= 500 || issue.invalidResponse;
          const manual = unavailable && !initial && !preview && onManualLog && manualLogRequest(q,view);
          const requested = manual && logDate(q,day,todayDay);
          if (requested?.issue) setError(dateIssue(requested.issue));
          else if (manual) setError(tr('Couldn’t match this entry.', '这句暂时没识别出来。'));
          setRetry({ question:q, id:turnId, ...(manual && !requested.issue && { kind:manual, day:requested.day }) });
        }
      }
    }
    finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) { setBusy(false); setPending(null); }
    }
  }

  const recipeOnly = preview?.type === 'supplement_preset';
  const isDrinkPreset = preview?.type === 'preset' && preview.items.length === 1 && preview.items[0].kind === 'drink';
  const supplement = (recipeOnly || preview?.type === 'log') && preview.items.length === 1 && preview.items[0].kind === 'supplement'
    ? preview.items[0] : null;
  const variants = supplement && config.questions ? taskFor(preview).candidates ?? [] : [];
  const incompleteRecipe = recipeOnly && !readyRecipe(supplement);
  const portionOnly = ['log', 'append'].includes(preview?.type) &&
    preview.items.some(item => item.kind === 'supplement' && missingNutrients(item).length > 0);
  const offerRecipe = supplement && !recipeOnly && !portionOnly && !supplement.recipeId && onSaveSupplementPreset;
  // An untouched manual row belongs to the meal summary, never to the change history.
  const changes = preview?.type === 'update' && preview.manual
    ? preview.items.filter(item => !preview.beforeItems.includes(item)) : preview?.items ?? [];
  const pendingZero = record.pending && preview?.type === 'update' && changes.some(item => pendingDecision(item) === 'delete_entry');
  const invalidPreview = preview && !['delete_entry', 'remove_item'].includes(preview.type) &&
    (preview.type === 'preset'
      ? (isDrinkPreset ? !canSaveDrink(preview.items[0]) : !canSaveMealPreset(preview.items))
      : recipeOnly ? !preview.items.every(validEntry) : !changes.length || pendingZero || !changes.every(item =>
        preview.type === 'update' && (record.pending || item.consumed === 0 && !preview.manual) ? validEntry(item) : hasIntake(item)));
  const reviseSupplement = updated => {
    setError('');
    const changedProduct = updated.name !== supplement.name || updated.label !== supplement.label ||
      updated.nutrition !== supplement.nutrition;
    setPreview(prev => ({ ...prev, items: [updated], ...(changedProduct && { candidates:undefined, lookupStatus:undefined }) }));
  };

  function chooseServing(units) {
    const values = perServing(preview.unscaledServing, units);
    if (values) setPreview(current => ({ ...current, unscaledServing: null, items: [withUnitValues(current.items[0], values)] }));
  }

  async function confirm(type) {
    if (busy || saving || invalidPreview) return;
    setSaving(true); setError('');
    const item = changes[0];
    const hasMoreSteps = previewQueue.length > 0;
    try {
      let message;
      let revised = record;
      let confirmingDrink = false;
      let entry;
      if (type === 'supplement_preset') {
        const recipe = { ...recipeFromItem(item), draft: !readyRecipe(item) };
        await preview.once('recipe', () => onSaveSupplementPreset(item.sportsKind, recipe));
        message = item.name + ' · ' + (recipe.draft ? tr('Recipe draft saved. No intake logged.', '已存为配方草稿，未计入日记。')
          : tr('Recipe saved. No intake logged.', '已保存常用配方，未计入日记。'));
      } else if (type === 'delete_entry') {
        if (draft) { await save({ ...record, items: [], removedItemIds: items.map(i => i.id) }); back(); return; }
        const targetRow = preview.target?.origin === 'saved' ? preview.target.row : record;
        if (!onDeleteEntry || !targetRow?.id) throw new Error(tr('Could not delete this entry from here.', '当前页面无法直接删除这条记录。'));
        await preview.once('remove', () => onDeleteEntry(targetRow));
        if (initial) { setPreview(null); return; }
        message = tr(`Deleted “${targetRow.name}”.`, `已删除「${targetRow.name}」。`);
      } else if (type === 'remove_item') {
        const saved = preview.target?.origin === 'saved';
        const source = saved ? preview.target.row : record;
        const removedItemIds = preview.items.map(i => i.id);
        const remaining = recordItems(source).filter(value => !removedItemIds.includes(value.id));
        if (!remaining.length || remaining.length + removedItemIds.length !== recordItems(source).length)
          throw new Error(tr('Review the changed entry first.', '记录有变动，请重新核对。'));
        const next = {
          ...source, items: remaining, ...(draft && {removedItemIds}), revision: crypto.randomUUID(),
          kind: remaining.length === 1 ? remaining[0].kind : 'both',
          name: mealName(remaining, { lang, previous: source }),
        };
        if (saved) entry = await preview.once('remove', () => onReplaceRow(source, next));
        else revised = next;
        const names = preview.items.map(i => i.name).join(lang === 'zh' ? '、' : ', ');
        message = tr(`Removed ${names} from this meal.`, `已从这餐移除「${names}」。`);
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
          entry = await preview.once('log', () => onLog(copies, preview.day, undefined, preview.period));
          message = tr(`Logged ${copies.map(i => i.name).join(', ')}.`, `已记录${copies.map(i => i.name).join('、')}。`);
        }
      } else if (type === 'preset') {
        const singleDrink = preview.items.length === 1 && preview.items[0].kind === 'drink';
        if (singleDrink) {
          await preview.once('preset', () => onPreset(item));
          message = tr(`Added ${item.name} to My usuals. Tap it to log one.`, `已把${item.name}存入「我的常用」，点一下就能记一杯。`);
        } else {
          if (!onSaveMealPreset) throw new Error(tr('Could not save this meal usual right now.', '暂时无法保存这条常用餐食。'));
          const title = mealName(preview.items, { lang });
          await preview.once('preset', () => onSaveMealPreset(preview.items, title));
          message = tr(`Added ${title} to My usuals. Tap it to log again.`, `已把「${title}」存入「我的常用」，点一下就能再记。`);
        }
      } else if (type === 'log') {
        const shortcut = offerRecipe && alsoSaveSuppPreset
          ? { ...recipeFromItem(supplement), draft: !readyRecipe(supplement) } : undefined;
        entry = await preview.once('log', () => onLog(preview.items, preview.day, shortcut, preview.period,preview.sourceTurn ?? preview.turnId));
        message = tr(`Logged ${preview.items.map(i => i.name).join(', ')}.`, `已记录${preview.items.map(i => i.name).join('、')}。`);
        if (shortcut) message += shortcut.draft ? tr(' Recipe draft saved.', '配方已存为草稿。') : tr(' Recipe saved.', '已保存常用配方。');
      } else {
        const oldName = (preview.beforeItems?.find(row => row.id === item.id) ?? preview.before)?.name;
        message = oldName && oldName !== item.name
          ? tr(`Changed ${oldName} to ${item.name} · ${portionText(item)}.`, `已把「${oldName}」改为「${item.name}」，共 ${portionText(item)}。`)
          : tr(`Updated ${item.name} to ${portionText(item)}.`, `已把${item.name}改为${portionText(item)}。`);
        if (changes.length > 1) {
          const names = changes.map(i => i.name + ' ' + portionText(i)).join(lang === 'zh' ? '、' : ', ');
          message = tr('Updated ', '已更新') + names + tr('.', '。');
        }
        if (preview.target?.origin === 'saved') {
          const before = preview.target.row;
          entry = await preview.once('edit', () => {
            if (changes.length === 1) return onEdit(before, item);
            const next = applyUpdates(before,changes);
            if (!next) throw new Error(tr('This entry changed. Please review it again.', '记录有变动，请重新核对。'));
            return onReplaceRow(before,next);
          });
        } else {
          revised = applyUpdates(record, changes);
          if (!revised) throw new Error(tr('This item is no longer available.', '当前记录里找不到这项。'));
          if (record.pending && pendingDecision(item) === 'confirm') {
            confirmingDrink = true;
            revised = { ...revised, pending: false, remindAt: null };
            if (alsoSavePreset && canSaveDrink(item)) message += tr(' Drink shortcut saved.', '已存为常用饮品。');
          }
        }
      }
      const task = type === 'supplement_preset' && readyRecipe(item)
        ? { intent: 'recipe_saved', kind: item.sportsKind, product: item.name } : null;
      if (entry?.day && entry.day !== day) message = entry.day + ' · ' + message;
      const meal = type === 'update' && (entry ?? revised);
      const summary = meal?.items?.length > 1 && !meal.pending
        ? tr('Meal total ', '整餐合计 ') + proposalSummary(meal.items, lang)
        : (type === 'log' || type === 'append' || (type === 'update' && !revised.pending))
          ? proposalSummary(preview.items, lang) : '';
      const next = withTurn(preview.question, { answer: summary ? message + '\n' + summary : message,
        entryId:entry?.id, entryRevision:entry?.revision,
        original: preview.initialQuestion !== preview.question ? preview.initialQuestion : undefined,
        contextual: true, isActionLog: true, task }, revised,
        type === 'preset' && preview.type === 'log' ? undefined :
          type === 'log' && preview.sourceTurn ? 'reply-' + preview.sourceTurn : preview.turnId);
      if (confirmingDrink) {
        const tag = alsoSavePreset && canSaveDrink(item) ? drinkPreset(item) : undefined;
        const saved = await preview.once('pending', () => onConfirmPending(next, !hasMoreSteps, record, tag));
        if (!hasMoreSteps) { onLeave?.({ text:'' }); return; }
        const current = saved?.id === next.id ? saved : next;
        setRecord(current);
        advanceQueue(current);
        return;
      }
      const updated = await update(next);
      if (type === 'preset' && preview.type === 'log') {
        setPreview({ ...preview, shortcutSaved: true });
      } else {
        advanceQueue(updated, entry);
      }
    } catch (issue) { setError(issue.message); }
    finally { setSaving(false); }
  }

  const turns = savedTurns(record).filter(turn => turn.task === skill?.id);
  const drinkOnly = items.length === 1 && ['drink', 'water'].includes(items[0].kind);
  const [sports, sportsUnit] = supplementNames[view]?.[lang] ?? [];
  const past = !!todayDay && day !== todayDay;
  const { examples, templates, hint } = askPrompts({
    localOnly: !config.questions && !config.loading, initial: initial && record, drinkOnly, items, past, view, settings, sports, sportsUnit, tr,
  });
  const hasDraft = !!text.trim() && text !== selectedTemplate;
  const fillTemplate = value => {
    setSelectedTemplate(value);
    setText(value);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(value.length, value.length);
    });
  };

  const labels = {
    update: record.pending && pendingDecision(preview?.items[0] ?? {}) === 'pending' ? tr('Update pending drink', '更新待确认饮品') : record.pending ? tr('Confirm drink', '确认饮用量') : draft ? tr('Apply to preview', '应用到草稿') : tr('Confirm change', '确认修改'),
    preset: isDrinkPreset ? tr('Save drink usual', '存为常用饮品') : tr('Save as usual', '存为常用'),
    log: tr('Save to journal', '保存到日志'),
    append: initial ? tr('Add to this meal', '加入这餐') : tr('Save to journal', '保存到日志'),
  };

  const title = skill
    ? skill.name
    : <span className="ask-head-title"><AskMark />Ask AI</span>;

  const deleteName = preview?.target?.row?.name || record.name || preview?.items[0]?.name;
  const removedNames = preview?.items.map(item => item.name).join(lang === 'zh' ? '、' : ', ');
  const isDestructive = preview?.type === 'delete_entry' || preview?.type === 'remove_item';
  const upcoming = previewQueue[0];
  const nextLabel = upcoming && ({
    update: tr('Edit', '修改'), log: tr('Log', '记录'), append: tr('Add', '添加'),
    preset: tr('Save usual', '存为常用'), supplement_preset: tr('Save recipe', '保存配方'),
    remove_item: tr('Remove', '移除'), delete_entry: tr('Review removal', '核对删除'),
  })[upcoming.type];
  const heading = !preview ? '' : isDestructive ? tr('Review removal', '确认移除')
    : preview.type === 'update' ? tr('Review changes', '核对修改')
    : preview.type === 'preset' ? (isDrinkPreset ? tr('Drink usual', '常用饮品') : tr('Meal usual', '常用餐食'))
    : recipeOnly ? tr('Supplement recipe', '补剂配方')
    : tr('Review entry', '核对记录');
  const welcome = !skill && !preview && !choices && !turns.length && !pending && ready && !error && (!initialQuestion || seeded.current);
  const confirmedRows = rows.filter(r => !r.pending);
  const dayTotal = summarize(confirmedRows);
  const totalText = metric => number(metric.value) + (metric.known < metric.total ? '*' : '');
  const daySummaryText = confirmedRows.length
    ? [
      past ? day : tr('Today', '今天'),
      dayTotal.kcal.known ? `${totalText(dayTotal.kcal)} ${nutrientUnit('kcal', lang)}` : null,
      dayTotal.protein.known ? `${tr('Protein ', '蛋白 ')}${totalText(dayTotal.protein)} g` : null,
    ].filter(Boolean).join(' · ')
    : `${past ? day : tr('Today', '今天')} · ${tr('No entries yet', '暂无记录')}`;
  const canClear = !initial && !skill && !busy && !saving && (turns.length > 0 || !!preview || !!choices);
  const canOfferUsualOnLog = preview?.type === 'log' && !preview.shortcutSaved && !supplement &&
    (preview.items.length === 1 && preview.items[0].kind === 'drink'
      ? canSaveDrink(preview.items[0])
      : !!onSaveMealPreset && canSaveMealPreset(preview.items));

  return <section className="screen conversation">
    <Top title={welcome && view === 'day' ? <span className="ask-head-title">Ask AI</span> : title} back={leave} backDisabled={saving} backText={tr('Close', '关闭')}
      action={canClear && <button type="button" className="text chat-new-btn" aria-label={tr('New chat', '新对话')} onClick={clearChat}>
        <MessageSquarePlus size={18} /><span>{tr('New chat', '新对话')}</span>
      </button>} />
    {onNutrition && <button type="button" className="day-context chat-status-bar" disabled={saving} onClick={() => onNutrition(leave)}>
      <span>{daySummaryText}</span>{tr('Nutrition', '营养详情')}<ChevronRight size={15} />
    </button>}
    {initial && <div className="detail-ask-head">
      <h2>{record.name}</h2>
      <ContextStrip record={record} day={day} todayDay={todayDay} lang={lang} tr={tr} />
    </div>}
    {!initial && view !== 'day' && <Meta>{day} · {sports ?? (view === 'food' ? tr('Food', '食物') : view === 'water' ? tr('Water', '饮水') : tr('Drinks & training', '饮品与训练补给'))}</Meta>}
    {skill && <Meta>{skill.purpose}</Meta>}
    {skill && config.questions && <SkillFacts data={context()} />}

    {welcome && <AskWelcome examples={examples} templates={templates} hasDraft={hasDraft} disabled={!ready || busy || saving}
      ask={ask} fill={fillTemplate} isDay={view === 'day'} past={past} />}

    <ChatThread turns={turns} opened={opened.current} todayDay={todayDay} allRecords={allRecords}
      onOpenEntry={onOpenEntry} pending={pending} choices={choices} preview={preview} proposalTop={proposalTop}
      disabled={busy || saving} canCapture={config.ai} finishDrink={onOpenCapture && finishDrink}
      onNote={initial && toggleNote} ask={ask} selectChoice={selectChoice} cancelChoice={() => { setError(''); setChoices(null); }}>
      {preview && <ChatTurn anchor={proposalTop} status="preview" key={preview.turnId}
          recent question={preview.question} original={preview.initialQuestion} actions={
        <div className="proposal-body stack">
          {preview.unscaledServing ? <ServingChoice item={preview.items[0]} values={preview.unscaledServing}
            use={chooseServing} cancel={() => setPreview(p => ({ ...p, unscaledServing:null }))} />
          : isDestructive ? (
            <div className="stack">
              <h2>
                {preview.type === 'remove_item'
                  ? tr(`Remove ${removedNames} from this meal?`, `从这餐移除「${removedNames}」？`)
                  : draft ? tr('Clear every item in this draft?', '清空本次草稿里的全部项目？') : tr(`Delete the entire entry “${deleteName}”?`, `删除整笔「${deleteName}」记录？`)}
              </h2>
              <div className="removal-lines">{preview.items.map(item => <div className="row" key={item.id}>
                <span>{item.name}</span><small>{portionText(item, lang)}</small>
              </div>)}</div>
              <button className="primary danger" disabled={busy || saving} onClick={() => confirm(preview.type)}>
                <Trash2 size={17} />
                {preview.type === 'remove_item'
                  ? tr(`Remove ${removedNames}`, `确认移除${removedNames}`)
                  : draft ? tr('Clear draft items', '清空草稿项目') : tr('Delete entire entry', '确认删除整笔记录')}
              </button>
              <button className="text" disabled={busy || saving} onClick={discardStep}>
                {tr('Keep entry', '保留记录')}
              </button>
            </div>
          ) : <>
            {supplement && <>
              {recipeOnly && <Meta>{tr('Recipe only. This does not log intake.', '只保存配方，不计入当天摄入。')}</Meta>}
              <SupplementRecipe key={supplement.id} item={supplement} change={reviseSupplement} disabled={busy || saving}
                ai={config.ai} log={!recipeOnly} status={preview.lookupStatus} review variants={variants} choose={ask} />
            </>}
            {!supplement && <MealProposal preview={preview} ai={config.ai} pending={record.pending} current={initial && record} disabled={busy || saving}
              change={items => { setError(''); setPreview(current => ({ ...current, items })); }} />}
            {invalidPreview && <Meta>{pendingZero
              ? tr('Enter an amount above zero. If you had none, return to the pending drink to remove it.', '请输入大于 0 的饮用量。如果没喝，可以返回删除这杯待确认饮品。')
              : !changes.length ? tr('Choose an item and change its portion.', '点选项目，填写实际用量。')
              : preview.type === 'preset'
              ? (isDrinkPreset
                ? tr('Add the cup size and calories to save this shortcut.', '补充整杯容量和热量后，就可以存为常用。')
                : tr('Check the food name and portion to save this usual.', '请核对食物名称和份量后存为常用。'))
              : tr('Check the name, amount and nutrition.', '请核对名称、本次用量和营养数值。')}</Meta>}
            {record.pending && preview.type === 'update' && pendingDecision(preview.items[0]) === 'confirm'
              && !previewQueue.some(step => step.type === 'preset') && canSaveDrink(preview.items[0]) && (
              <label className="check">
                <input type="checkbox" checked={alsoSavePreset} onChange={e => setAlsoSavePreset(e.target.checked)} />
                {tr('Also save as a drink shortcut', '同时存为常用饮品')}
              </label>
            )}

            {offerRecipe && (
              <label className="check">
                <input type="checkbox" checked={alsoSaveSuppPreset} onChange={e => setAlsoSaveSuppPreset(e.target.checked)} />
                {readyRecipe(supplement) ? tr('Save as my usual supplement recipe', '存为我的常用配方')
                  : tr('Also save a recipe draft', '另存为配方草稿')}
              </label>
            )}

            {preview.type === 'preset' && <Meta>{tr('Usual only. No intake logged.', '只保存为常用，不计入当天摄入。')}</Meta>}
            {preview.uncertainties?.[0] && <Meta>{preview.uncertainties[0]}</Meta>}

            {preview.day && (preview.changedDay || preview.day !== todayDay || preview.day !== day || preview.period) &&
              <Meta>{tr('Logging to ' + preview.day, '记入 ' + preview.day)} {periodName(preview.period,lang)}</Meta>}
            {portionOnly ? <AmountOnlyLog disabled={busy || saving || invalidPreview} onLog={() => confirm(preview.type)} />
              : incompleteRecipe ? hasRecipeData(supplement) && <button className="text recipe-draft" disabled={busy || saving || invalidPreview}
                onClick={() => confirm(preview.type)}>{tr('Save recipe draft', '存为配方草稿')}</button> :
            <button className="primary" disabled={busy || saving || invalidPreview} onClick={() => confirm(preview.type)}>
              <Check size={17} />
              {recipeOnly ? tr('Save recipe only', '只保存常用配方')
                : preview.type === 'preset' && preview.items[0].estimateTier === 'category_estimate'
                  ? tr('Save reference shortcut', '按常规参考存为常用')
                  : preview.type === 'preset' && preview.items[0].referenceRecipe
                    ? tr('Save this order as a shortcut', '按此规格存为常用')
                    : labels[preview.type]}
            </button>}
            <div className="row proposal-other">
              <button className="text" disabled={busy || saving} onClick={discardStep}>
                {stepMeta.total > 1 ? tr('Skip this step', '跳过这步') : tr('Discard', '放弃')}
              </button>
              {canOfferUsualOnLog && <button className="text" disabled={busy || saving} onClick={() => confirm('preset')}>
                {preview.items.length === 1 && preview.items[0].kind === 'drink' ? tr('Save drink usual', '存为常用饮品') : tr('Save as usual', '存为常用')}
              </button>}
            </div>
          </>}
        </div>}>
          <div className="row">
            <h2>{heading}</h2>
            {stepMeta.total > 1 && <span className="step-badge">{tr(`Step ${stepMeta.current} of ${stepMeta.total}`, `第 ${stepMeta.current} / ${stepMeta.total} 步`)}</span>}
          </div>
          {nextLabel && <small className="next-review">{tr('Next', '下一步')} · {nextLabel} {upcoming.items[0]?.name}</small>}
      </ChatTurn>}
    </ChatThread>

    <div ref={latest} className="chat-end" />
    <form className={skill ? 'skill-form' : 'chat-composer'} onSubmit={e => { e.preventDefault(); void ask(text); }}>
      {preview && previewQueue.length > 0 && <div className="row chat-pending-banner" role="status">
        <span>{tr(`${previewQueue.length} more waiting`, `还有 ${previewQueue.length} 项待确认`)}
          {nextLabel && ` · ${tr('Next', '下一步')} ${nextLabel} ${upcoming.items[0]?.name ?? ''}`}</span>
        <button type="button" className="text" disabled={busy || saving} onClick={discardAll}>
          {tr('Discard all', '全部放弃')}
        </button>
      </div>}
      {error && <div className="row error chat-inline-notice" role="alert"><span>{error}</span>
        <div className="row">
          {retry && <button type="button" className="text" onClick={() => ask(retry.question)}>
            {tr('Retry last request', '重试上一句')}</button>}
          {retry?.kind && <button type="button" className="text" onClick={() => onManualLog(retry, entry => finishEntry(retry, entry))}>
            {tr('Log manually', '手动记录')}</button>}
          <button type="button" className="icon" aria-label={tr('Dismiss message', '关闭提示')} onClick={() => setError('')}>
            <X size={16} />
          </button>
        </div>
      </div>}
      {skill && !config.questions && !busy ? <Meta>{config.loading ? tr('Checking connection…', '正在检查连接…')
        : tr('Skills are unavailable. Previous answers are shown above.', '技能暂不可用，已有回答仍可查看。')}</Meta> : skill ? <>
        {skill.fields.map(field => <label key={field.id}>{field.label}{field.required && tr(' (required)', '（必填）')}
          <input required={field.required} pattern={field.required ? '.*\\S.*' : undefined} maxLength={200}
            placeholder={field.placeholder} value={prompts[field.id] ?? ''} onChange={e => setPrompts({ ...prompts, [field.id]: e.target.value })} />
        </label>)}
        {busy ? <button key="stop" type="button" className="secondary" onClick={stop}>{tr('Stop', '停止')}</button>
          : <button key="run" type="submit" className="primary" disabled={!config.questions}>{tr('Run skill', '运行技能')}</button>}
      </> : <>
        {!error && !config.questions && !config.loading && <Meta>{tr('Offline. You can still check totals and edit portions.', '离线时仍能查已记数值、调整份量。')}</Meta>}
        {!welcome && !initial && !preview && !choices && !busy && !error && ready && examples.length > 0 && (
          <div className="chat-quick-strip" role="group" aria-label={tr('Quick prompts', '快捷提问')}>
            {examples.map(q => <button key={q} type="button" disabled={saving} onClick={() => ask(q)}>{q}</button>)}
          </div>
        )}
        <div className="ask-field" data-waiting={busy}>
          <AskText inputRef={inputRef} text={text} change={value => { setSelectedTemplate(''); setText(value); }} send={() => ask(text)}
            hint={preview ? tr('Ask or make a change', '继续问或改内容') : hint} />
          {busy ? <button key="stop" type="button" className="primary ai-send" onClick={stop}>
            <Square size={14} fill="currentColor" /><span className="sr-only">{tr('Stop', '停止')}</span></button>
            : <button key="send" type="submit" className="primary ai-send" disabled={!ready || config.loading || saving || !text.trim()}>
              <ArrowUp size={22} /><span className="sr-only">{tr('Send', '发送')}</span></button>}
        </div>
      </>}
    </form>
  </section>;
}
