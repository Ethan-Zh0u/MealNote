import React, { useEffect, useRef, useState } from 'react';

// The same mark is the shortcut, the conversation header and the waiting indicator.
// Pause when hidden. Keep the same paths mounted as a question turns into a reply.
export function AskMark({ state = 'idle' }) {
  const mark = useRef(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!window.IntersectionObserver) return;
    let visible = false;
    const update = () => setActive(visible && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(mark.current);
    document.addEventListener('visibilitychange', update);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return <svg className="ask-mark" ref={mark} data-state={state} data-active={active}
    viewBox="0 0 52 52" fill="none" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <g className="ink-orbit">
      <path className="ink-loop" stroke="#b04c23"
        d="M44 12C51 20 43 37 31 43C18 50 5 46 6 35C7 24 21 11 34 9C38 8 42 9 44 12Z"/>
      <path className="ink-loop" stroke="#de823d"
        d="M35 5C45 8 47 21 39 35C33 46 21 51 15 44C7 35 12 17 22 9C26 6 31 4 35 5Z"/>
      <path className="ink-loop" stroke="#8b3822"
        d="M48 23C50 32 38 40 25 40C12 40 1 33 5 25C9 15 30 11 41 16C45 18 47 20 48 23Z"/>
    </g>
    {state === 'saved' && <path className="saved-check" pathLength="1" stroke="currentColor"
      strokeLinejoin="round" strokeWidth="3.5" d="m18 26 5.5 5.5 11-12"/>}
  </svg>;
}

export function InkLine() {
  return <svg className="ink-line" viewBox="0 0 320 7" preserveAspectRatio="none" aria-hidden="true">
    <path className="pencil" d="M2 4.4Q92 1.6 182 3.4T318 2.4" />
    <path pathLength="1" d="M2 4.4Q92 1.6 182 3.4T318 2.4" />
  </svg>;
}
