// Sample the 800 ms transition once at 120 Hz. Web Animations interpolates
// between samples on the display clock without a per-frame JS callback.
export const passageMs = 800;
const intervals = passageMs * 120 / 1000;
function glide(t) {
  const ramp = .14;
  if (t >= 1) return 1;
  if (t < ramp) return t*t/(2*ramp*(1-ramp));
  if (t > 1-ramp) return 1 - (1-t)**2/(2*ramp*(1-ramp));
  return (t-ramp/2)/(1-ramp);
}

export function sampleMotion(frame) {
  return Array.from({ length:intervals+1 }, (_, index) => {
    const t = index/intervals;
    return frame(glide(t), t);
  });
}

export function fanFrames(button, viewport, height, reverse) {
  return sampleMotion((p,t) => {
    const horizontal = glide(t/.46);
    const x = button.left*(1-horizontal) - .18*viewport*horizontal;
    const sx = 1.36*horizontal + (1-horizontal)*button.width/viewport;
    const sy = p + (1-p)*button.height*.62/height;
    return {
      transform:`translate3d(${x}px,0,0) scale(${sx},${sy})`,
      opacity:Math.min(1,t/.075,reverse ? 1 : (1-t)/.39),
    };
  });
}
