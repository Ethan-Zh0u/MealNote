import assert from 'node:assert/strict';
import test from 'node:test';
import { createAiGate } from '../shared/ai-gate.js';

test('AI gate limits concurrent work per account and releases safely', () => {
  const gate = createAiGate(2);
  const first = gate.acquire('alice');
  const second = gate.acquire('alice');
  assert.equal(typeof first, 'function');
  assert.equal(typeof second, 'function');
  assert.equal(gate.acquire('alice'), null);
  assert.equal(typeof gate.acquire('bob'), 'function');
  first();
  first();
  assert.equal(typeof gate.acquire('alice'), 'function');
  second();
});
