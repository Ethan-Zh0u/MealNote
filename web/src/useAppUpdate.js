import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { worker } from './api.js';
import { activateRelease, checkRelease, pageVersion } from './appUpdate.js';

const updateLock = 'journal-update';

export function useAppUpdate(safe) {
  const [current] = useState(pageVersion);
  const [status, setStatus] = useState('idle');
  const [target, setTarget] = useState(null);
  const pending = useRef(false);
  const check = useCallback(async () => {
    if (!current || pending.current || document.hidden) return;
    pending.current = true;
    setStatus('checking');
    setTarget(null);
    try {
      const next = await checkRelease(current, worker);
      if (!next) window.sessionStorage.removeItem(updateLock);
      setStatus(next ? 'ready' : 'current');
      setTarget(next);
    } catch { setStatus('error'); }
    finally { pending.current = false; }
  }, [current]);

  useEffect(() => {
    if (!current) return;
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    window.addEventListener('pageshow', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
      window.removeEventListener('pageshow', check);
    };
  }, [check, current]);

  useLayoutEffect(() => {
    if (!current) return;
    // Hold a shared lock while editing. A different tab must not retire our cache.
    if (!safe) {
      if (target) setStatus('ready');
      if (!navigator.locks) return;
      let release;
      const busy = new Promise(resolve => { release = resolve; });
      void navigator.locks.request(updateLock, { mode: 'shared' }, () => busy).catch(() => setStatus('error'));
      return release;
    }
    if (!target) return;
    let cancelled = false;
    const idle = () => !cancelled && !document.hidden &&
      !document.querySelector('[data-journal-page], dialog[open], .ask-passage[data-active], .quick-ask[data-editing], .date-chip input:focus') &&
      !document.querySelector('.quick-ask textarea')?.value;
    async function apply() {
      if (!idle()) return false;
      if (window.sessionStorage.getItem(updateLock) === target) throw new Error('Stale shell');
      setStatus('applying');
      if (!await activateRelease(target, worker, idle) || !idle()) return false;
      window.sessionStorage.setItem(updateLock, target);
      window.location.reload();
      return true;
    }
    async function attempt() {
      if (cancelled || document.hidden) return;
      try {
        const applied = navigator.locks
          ? await navigator.locks.request(updateLock, { ifAvailable: true }, lock => lock && apply())
          : await apply();
        if (!applied && !cancelled) {
          setStatus('ready');
          timer = setTimeout(attempt, 2000);
        }
      } catch {
        if (!cancelled) { setStatus('error'); setTarget(null); }
      }
    }
    let timer = setTimeout(attempt, 1500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [current, safe, target]);

  return { version:current?.slice(0, 8), status, check };
}
