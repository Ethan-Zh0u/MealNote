// The question sheet stays opaque. Only the journal behind it loses focus.
export const passageMs = 300;
export const returnMs = 220;
export const passageEasing = 'cubic-bezier(0.2, 0.9, 0.24, 1)';

const REST = 'translate3d(0px, 0px, 0) scale(1)';
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const fmt = value => Number(value.toFixed(3));

// Frames run from open to closed. Opening reverses exactly the same path.
// Scale around the visible viewport even on a long, scrolled conversation.
export function screenPassageFrames(origin, width, height, amount = 1) {
  const x = clamp(((origin?.x ?? width / 2) - width / 2) * .018, -6, 6);
  const y = clamp((height - (origin?.y ?? height)) * .025 + 4, 4, 12);
  const scale = fmt(1 - .025 * amount);
  return [
    { transform: 'translate3d(' + fmt(x * amount) + 'px, ' + fmt(-y * amount) + 'px, 0) scale(' + scale + ')',
      opacity: 1 - .06 * amount, filter: 'blur(' + fmt(2 * amount) + 'px)' },
    { transform: REST, opacity: 1, filter: 'blur(0px)' },
  ];
}

export function veilPassageFrames(amount = 1) {
  return [{ opacity: .12 * amount }, { opacity: 0 }];
}

export function exitPassageFrames(height, amount = 1) {
  const position = progress => ({ transform: 'translate3d(0, ' + fmt((height + 12) * (1 - progress)) + 'px, 0)' });
  return [position(amount), position(0)];
}
