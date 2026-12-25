import { exitPassageFrames, passageEasing, passageMs, returnMs, screenPassageFrames, veilPassageFrames } from './askMotion.js';
import { canAnimate, timing } from './motion.js';

const ORIGIN_SELECTORS = [
  '.ask-wordmark .ask-mark',
  '.ask-action .ask-mark',
  '.ask-wordmark',
  '.ask-action',
  '.quick-ask',
  '.home-dock',
].join(', ');

export function askOrigin(trigger = document.activeElement) {
  if (!canAnimate()) return;
  const screen = document.querySelector('.journal > [data-journal-page]:not([hidden]), .journal > .journal-home:not([hidden])');
  if (!screen) return;
  const focused = screen.contains(trigger) ? trigger : null;
  const anchor = focused?.querySelector?.('.ask-mark') ||
    focused?.closest?.('.ask-wordmark, .ask-action, .quick-ask, .home-dock, button') ||
    screen.querySelector(ORIGIN_SELECTORS);
  if (!anchor) {
    return { x: window.innerWidth / 2, y: window.innerHeight * 0.78, width: 0 };
  }
  const rect = anchor.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  if (!rect.width || x < -40 || x > window.innerWidth + 40 || y < -40 || y > window.innerHeight + 40) {
    return { x: window.innerWidth / 2, y: window.innerHeight * 0.78, width: 0 };
  }
  return { x, y, width: rect.width };
}

// Share the page controller's clock, interruption handling and cleanup. The
// veil sits below the sheet so the two pages' text never overlaps.
export function askPassage(origin, back, amount) {
  const { innerWidth: w, innerHeight: h } = window;
  const duration = back ? returnMs * Math.sqrt(amount) : passageMs;
  const options = timing(back ? 'exit' : 'nav', { duration });
  if (!options.easing.startsWith('linear(')) options.easing = passageEasing;
  const direction = frames => back ? frames : frames.reverse();
  return {
    front: direction(exitPassageFrames(h, amount)),
    behind: direction(screenPassageFrames(origin, w, h, amount)),
    veil: direction(veilPassageFrames(amount)),
    options,
  };
}
