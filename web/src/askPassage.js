import { fanFrames, passageMs, sampleMotion } from './askMotion.js';

// Capture geometry instead of a screenshot. The journal keeps the original screen (including
// scroll position and drafts) mounted while the new conversation loads.
const canTravel = () => !!document.body.animate &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function askOrigin() {
  if (!canTravel()) return;
  const screen = document.querySelector('[data-journal-page]:not([hidden]), .journal-home:not([hidden])');
  if (!screen) return;
  const focused = screen.contains(document.activeElement) ? document.activeElement : null;
  const mark = focused?.querySelector('.ask-mark') || screen.querySelector('.ask-wordmark .ask-mark, .ask-action .ask-mark');
  const anchor = mark || focused?.closest('button');
  if (!anchor) return;
  const rect = anchor.getBoundingClientRect();
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
  if (x < 0 || x > window.innerWidth || y < 0 || y > window.innerHeight) return;
  const button = anchor.closest('button')?.getBoundingClientRect() ?? rect;
  return { screen, bounds:screen.getBoundingClientRect(), x, y, width:rect.width, button };
}

export function playPassage(origin, reverse = false) {
  if (!origin || !canTravel()) return;
  const stage = document.querySelector('.ask-passage');
  if (!stage) return;
  const { screen, bounds, x, y, width } = origin;
  const { innerWidth:w, innerHeight:h } = window;
  const duration = passageMs;
  let observer;
  let done = false;
  const animations = [];
  function play(target, frames, end = 1) {
    const animation = target.animate(frames, {
      duration: duration * end,
      direction: reverse ? 'reverse' : 'normal',
      fill: 'both',
    });
    animations.push(animation);
    return animation;
  }

  function release() {
    if (reverse || !screen.hasAttribute('data-ask-source')) return;
    screen.removeAttribute('data-ask-source');
    screen.removeAttribute('inert');
    for (const key of ['x','y','width']) screen.style.removeProperty('--source-' + key);
  }
  function finish() {
    if (done) return;
    done = true;
    observer?.disconnect();
    window.removeEventListener('orientationchange', finish);
    release();
    stage.removeAttribute('data-active');
    animations.forEach(animation => animation.cancel());
  }

  window.addEventListener('orientationchange', finish);
  stage.setAttribute('data-active', '');
  for (const animation of stage.getAnimations({ subtree:true })) {
    if (animation.animationName === 'orbit-spin') animation.startTime = 0;
  }
  if (!reverse) {
    screen.setAttribute('inert', '');
    screen.setAttribute('data-ask-source', '');
    screen.style.setProperty('--source-x', bounds.left + 'px');
    screen.style.setProperty('--source-y', bounds.top + 'px');
    screen.style.setProperty('--source-width', bounds.width + 'px');
    const fade = [
      { opacity:1, offset:0 }, { opacity:1, offset:.46 }, { opacity:0, offset:.59 }, { opacity:0, offset:1 },
    ];
    play(document.querySelector('.ask-backdrop'), fade);
    play(screen, fade).onfinish = release;
  }

  // Align the seam with the tapped control. The two fans grow away from
  // that seam, with enough overscan for the deepest trough to clear the edge.
  const { button } = origin;
  for (const upper of [true, false]) {
    const fan = stage.querySelector(upper ? '.upper' : '.lower');
    const height = Math.ceil((upper ? y : h-y)*1.95 + 40);
    fan.style.height = height+'px';
    fan.style.top = (upper ? y-height : y-1)+'px';
    play(fan, fanFrames(button, w, height, reverse));
  }

  const travel = (cx, cy, size) =>
    'translate3d('+(cx-64)+'px,'+(cy-64)+'px,0) scale('+size/128+')';
  const route = aim => {
    const target = aim ?? { x:w/2, y:h*.29, width:88 };
    return sampleMotion((p, t) => ({
      transform: travel(x+(target.x-x)*p, y+(target.y-y)*p-11*Math.sin(Math.PI*p),
        width+(target.width-width)*p),
      opacity: Math.min(1,t/.065,reverse ? 1 : (1-t)/.16),
    }));
  };
  const chat = document.querySelector('[data-journal-page=ask]:not([hidden])');
  const flight = play(stage.querySelector('.ask-transit'), route(origin.landing));
  if (chat && !reverse) {
    let target;
    const settle = () => {
      const mark = chat.querySelector('.welcome-intro .ask-mark, .ask-head-title .ask-mark');
      if (!mark || target === mark || flight.currentTime >= duration*.23) return;
      const rect = mark.getBoundingClientRect();
      if (!rect.width) return;
      target = mark;
      origin.landing = {
        x:rect.x + rect.width/2, y:rect.y + rect.height/2,
        width:rect.width,
      };
      flight.effect.setKeyframes(route(origin.landing));
    };
    observer = new MutationObserver(settle);
    observer.observe(chat, { childList:true, subtree:true });
    settle();
  }
  flight.onfinish = finish;
  return finish;
}
