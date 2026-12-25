import test from 'node:test';
import assert from 'node:assert/strict';
import { passageEasing, passageMs, returnMs } from '../src/askMotion.js';
import { askPassage } from '../src/askPassage.js';

const gpuOnly = frame => Object.keys(frame).every(key => key === 'transform' || key === 'opacity' || key === 'filter');

test('Ask AI passage durations and easing stay responsive and symmetric', () => {
  assert.equal(passageMs, 300);
  assert.equal(returnMs, 220);
  assert.match(passageEasing, /^cubic-bezier\(/);
});

for (const reverse of [false, true]) {
  test(`Ask AI ${reverse ? 'return' : 'open'} frames animate only transform, opacity and blur with clean rest states`, t => {
    const prior = globalThis.window;
    t.after(() => { if (prior) globalThis.window = prior; else delete globalThis.window; });
    const viewports = [[320, 690], [390, 844], [1024, 768]];
    const origins = [
      { x: 54, y: 231, width: 35 },
      { x: 195, y: 790, width: 340 },
      undefined,
    ];
    for (const [w, h] of viewports) {
      for (const origin of origins) {
        globalThis.window = { innerWidth: w, innerHeight: h };
        const { front, behind, veil: tint, options } = askPassage(origin, reverse, 1);
        assert.equal(options.duration, reverse ? returnMs : passageMs);
        assert.ok(front.every(gpuOnly));
        assert.ok(front.every(frame => !('opacity' in frame) && !('filter' in frame)));
        assert.equal(front[reverse ? 0 : 1].transform, 'translate3d(0, 0px, 0)');
        assert.equal(front[reverse ? 1 : 0].transform, 'translate3d(0, ' + (h + 12) + 'px, 0)');
        const screen = reverse ? behind : behind.reverse();
        assert.equal(screen.length, 2);
        assert.ok(screen.every(gpuOnly));
        assert.ok(screen[0].opacity >= 0 && screen[0].opacity < 1);
        assert.equal(screen[1].opacity, 1);
        assert.equal(screen[1].transform, 'translate3d(0px, 0px, 0) scale(1)');
        assert.equal(screen[1].filter, 'blur(0px)');
        assert.match(screen[0].transform, /^translate3d\(-?\d+(?:\.\d+)?px, -?\d+(?:\.\d+)?px, 0\) scale\(0\.9\d+\)$/);

        const veil = reverse ? tint : tint.reverse();
        assert.equal(veil.length, 2);
        assert.ok(veil.every(gpuOnly));
        assert.ok(veil[0].opacity > 0 && veil[0].opacity <= 0.5);
        assert.equal(veil[1].opacity, 0);
      }
    }
  });
}
