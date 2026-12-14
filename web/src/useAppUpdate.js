import { useCallback, useEffect, useRef, useState } from 'react';
import { worker } from './api.js';
import { checkRelease, pageVersion } from './appUpdate.js';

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
      if (!next) sessionStorage.removeItem('journal-update');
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

  useEffect(() => {
    if (!safe || !target) return;
    const timer = setTimeout(() => {
      if (document.hidden || document.querySelector('[data-journal-page], .ask-passage[data-active]') ||
        document.querySelector('.quick-ask textarea')?.value) return;
      try {
        // A stale network response must not send the user into a reload loop.
        const key = 'journal-update';
        if (sessionStorage.getItem(key) === target) throw new Error('Stale shell');
        sessionStorage.setItem(key, target);
        window.location.reload();
      } catch { setStatus('error'); }
    }, 900);
    return () => clearTimeout(timer);
  }, [safe, target]);

  return { version:current?.slice(0, 8), status, check };
}
