// One source of truth for MealNote motion. CSS uses the same curves through
// custom properties in styles/tokens.css. Every helper does nothing when the
// browser has no Web Animations API (JSDOM) or the person prefers less motion,
// so callers can always fall back to an immediate state change.

export const springs = {
  // Crisp critically damped navigation push/pop and day changes (320 ms, no tail gap).
  nav: { ms: 320, easing: 'linear(0, 0.0289, 0.0977, 0.1864, 0.2822, 0.3772, 0.4666, 0.548, 0.6203, 0.6834, 0.7377, 0.7839, 0.8228, 0.8554, 0.8825, 0.9049, 0.9233, 0.9384, 0.9507, 0.9608, 0.9689, 0.9755, 0.9808, 0.9851, 0.9885, 0.9913, 0.9935, 0.9953, 0.9967, 0.9978, 0.9987, 0.9994, 1)' },
  // Critically damped. List reveals and data updates.
  smooth: { ms: 460, easing: 'linear(0, 0.0268, 0.091, 0.1748, 0.2663, 0.358, 0.4453, 0.5256, 0.5977, 0.6613, 0.7166, 0.7642, 0.8048, 0.8391, 0.868, 0.8921, 0.9121, 0.9288, 0.9425, 0.9538, 0.963, 0.9706, 0.9767, 0.9818, 0.9859, 0.9892, 0.9919, 0.994, 0.9958, 0.9972, 0.9983, 0.9993, 1)' },
  // Slightly underdamped (0.3% peak). Sheets, controls and rolling digits.
  snappy: { ms: 360, easing: 'linear(0, 0.0275, 0.0949, 0.1844, 0.2836, 0.3839, 0.4797, 0.5678, 0.6464, 0.7149, 0.7734, 0.8225, 0.8631, 0.8962, 0.9227, 0.9436, 0.9599, 0.9725, 0.9819, 0.9889, 0.9939, 0.9975, 0.9999, 1.0014, 1.0023, 1.0028, 1.003, 1.0029, 1.0027, 1.0025, 1.0022, 1.0019, 1)' },
  // Restrained celebration moments only (3.8% peak).
  bouncy: { ms: 480, easing: 'linear(0, 0.0273, 0.0964, 0.1913, 0.2993, 0.4109, 0.5193, 0.6199, 0.7099, 0.7877, 0.8531, 0.9064, 0.9486, 0.9807, 1.0041, 1.0204, 1.0306, 1.0363, 1.0383, 1.0378, 1.0355, 1.032, 1.028, 1.0237, 1.0195, 1.0155, 1.012, 1.0089, 1.0062, 1.0041, 1.0023, 1.001, 1)' },
  // Exits are lighter and shorter than entrances.
  exit: { ms: 250, easing: 'linear(0, 0.0257, 0.0878, 0.1691, 0.2584, 0.3484, 0.4345, 0.5141, 0.586, 0.6498, 0.7056, 0.7539, 0.7953, 0.8304, 0.8602, 0.8851, 0.906, 0.9234, 0.9379, 0.9498, 0.9597, 0.9678, 0.9744, 0.9799, 0.9843, 0.988, 0.9909, 0.9933, 0.9953, 0.9968, 0.9981, 0.9992, 1)' },
};

const supportsLinear = () => typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', 'linear(0, 1)');
const fallback = {
  nav: 'cubic-bezier(0.22, 1, 0.36, 1)',
  smooth: 'cubic-bezier(0.25, 1, 0.5, 1)',
  snappy: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
  bouncy: 'cubic-bezier(0.34, 1.32, 0.64, 1)',
  exit: 'cubic-bezier(0.3, 0.8, 0.4, 1)',
};

export function canAnimate() {
  return typeof document !== 'undefined' &&
    typeof document.body?.animate === 'function' &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
}

export function timing(kind, overrides = {}) {
  const spring = springs[kind] ?? springs.smooth;
  return { duration: spring.ms, easing: supportsLinear() ? spring.easing : fallback[kind] ?? fallback.smooth, fill: 'both', ...overrides };
}

// Start from wherever a running animation left the element, so a reversed
// gesture continues from the current position instead of jumping.
export function play(element, frames, kind = 'smooth', overrides) {
  if (!element || typeof element.animate !== 'function' || !canAnimate()) return null;
  let first = frames[0];
  const running = (element.getAnimations?.() ?? []).filter(animation => animation.playState !== 'finished');
  if (running.length) {
    const style = window.getComputedStyle(element);
    first = {
      ...first,
      transform: style.transform === 'none' ? 'none' : style.transform,
      opacity: style.opacity,
      ...(first.filter != null ? { filter: style.filter } : {}),
    };
    running.forEach(animation => animation.cancel());
  }
  // Controls rest in their CSS state. A completed transform would otherwise
  // override a later press or change the containing block of a fixed child.
  return element.animate([first, ...frames.slice(1)], timing(kind, { fill: 'backwards', ...overrides }));
}

export function finished(animation) {
  if (!animation) return Promise.resolve();
  return animation.finished.catch(() => {});
}

// Project where a flick would come to rest (WWDC18 Designing Fluid Interfaces).
export function project(velocity, deceleration = 0.998) {
  return (velocity / 1000) * deceleration / (1 - deceleration);
}

// Asymptotic resistance beyond a boundary.
export function rubberband(offset, dimension = 600, constant = 0.55) {
  return (offset * dimension * constant) / (dimension + constant * Math.abs(offset));
}
