import { useCallback, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { askOrigin } from './askPassage.js';
import { captureSheet, playPageMotion } from './pageMotion.js';
import { canAnimate } from './motion.js';

const visiblePage = () => document.querySelector('.journal > [data-journal-page]:not([hidden]), .journal > .journal-home:not([hidden])');

// One browser entry stands for the whole in-memory stack, including More.
// It never contains a record, draft, photo or chat message.
function usePanelHistory(depth) {
  const session = useRef(null);
  const count = useRef(0);
  const returning = useRef(false);
  const sync = useCallback(() => {
    const history = window.history;
    const id = session.current;
    if (returning.current) return;
    if (!count.current) {
      if (history.state?.journalScreen === id) {
        returning.current = true;
        history.back();
      }
    } else if (history.state?.journalScreen === id) {
      if (history.state.journalDepth !== count.current) {
        history.replaceState({ ...history.state, journalDepth: count.current }, '');
      }
    } else {
      history.replaceState({ ...history.state, journalBase: id, journalDepth: 0 }, '');
      history.pushState({ ...history.state, journalScreen: id, journalDepth: count.current }, '');
    }
  }, []);

  useLayoutEffect(() => {
    const history = window.history;
    const previous = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    const id = session.current = crypto.randomUUID();
    const state = { ...history.state };
    for (const key of ['journalBase', 'journalScreen', 'journalDepth', 'journalMore']) delete state[key];
    if (history.state && Object.keys(state).length !== Object.keys(history.state).length) history.replaceState(state, '');

    const onPop = event => {
      if (history.state?.journalBase !== id) return;
      if (history.state.journalScreen !== id) {
        const programmatic = returning.current;
        returning.current = false;
        if (!programmatic && count.current) {
          const page = visiblePage();
          const dismiss = [...page.querySelectorAll('dialog[open] [data-panel-back]')].at(-1) ??
            page.querySelector('[data-camera-back]') ?? page.querySelector('[data-page-back]');
          // Use the same close action as the visible button. It may stay on
          // the page, e.g. while saving or after refusing to discard an edit.
          // Native history gestures can finish drawing the previous screen
          // before popstate. Keep this flag local to this synchronous dispatch,
          // including the case where the user declines a discard prompt.
          if (event.hasUAVisualTransition) page.dataset.nativeBack = '';
          try {
            flushSync(() => dismiss?.click());
          } finally {
            delete page.dataset.nativeBack;
          }
        }
      }
      // Re-arm if needed, including a new page opened during history.back().
      sync();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      history.scrollRestoration = previous;
      if (!returning.current && history.state?.journalScreen === id) history.back();
    };
  }, [sync]);

  useLayoutEffect(() => {
    count.current = depth;
    sync();
  }, [depth, sync]);
}

// Only a change of page identity moves the viewport. Content changes on a
// page (including an in-flight save) must not restart motion or steal focus.
export function useJournalNavigation(pages, moreOpen) {
  const current = pages.at(-1)?.key;
  const active = useRef(null);
  const positions = useRef(new Map());
  const leaving = useRef({ y: 0 });
  const motion = useRef(null);
  const trigger = useRef(null);
  usePanelHistory(pages.length || Number(moreOpen));

  // Touch browsers can dispatch a click without focusing its button. Keep
  // the trigger only for that event, so a later automatic redirect ignores it.
  const rememberTrigger = useCallback(event => {
    const button = event.target.closest('button');
    trigger.current = button;
    queueMicrotask(() => { if (trigger.current === button) trigger.current = null; });
  }, []);

  const rememberPosition = useCallback(type => {
    const y = window.scrollY;
    leaving.current = { y, interrupted: motion.current?.sample?.() };
    if (!type) return;
    const focused = trigger.current ?? document.activeElement;
    const menu = document.querySelector('.journal-home > .more-sheet[open]');
    if (menu && canAnimate()) leaving.current.sheet = captureSheet(menu);
    let button = focused?.matches('button') && active.current?.el.contains(focused) ? focused : null;
    if (menu) button = document.querySelector('.dock-more');
    if (type === 'ask' && focused?.closest('.quick-ask')) button = document.querySelector('.ask-wordmark');
    positions.current.set(active.current?.key, {
      origin: type === 'ask' ? askOrigin(button) : undefined,
      y, button,
    });
  }, []);

  useLayoutEffect(() => {
    const prior = active.current;
    const page = visiblePage();
    const next = { el: page, key: current, depth: pages.length, type: pages.at(-1)?.type };
    active.current = next;
    if (!prior || prior.key === current) return;
    const saved = positions.current.get(current);
    const origin = positions.current.get(prior.key)?.origin;
    for (const key of positions.current.keys()) {
      if (key === current || (key && !pages.some(item => item.key === key))) positions.current.delete(key);
    }
    const heading = page.querySelector('.screen-bar h1, .brand h1');
    const target = saved?.button?.isConnected && !saved.button.disabled ? saved.button : heading;
    target?.focus({ preventScroll: true });
    window.scrollTo(0, saved?.y ?? 0);
    const transition = prior.el.hasAttribute('data-native-back') ? null
      : playPageMotion(prior, next, leaving.current, saved?.origin ? askOrigin() ?? saved.origin : origin);
    leaving.current = { y: 0 };
    motion.current = transition;
    return () => {
      transition?.cleanup?.();
      motion.current = null;
    };
  }, [current]);

  return { rememberPosition, rememberTrigger };
}
