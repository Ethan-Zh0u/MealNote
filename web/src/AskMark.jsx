import React, { memo } from 'react';

// Only the near half of the inclined disc passes in front of the shadow.
export const AskMark = memo(function AskMark({ state = 'idle', children }) {
  return <span className="ask-mark" data-state={state} aria-hidden="true">
    <span className="ask-orbit">
      <span className="ask-plane"><span /></span>
    </span>
    {children}
    {state === 'saved' && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
      strokeLinecap="round" strokeLinejoin="round">
      <path className="saved-check" pathLength="1" d="m6 12 4 4 8-8" />
    </svg>}
  </span>;
});

// Pre-decode the two transit textures while the journal is visible.
export const AskPassage = memo(function AskPassage() {
  return <>
    <div className="ask-backdrop" aria-hidden="true" />
    <div className="ask-passage" aria-hidden="true">
      <div className="ask-horizon" />
      <div className="ask-wake" />
      <div className="ask-transit"><AskMark /></div>
    </div>
  </>;
});

export function InkLine() {
  return <svg className="ink-line" viewBox="0 0 320 7" preserveAspectRatio="none" aria-hidden="true">
    <path className="pencil" d="M2 4.4Q92 1.6 182 3.4T318 2.4" />
    <path pathLength="1" d="M2 4.4Q92 1.6 182 3.4T318 2.4" />
  </svg>;
}
