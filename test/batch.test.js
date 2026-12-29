import assert from 'node:assert/strict';
import test from 'node:test';
import { withParts } from '../src/lib/batch.js';

test('copying edits takes only the chosen parts, never the file name', () => {
  const of = (n) => ({ adj: n, applied: n, code: { files: [{ file: `${n}.yaml`, text: '' }], look: n, masks: n, geometry: n }, geo: { crop: n, tilt: n, lens: n }, masks: n, spots: n, outName: n }), a = of(1), b = of(2);
  assert.deepEqual(withParts(b, a, {}), b);
  // Which files go along: code.test.js.
  const parts = { look: { adj: 1, applied: 1, code: { ...a.code, masks: 2, geometry: 2 } }, crop: { geo: { crop: 1, tilt: 1, lens: 2 }, code: { ...b.code, geometry: 1 } }, lens: { geo: { crop: 2, tilt: 2, lens: 1 } }, masks: { masks: 1, code: { ...b.code, masks: 1 } }, spots: { spots: 1 } };
  for (const [part, changed] of Object.entries(parts)) assert.deepEqual(withParts(b, a, { [part]: true }), { ...b, ...changed }, part);
});
