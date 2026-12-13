// Capture geometry instead of a screenshot. The journal keeps the original screen (including
// scroll position and drafts) mounted while the new conversation loads.
const canTravel = () => !!document.body.animate && !!window.DOMMatrixReadOnly &&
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
  const orbit = mark?.querySelector('.ask-orbit');
  const pose = orbit && new DOMMatrixReadOnly(getComputedStyle(orbit).transform);
  return {
    screen, bounds:screen.getBoundingClientRect(), x, y,
    width: orbit ? orbit.offsetWidth * Math.hypot(pose.a, pose.b) : 72,
    angle: pose ? Math.atan2(pose.b, pose.a) * 180/Math.PI : 0,
  };
}

export function playPassage(origin, reverse = false) {
  if (!origin || !canTravel()) return;
  const stage = document.querySelector('.ask-passage');
  if (!stage) return;
  const { screen, bounds, x, y, width } = origin;
  const { innerWidth:w, innerHeight:h } = window;
  const span = Math.hypot(Math.max(x, w-x), Math.max(y, h-y));
  const reach = 2.55 * span;
  const duration = reverse ? 360 : 735;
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

  // Hold the original page in its viewport coordinates, behind the expanding
  // shadow. It still has the hidden attribute and cannot receive input.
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
  if (!reverse) {
    screen.setAttribute('inert', '');
    screen.setAttribute('data-ask-source', '');
    screen.style.setProperty('--source-x', bounds.left + 'px');
    screen.style.setProperty('--source-y', bounds.top + 'px');
    screen.style.setProperty('--source-width', bounds.width + 'px');
    play(document.querySelector('.ask-backdrop'), [
      { opacity:1, offset:0 }, { opacity:1, offset:.57 }, { opacity:0, offset:.58 }, { opacity:0, offset:1 },
    ]);
    const pull = play(screen, [
      { transform: 'scale(1)', opacity: 1, easing:'cubic-bezier(.55,0,.9,.55)' },
      { transform: 'scale(.953)', opacity: .64, offset:.92 },
      { transform: 'scale(.95)', opacity: 0 },
    ], .61);
    pull.onfinish = () => { if (!done) { observer?.disconnect(); release(); } };
  }

  // Move the optical axis towards the centre as the viewer crosses the rim.
  // The emitting ring and the dust use independent depths and accelerations.
  const travel = (diameter, turn, progress = 0, destination) => {
    const left = x + ((destination?.x ?? w/2)-x)*progress - 256;
    const top = y + ((destination?.y ?? h*.36)-y)*progress - 256;
    return 'translate3d(' + left + 'px,' + top + 'px,0) rotate(' + turn + 'deg) scale(' + diameter/512 + ')';
  };
  const launch = 'cubic-bezier(.58,0,.45,1)';
  const drift = 'cubic-bezier(.16,.72,.2,1)';
  play(stage.querySelector('.ask-horizon'), [
    { offset:0, transform:travel(width*.24, 0), opacity:0 },
    { offset:.11, transform:travel(width*.18, 0), opacity:1, easing:launch },
    { offset:.61, transform:travel(reach, -19, .7), opacity:1, easing:drift },
    { offset:.7, transform:travel(reach*1.03, -21, .8), opacity:1 },
    { offset:1, transform:travel(reach*1.08, -25, 1), opacity:reverse ? 1 : 0 },
  ]);
  play(stage.querySelector('.ask-wake'), [
    { offset:0, transform:travel(width*.7, 0), opacity:0 },
    { offset:.16, transform:travel(width, 0), opacity:0, easing:launch },
    { offset:.54, transform:travel(span*1.32, -14, .66), opacity:1, easing:drift },
    { offset:1, transform:travel(span*2.6, -19, 1), opacity:0 },
  ]);
  // The welcome panel arrives after IndexedDB resolves. Retarget the last
  // leg once, without polling, and keep the same animation clock.
  const route = (aim) => {
    const size = aim?.width ?? Math.min(450,w*.94);
    const compact = size < 150;
    return [
      { offset:0, transform:travel(width, origin.angle), opacity:1 },
      { offset:.105, transform:travel(width*.78, 0), opacity:1, easing:launch },
      { offset:.48, transform:travel(Math.min(590,w*1.19), 18, .84), opacity:1, easing:drift },
      { offset:compact ? .91 : .77, transform:travel(size, -5, 1, aim), opacity:1 },
      { offset:1, transform:travel(size, -6, 1, aim), opacity:reverse ? 1 : 0 },
    ];
  };
  const chat = document.querySelector('[data-journal-page=ask]:not([hidden])');
  const flight = play(stage.querySelector('.ask-transit'), route(origin.landing));
  if (chat && !reverse) {
    let target;
    const settle = () => {
      const mark = chat.querySelector('.welcome-intro .ask-mark, .ask-head-title .ask-mark');
      if (!mark || target === mark || flight.currentTime >= duration*.48) return;
      const rect = mark.getBoundingClientRect();
      if (!rect.width) return;
      target = mark;
      origin.landing = {
        x:rect.x + rect.width/2, y:rect.y + rect.height/2,
        width:mark.querySelector('.ask-orbit').offsetWidth*.97,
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
