// Web Animations interpolates on the display clock between 120 Hz samples.
export const passageMs = 450;
export const returnMs = 350;
function glide(t) {
  const ramp = .14;
  if (t >= 1) return 1;
  if (t < ramp) return t*t/(2*ramp*(1-ramp));
  if (t > 1-ramp) return 1 - (1-t)**2/(2*ramp*(1-ramp));
  return (t-ramp/2)/(1-ramp);
}

export function sampleMotion(frame, reverse = false) {
  const intervals = (reverse ? returnMs : passageMs) * 120 / 1000;
  return Array.from({ length:intervals+1 }, (_, index) => {
    const t = index/intervals;
    return frame(glide(t), t);
  });
}

// The innermost radius is at least 78% of the nominal radius, even
// when all three contour harmonics line up. Cover every corner at rest.
export function rippleFrames({ x, y, width }, w, h, reverse, inner) {
  const radius = Math.hypot(w/2,h/2)/.78 + 2;
  return sampleMotion((p,t) => {
    const center = glide(t/.84);
    const cx = x + (w/2-x)*center;
    const cy = y + (h/2-y)*center - 10*Math.sin(Math.PI*center);
    const start = inner ? 0 : width/2;
    const spread = inner ? Math.max(0,(t-.09)/.91) : t;
    const scale = (start+(radius-start)*(inner ? glide(spread) : p))/200;
    const angle = -68*t;
    return {
      transform:`translate3d(${cx-256}px,${cy-256}px,0) rotate(${angle}deg) scale(${scale})`,
      opacity: Math.min(1,t/.055,inner ? (1-t)/.36 : Math.max(0,(.64-t)/.19)),
    };
  }, reverse);
}
