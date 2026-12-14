import { useCallback, useLayoutEffect, useRef } from 'react';
import { askOrigin, playPassage } from './askPassage.js';

// The journal keeps underlying screens mounted, including their inputs and
// photo drafts. The browser only needs to know whether an overlay is open.
// Its history never contains meal data, photos, or chat text.
export function useJournalNavigation(pages) {
  const current = pages.at(-1)?.key;
  const inChat = pages.at(-1)?.type === 'ask';
  const active = useRef();
  const positions = useRef(new Map());
  const returning = useRef(false);
  const session = useRef(null);
  const rememberPosition = useCallback(type => {
    const element = document.activeElement;
    positions.current.set(active.current, {
      origin: type === 'ask' ? askOrigin() : undefined,
      y: window.scrollY,
      button: element?.matches('button') ? element : null,
    });
  }, []);

  useLayoutEffect(() => {
    if (!inChat) return;
    const theme = document.querySelector('meta[name="theme-color"]');
    if (!theme) return;
    const previous = theme.content;
    theme.content = '#ffffff';
    return () => { theme.content = previous; };
  }, [inChat]);

  useLayoutEffect(() => {
    const history = window.history;
    session.current ??= crypto.randomUUID();
    const id = session.current;
    const previous = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    const onPop = () => {
      if (history.state?.journalBase !== id) return;
      const leaving = returning.current;
      returning.current = false;
      if (!active.current) return;
      // Re-arm while the visible editor decides whether to cancel, stash a
      // draft or close. A rejected save keeps the same screen and back path.
      history.pushState({ journalScreen: id }, '');
      if (leaving) return;
      const screen = document.querySelector('[data-journal-page]:not([hidden])');
      (screen?.querySelector('[data-camera-back]') ?? screen?.querySelector('[data-panel-back]') ??
        screen?.querySelector('[data-page-back]'))?.click();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      history.scrollRestoration = previous;
      if (history.state?.journalScreen === id) history.back();
    };
  }, []);

  useLayoutEffect(() => {
    if (active.current === current) return;
    const history = window.history;
    if (!active.current && current && !returning.current) {
      history.replaceState({ ...history.state, journalBase: session.current }, '');
      history.pushState({ journalScreen: session.current }, '');
    } else if (!current && history.state?.journalScreen === session.current) {
      returning.current = true;
      history.back();
    }
    const opening = inChat && !positions.current.has(current);
    const origin = positions.current.get(active.current)?.origin;
    active.current = current;
    const saved = positions.current.get(current);
    for (const key of positions.current.keys()) {
      if (key === current || (key && !pages.some(page => page.key === key))) positions.current.delete(key);
    }
    const heading = document.querySelector(current
      ? '[data-journal-page]:not([hidden]) .screen-bar h1' : '.brand h1');
    const target = saved?.button?.isConnected && !saved.button.disabled ? saved.button : heading;
    target?.focus({ preventScroll: true });
    window.scrollTo(0, saved?.y ?? 0);
    if (opening) return playPassage(origin);
    if (saved?.origin) return playPassage({ ...saved.origin, ...askOrigin() }, true);
  }, [current, pages, inChat]);

  return rememberPosition;
}
