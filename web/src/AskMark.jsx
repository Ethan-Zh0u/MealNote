import React, { memo } from 'react';

// The shared rotation keeps all three axes 120 degrees apart. Align the
// idle clocks so the entry, travelling mark and welcome mark agree at handoff.
export class AskMark extends React.PureComponent {
  root = React.createRef();

  componentDidMount() {
    const mark = this.root.current;
    if (mark.closest('.ask-passage') || !mark.getAnimations || !document.timeline) return;
    for (const motion of mark.getAnimations({ subtree:true })) {
      if (motion.animationName === 'orbit-spin') motion.startTime = 0;
    }
  }

  getSnapshotBeforeUpdate(previous) {
    if (previous.state !== 'thinking' || this.props.state === 'thinking') return null;
    const mark = this.root.current;
    const rotor = mark.querySelector('.orbit-rotor');
    return { rect:mark.getBoundingClientRect(), rotation:rotor && window.getComputedStyle(rotor).transform };
  }

  componentDidUpdate(previous, _, before) {
    const mark = this.root.current;
    if (!before?.rect.width || !mark.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { rect, rotation } = before;
    const rotor = mark.querySelector('.orbit-rotor');
    if (rotor && rotation && rotation !== 'none') rotor.style.transform = rotation;
    const after = mark.getBoundingClientRect();
    if (!after.width) return;
    const x = rect.left - after.left + (rect.width - after.width)/2;
    const y = rect.top - after.top + (rect.height - after.height)/2;
    mark.animate([
      { transform:`translate3d(${x}px,${y}px,0) scale(${rect.width/after.width})` },
      { transform:'translate3d(0,0,0) scale(1)' },
    ], { duration:460, easing:'cubic-bezier(.32,0,.24,1)' });
  }

  render() {
    const { state = 'idle', detailed = false } = this.props;
    return <span ref={this.root} className="ask-mark" data-state={state} aria-hidden="true">
      {state === 'saved' ? <svg className="ask-check" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path className="saved-check" pathLength="1" d="m6 12 4 4 8-8" />
      </svg> : <span className="ask-atom">
        <span className="orbit-rotor">
          {[0,120,240].map(angle => <span className="orbit-track" key={angle} style={{ transform:`rotate(${angle}deg)` }}>
            <svg viewBox="0 0 100 100" fill="none" stroke="currentColor"
              strokeWidth={detailed || state === 'thinking' ? 1.85 : 3.4}>
              <ellipse cx="50" cy="50" rx="45" ry="17.5" />
            </svg>
            {/* Project a circular path onto the ring. Counter-rotation keeps
                the inverse stretch upright so the moving highlight stays round. */}
            <span className="orbit-projection">
              <span className="orbit-light">
                <span className="orbit-counter"><span /></span>
              </span>
            </span>
          </span>)}
          <span className="orbit-core" />
        </span>
      </span>}
    </span>;
  }
}

// Close each contour smoothly. Only the two containing layers animate.
function contour(depth) {
  const points = Array.from({length:64}, (_, i) => {
    const a = i*Math.PI/32;
    const r = 200*(1-.38*depth)*(1 + .121*Math.sin(3*a+.93*depth)
      + .063*Math.cos(4*a+.85*depth) + .036*Math.sin(2*a+1.2+.93*depth));
    return [256+r*Math.cos(a), 256+r*Math.sin(a)];
  });
  const mid = (i) => points[i].map((v,j) => (v+points[(i+1)%64][j])/2);
  return 'M'+mid(63)+points.map((pt,i) => 'Q'+pt+' '+mid(i)).join('')+'Z';
}

const rim = contour(0);
const lines = Array.from({length:24}, (_,i) => contour((i+1)/24));

export const AskPassage = memo(function AskPassage() {
  return <>
    <div className="ask-backdrop" aria-hidden="true" />
    <div className="ask-passage" aria-hidden="true">
      <svg className="ask-ripple" viewBox="0 0 512 512">
        <defs><linearGradient id="ask-silver" x2="1" y2=".45">
          <stop stopColor="#080808"/><stop offset=".5" stopColor="#393939"/>
          <stop offset="1" stopColor="#111"/>
        </linearGradient></defs>
        <path d={rim} fill="url(#ask-silver)" />
        {lines.map((d,i) => <path key={i} d={d} fill="none" stroke="#fff"
          strokeOpacity=".34" strokeWidth=".55" />)}
      </svg>
      <svg className="ask-ripple inner" viewBox="0 0 512 512">
        <path d={rim} fill="white" stroke="#bbb" strokeWidth=".65" />
      </svg>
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
