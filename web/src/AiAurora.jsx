import React from 'react';

// Three ink strokes frame the journal's nib. Keep the centre clear for the
// shared AskMark. No WebGL context or per-frame layout reads while idle.
export function AiAurora() {
  return <svg className="ai-light" aria-hidden="true" viewBox="0 0 120 104" fill="none">
    <ellipse cx="60" cy="52" rx="51" ry="32" transform="rotate(-30 60 52)" />
    <ellipse cx="60" cy="52" rx="47" ry="36" transform="rotate(32 60 52)" />
    <ellipse cx="60" cy="52" rx="39" ry="41" transform="rotate(18 60 52)" />
  </svg>;
}
