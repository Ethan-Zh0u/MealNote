import React, { memo } from 'react';

// Keep the same pen nib from the composer through to a proposed entry.
export const AskMark = memo(function AskMark({ state = 'idle', detailed = false }) {
  return (
    <span
      className="ask-mark"
      data-state={state}
      data-detailed={detailed || undefined}
      aria-hidden="true"
    >
      {state === 'saved' ? (
        <svg className="ask-check" viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle className="saved-ring" cx="12" cy="12" r="9.6" />
          <path className="saved-check" pathLength="1" d="M7.2 12.6c1.3 1 2.4 2.2 3.3 3.6 1.7-3.4 3.8-6 6.6-8" />
        </svg>
      ) : (
        <svg className="ask-spark" viewBox="0 0 32 32" fill="none">
          {detailed && <circle className="ask-aura" cx="16" cy="16" r="15" />}
          <g className="ask-nib" transform="rotate(36 16 16)">
            <path d="M10 11.7 14 7h4l4 4.7-4.9 12.4q-1.1 2.5-2.2 0Z" fill="currentColor" />
            <path d="M12.9 5h6.2" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
            <path d="M16 16v10" stroke="var(--nib-cut)" strokeWidth="1.35" />
            <circle cx="16" cy="14.9" r="1.85" fill="var(--nib-cut)" />
          </g>
          <path className="ask-drop" d="M24.3 17.3c.6 3 1.7 4.1 4.4 4.6-2.7.5-3.8 1.6-4.4 4.6-.5-3-1.6-4.1-4.3-4.6 2.7-.5 3.8-1.6 4.3-4.6Z" />
        </svg>
      )}
    </span>
  );
});

// A light tint behind the question sheet while it moves.
export const AskPassage = memo(function AskPassage() {
  return <div className="ask-passage" aria-hidden="true" />;
});
