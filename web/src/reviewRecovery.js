import { useLayoutEffect } from 'react';
import { validEntry } from '../shared/entry-input.js';
import { confirmationSteps } from '../shared/conversation.js';
import { periodName, validJournalDay } from '../shared/journal-date.js';
import { supplementTypes } from '../shared/supplements.js';

// Keep only uncommitted new meals in this tab. Never serialize unsent
// input, action targets, previously confirmed steps or callbacks.
const key = 'fittwin-journal-review-v1';
const snapshot = ({ day, period, items, question, initialQuestion, turnId, sourceTurn, afterTurnIndex, uncertainties,
  candidates, lookupStatus, unscaledServing, changedDay }) => ({
  day, period:periodName(period), items, question, initialQuestion, turnId, sourceTurn, afterTurnIndex, uncertainties,
  candidates, lookupStatus, unscaledServing, changedDay,
});

export function clearReview() {
  try { window.sessionStorage.removeItem(key); } catch { /* Optional browser storage. */ }
}

// A tab may have captured its checkpoint just before another tab committed
// this step. Check stored IDs before offering to resume on the home screen.
export function unsavedReview(saved, entries) {
  const ids = new Set(entries.map(entry=>entry.id));
  const [first,...rest] = [saved.preview,...saved.previewQueue]
    .filter(step=>!ids.has('ask-' + (step.sourceTurn ?? step.turnId)));
  if (!first) return null;
  const total = saved.stepMeta.total;
  return { preview:{ ...first, question:first.question ?? first.initialQuestion,
    turnId:first.turnId ?? crypto.randomUUID(), once:confirmationSteps() },
    previewQueue:rest, stepMeta:{current:total-rest.length,total} };
}

export function readReview(account, today) {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(key));
    if (!saved || saved.account !== account || !validJournalDay(saved.viewDay, today)) return null;
    const [review,...queue] = [saved.review,...(saved.queue ?? [])].map(snapshot);
    if (typeof review.question !== 'string' || typeof review.turnId !== 'string' ||
        queue.some(step=>typeof step.initialQuestion !== 'string')) return null;
    for (const step of [review,...queue]) {
      if (!validJournalDay(step.day,today) || !Array.isArray(step.items) || !step.items.length ||
          !step.items.every(item => validEntry(item) && (['food','drink','water'].includes(item.kind) ||
            (item.kind === 'supplement' && Object.hasOwn(supplementTypes,item.sportsKind))))) return null;
    }
    const current = Number.isSafeInteger(saved.current) && saved.current > 0 ? saved.current : 1;
    return { viewDay:saved.viewDay, preview:{ ...review, type:'log', once:confirmationSteps() },
      previewQueue:queue.map(step=>({...step,type:'log'})), stepMeta:{current,total:current+queue.length} };
  } catch { return null; }
}

export function useReviewRecovery(account, viewDay, enabled, preview, queue, current = 1) {
  useLayoutEffect(() => {
    if (!enabled) return;
    clearReview();
    const pending = queue ?? [];
    if ([preview,...pending].some(step=>step?.type !== 'log' || step.target || step.shortcutSaved) ||
        pending.some(step=>!step.initialQuestion)) return;
    function checkpoint(event) {
      if (event.persisted) return;
      try {
        const data = JSON.stringify({ account, viewDay, review:snapshot(preview), queue:pending.map(snapshot), current },
          (name,value) => ['photo','photos','text','conversation'].includes(name) ? undefined : value);
        if (data.length <= 65536) window.sessionStorage.setItem(key, data);
      } catch { /* Storage can be blocked or full. The in-memory review stays usable. */ }
    }
    window.addEventListener('pagehide', checkpoint);
    return () => window.removeEventListener('pagehide', checkpoint);
  }, [account, viewDay, enabled, preview, queue, current]);
}
