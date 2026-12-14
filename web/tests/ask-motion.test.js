import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleMotion, fanFrames } from '../src/askMotion.js';

test('the 800 ms flight advances without reversing or holding at 120 Hz', () => {
  const frames = sampleMotion(p => p);
  assert.equal(frames.length, 97);
  assert.equal(frames[0], 0);
  assert.equal(frames.at(-1), 1);
  const steps = frames.slice(1).map((p,i) => p-frames[i]);
  assert.ok(steps.every(step => step > 0 && step < .013));
  assert.ok(steps.slice(15,80).every(step => Math.abs(step-steps[48]) < 1e-10));
});

test('each wave fills the screen with a different transform at every sample', () => {
  for (const width of [320,390,1024]) for (const reverse of [false,true]) {
    const frames = fanFrames({ left:30, width:122, height:46 }, width, 1220, reverse);
    assert.equal(new Set(frames.map(frame => frame.transform)).size, 97);
    assert.ok(frames.every(frame => frame.opacity >= 0 && frame.opacity <= 1));
    assert.equal(frames.at(-1).transform, `translate3d(${-.18*width}px,0,0) scale(1.36,1)`);
    assert.equal(frames.at(-1).opacity, reverse ? 1 : 0);
  }
});
