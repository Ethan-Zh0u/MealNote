import { askPassage } from './askPassage.js';
import { canAnimate, finished, timing } from './motion.js';

// Only one page is live. The old viewport keeps its sticky header and dock
// until the motion ends, without exposing duplicate controls or form IDs.
function layer(node, depth, scroll = 0) {
  const shell = document.createElement('div');
  shell.className = 'motion-layer';
  shell.dataset.depth = depth;
  shell.setAttribute('aria-hidden', 'true');
  shell.setAttribute('inert', '');
  const copy = node.isConnected ? node.cloneNode(true) : node;
  copy.hidden = false;
  copy.removeAttribute('id');
  copy.removeAttribute('data-journal-page');
  // A cloned SVG still needs its own clip paths and gradient even while
  // the mounted original is display:none. Rebind local paint references.
  for (const child of copy.querySelectorAll('[id]')) {
    if (child.closest('svg')) child.id = 'motion-' + child.id;
    else child.removeAttribute('id');
  }
  for (const ref of copy.querySelectorAll('[clip-path], [stroke^="url"], [fill^="url"]')) {
    for (const attr of ['clip-path', 'stroke', 'fill']) {
      const value = ref.getAttribute(attr);
      if (value?.startsWith('url(#')) ref.setAttribute(attr, value.replace('url(#', 'url(#motion-'));
    }
  }
  if (depth !== 'sheet') copy.classList.add('motion-page');
  shell.append(copy);
  (document.querySelector('.journal') ?? document.body).append(shell);
  if (scroll) {
    const viewport = document.createElement('div');
    viewport.className = 'motion-viewport';
    viewport.append(copy);
    shell.append(viewport);
    viewport.scrollTop = scroll;
  }
  return shell;
}

// A dialog's native backdrop disappears as soon as it leaves the top layer.
// Preserve the visible part of its fade for an early close or handoff.
function sheetOpacity(node) {
  const opacity = node.showModal && window.getComputedStyle(node, '::backdrop').opacity;
  return opacity ? Number(opacity) : 1;
}

export function captureSheet(node) {
  const copy = node.cloneNode(true);
  copy.style.transform = window.getComputedStyle(node).transform;
  return { node: copy, opacity: sheetOpacity(node), scroll: node.querySelector('.sheet-body').scrollTop };
}

// Close state and restore focus immediately. Finishing or cancelling this
// visual copy must never dismiss a subsequently opened dialog.
export function ghostOut(node) {
  if (!node || !canAnimate()) return;
  const height = node.getBoundingClientRect().height || window.innerHeight;
  const transform = window.getComputedStyle(node).transform || 'none';
  const shell = layer(node, 'sheet');
  const copy = shell.firstChild;
  const backdrop = document.createElement('div');
  backdrop.className = 'motion-backdrop';
  shell.prepend(backdrop);
  const options = timing('exit');
  backdrop.animate([{ opacity: sheetOpacity(node) }, { opacity: 0 }], options);
  copy.setAttribute('open', '');
  copy.querySelector('.sheet-body').scrollTop = node.querySelector('.sheet-body').scrollTop;
  const animation = copy.animate([
    { transform, opacity: 1 },
    { transform: 'translate3d(0, ' + (height + 24) + 'px, 0)', opacity: 0.8 },
  ], options);
  void finished(animation).then(() => shell.remove());
}

// Both directions use one spatial model. The front page always stays opaque
// and sharp. Only the page behind it recedes and softens.
function at(progress, foreground) {
  return {
    transform: 'translate3d(' + (foreground ? 100 * (1 - progress) : -23 * progress) + '%, 0, 0)',
    ...(!foreground && { filter: 'blur(' + (2.4 * progress) + 'px) brightness(' + (1 - 0.06 * progress) + ')' }),
  };
}

export function playPageMotion(prior, next, { y, interrupted, sheet }, origin) {
  // A closing sheet is superseded by any new navigation.
  document.querySelectorAll('.journal > .motion-layer[data-depth=sheet]').forEach(node => node.remove());
  if (!canAnimate()) return;
  const back = prior.depth > next.depth;
  const ask = (back ? prior : next).type === 'ask';
  const shell = layer(prior.el, back ? 'above' : 'below', y);
  const stage = ask && document.querySelector('.ask-passage');
  const animations = [];
  const front = back ? shell : next.el;
  const behind = back ? next.el : shell;
  next.el.dataset.plane = back ? 'below' : 'above';
  const start = back ? interrupted ?? 1 : 0;
  const end = back ? 0 : 1;
  if (ask) {
    const frames = askPassage(origin, back, back ? start : 1);
    front.dataset.passage = '';
    behind.style.transformOrigin = '50% ' + ((back ? window.scrollY : 0) + window.innerHeight / 2) + 'px';
    animations.push(front.animate(frames.front, frames.options), behind.animate(frames.behind, frames.options));
    if (stage) {
      stage.setAttribute('data-active', '');
      animations.push(stage.animate(frames.veil, frames.options));
    }
  } else {
    if (sheet && !back) {
      // Keep the menu under the incoming page for the handoff. Showing a
      // bare home page even for one frame makes the navigation feel like a jump.
      const menu = document.createElement('div');
      menu.className = sheet.node.className;
      menu.style.transform = sheet.node.style.transform;
      menu.setAttribute('open', '');
      menu.append(...sheet.node.children);
      menu.querySelectorAll('[id]').forEach(child => child.removeAttribute('id'));
      shell.dataset.menu = '';
      const overlay = document.createElement('div');
      overlay.className = 'motion-menu';
      const backdrop = document.createElement('div');
      backdrop.className = 'motion-backdrop';
      backdrop.style.opacity = sheet.opacity;
      overlay.append(backdrop, menu);
      shell.append(overlay);
      menu.querySelector('.sheet-body').scrollTop = sheet.scroll;
    }
    const options = timing('nav', { duration: 360 * Math.sqrt(Math.abs(start - end)) });
    animations.push(front.animate([at(start, true), at(end, true)], options),
      behind.animate([at(start, false), at(end, false)], options));
  }
  const sample = back ? undefined : () => animations[0].effect?.getComputedTiming?.()?.progress ?? 1;
  let done = false;
  function cleanup() {
    if (done) return;
    done = true;
    window.removeEventListener('orientationchange', cleanup);
    animations.forEach(animation => animation.cancel());
    if (ask) {
      delete front.dataset.passage;
      behind.style.removeProperty('transform-origin');
      if (stage) stage.removeAttribute('data-active');
    }
    delete next.el.dataset.plane;
    shell.remove();
  }
  window.addEventListener('orientationchange', cleanup);
  void finished(animations[0]).then(cleanup);
  return { cleanup, sample };
}
