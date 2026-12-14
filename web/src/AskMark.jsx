import React, { memo } from 'react';

function strand(q) {
  const y = 20*q, x = 56 - Math.abs(q)*3, dx = -4*q;
  return `M${-x} ${y*.85+3} C${-x+12} ${y*.85+3} ${-34+dx} ${y-25} ${-21+dx} ${y-25}
    C${-6+dx} ${y-25} ${6+dx} ${y+25} ${21+dx} ${y+25}
    C${34+dx} ${y+25} ${x-12} ${y*.85-3} ${x} ${y*.85-3}`;
}

export const AskMark = memo(function AskMark({ state = 'idle', detailed = false }) {
  const count = detailed ? 11 : 3;
  return <span className="ask-mark" data-state={state} aria-hidden="true">
    <svg className="ask-wave" viewBox="-60 -60 120 120" fill="none" stroke="currentColor"
      strokeWidth={detailed ? 2.4 : 9} strokeLinecap="round">
      {Array.from({length:count}, (_, i) => <path key={i} d={strand(2*i/(count-1)-1)} />)}
    </svg>
    {state === 'saved' && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
      strokeLinecap="round" strokeLinejoin="round">
      <path className="saved-check" pathLength="1" d="m6 12 4 4 8-8" />
    </svg>}
  </span>;
});

// Both halves use the same artwork. Only the outer containers move.
function Fan({ side }) {
  const edge = t => `M0 ${16+27*t} C32 ${-27+98*t} 62 ${55-46*t} 100 ${10+31*t}`;
  const area = t => edge(t) + ' V100 H0Z';
  return <div className={'wave-fan ' + side}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none">
      <defs><linearGradient id={'flow-'+side} x2="1" y2=".45">
        <stop stopColor="#c8351d"/><stop offset=".5" stopColor="#ff6029"/>
        <stop offset="1" stopColor="#ff9747"/>
      </linearGradient></defs>
      <path d={area(0)} fill={'url(#flow-'+side+')'}/>
      <path d={area(.7)} fill="#ffb57b"/>
      {Array.from({length:21}, (_, i) => <path key={i} d={edge((i+1)/23)} fill="none"
        stroke="#fff4da" strokeOpacity=".65" vectorEffect="non-scaling-stroke" strokeWidth=".9"/>)}
      <path d={area(.93)} fill="#ffe1ba"/>
      <path d={area(1)} fill="var(--paper)"/>
    </svg>
  </div>;
}

export const AskPassage = memo(function AskPassage() {
  return <>
    <div className="ask-backdrop" aria-hidden="true" />
    <div className="ask-passage" aria-hidden="true">
      <Fan side="upper" /><Fan side="lower" />
      <div className="ask-transit"><AskMark detailed /></div>
    </div>
  </>;
});

export function InkLine() {
  return <svg className="ink-line" viewBox="0 0 320 7" preserveAspectRatio="none" aria-hidden="true">
    <path className="pencil" d="M2 4.4Q92 1.6 182 3.4T318 2.4" />
    <path pathLength="1" d="M2 4.4Q92 1.6 182 3.4T318 2.4" />
  </svg>;
}
