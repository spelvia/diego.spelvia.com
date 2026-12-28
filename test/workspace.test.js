import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanWork, loadWork, search, storeWork, tree } from '../src/lib/workspace.js';

test('stored tabs and drafts are checked like any other input', () => {
  for (const bad of [null, 1, 'x', [], { open: 'a.yaml', drafts: [] }]) assert.deepEqual(cleanWork(bad), { open: [], drafts: {} });
  assert.deepEqual(cleanWork({ open: ['a.yaml', 'a.yaml', '../b.yaml', 3], drafts: { 'a.yaml': 'x', '/etc/x': 'y', 'c.yaml': 4 } }), { open: ['a.yaml'], drafts: { 'a.yaml': 'x' } });
  const kept = new Map(), storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.ok(storeWork(storage, { open: ['a.yaml'], drafts: {} }));
  assert.deepEqual(loadWork(storage).open, ['a.yaml']);
  assert.equal(storeWork({ setItem() { throw new Error('full'); } }, {}), false);
});

test('the tree has folders first, each once', () => {
  assert.deepEqual(tree(['b.yaml', 'x/a.yaml', 'a.yaml', 'x/y/c.yaml', '__proto__.yaml']).map((r) => `${r.depth}${r.folder ? '+' : ' '}${r.name}`),
    ['0+x', '1+y', '2 c.yaml', '1 a.yaml', '0 __proto__.yaml', '0 a.yaml', '0 b.yaml']);
});

test('search gives the place of each line', () => {
  assert.deepEqual(search({ 'b.yaml': 'look:\n  Contrast: 5', 'a.yaml': 'contrast' }, 'contrast').map((f) => [f.path, f.line, f.column]), [['a.yaml', 1, 1], ['b.yaml', 2, 3]]);
  assert.deepEqual(search({ a: 'x' }, '  '), []);
  assert.equal(search({ a: 'x\n'.repeat(999) }, 'x').length, 200);
});
