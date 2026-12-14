import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleMotion, rippleFrames, passageMs, returnMs } from '../src/askMotion.js';

for (const reverse of [false,true]) {
  const duration = reverse ? returnMs : passageMs;
  test(`${duration} ms orbit and closed ripples advance at 120 Hz`, () => {
    const frames = sampleMotion(p => p, reverse);
    assert.equal(duration, reverse ? 350 : 450);
    assert.equal(frames.length, duration*.12+1);
    assert.equal(frames[0], 0);
    assert.equal(frames.at(-1), 1);
    assert.ok(frames.slice(1).every((p,i) => p > frames[i] && p-frames[i] < .029));
    for (const [w,h] of [[320,690],[390,844],[1024,768]]) {
      for (const inner of [true,false]) {
        const layers = rippleFrames({x:54,y:231,width:35}, w,h,reverse,inner);
        assert.equal(new Set(layers.map(frame => frame.transform)).size, frames.length);
        assert.ok(layers.every(frame => frame.opacity >= 0 && frame.opacity <= 1));
        assert.equal(layers.at(-1).opacity, 0);
        const scale = Number(layers.at(-1).transform.match(/scale\((.+)\)/)[1]);
        assert.ok(scale*200*.78 > Math.hypot(w/2,h/2));
      }
    }
  });
}
