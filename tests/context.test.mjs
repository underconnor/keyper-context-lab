import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, summarize } from '../dist/context.mjs';

test('an ambiguous or isolated shell does not combine device evidence', () => {
  assert.equal(decide(null, .5, { shell: true, unique: true }), 'observe');
  assert.equal(decide(null, .5, { shell: true, arrival: true, chord: true }), 'context');
  assert.equal(decide(null, .5, { shell: true, arrival: true, chord: true, unique: true }), 'combined');
  assert.equal(decide(.7, .5, {}), 'timing');
});

test('feature diagram reflects all five numeric summaries', () => {
  const values = summarize([0, ...Array(31).fill(1000)], Array.from({length:32}, (_, i) => i % 2));
  assert.deepEqual(values, [Math.log(2), 0, 0, Math.log(2), 0]);
});
