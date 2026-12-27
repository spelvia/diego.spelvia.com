import assert from 'node:assert/strict';
import test from 'node:test';
import { withParts } from '../src/lib/batch.js';

test('copying edits takes only the chosen parts, never the file name', () => {
  const of = (n) => ({ adj: n, applied: n, geo: n, masks: n, spots: n, outName: n }), a = of(1), b = of(2);
  assert.deepEqual(withParts(b, a, {}), b);
  for (const [part, keys] of Object.entries({ look: ['adj', 'applied'], crop: ['geo'], masks: ['masks'], spots: ['spots'] })) {
    const got = withParts(b, a, { [part]: true }); for (const k of Object.keys(b)) assert.equal(got[k], keys.includes(k) ? 1 : 2, `${part}: ${k}`);
  }
});
