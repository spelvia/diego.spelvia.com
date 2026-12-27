import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('every browser suite runs in CI, once', () => {
  const all = [...read('test/browser/all.mjs').matchAll(/^ {2}'?([\w-]+)'?: \['/gm)].map((m) => m[1]);
  const ci = /suites: \[(.*)\]/.exec(read('.github/workflows/test.yml'))[1].split(/[ ,]+/);
  assert.ok(all.length >= 13);
  assert.deepEqual(ci.sort(), all.sort());
});
