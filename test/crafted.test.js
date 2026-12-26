// Files made to keep the parsers busy. They must give up quickly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMetadata } from '../src/lib/metadata.js';
import { findPreview } from '../src/lib/preview.js';

const u32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const cat = (...a) => Uint8Array.from(Buffer.concat(a.map((x) => Buffer.from(x))));
const box = (type, body) => cat(u32(8 + body.length), [...type].map((c) => c.charCodeAt(0)), body);
const quick = (ms, fn) => { const t = performance.now(), out = fn(); assert.ok(performance.now() - t < ms, `took ${Math.round(performance.now() - t)} ms`); return out; };

test('HEIC with 65535 empty extents for each of 200,000 items', () => {
  const items = 200_000, loc = new Uint8Array(10 + items * 8);
  loc.set([2, 0, 0, 0, 0, 0, ...u32(items)]);
  for (let i = 0; i < items; i++) loc.set([0, 0, 0, 1, 0, 0, 255, 255], 10 + i * 8);
  const infe = box('infe', [2, 0, 0, 0, 0, 9, 0, 0, 69, 120, 105, 102, 0]);
  const file = cat(box('ftyp', [104, 101, 105, 99, 0, 0, 0, 0]), box('meta', cat([0, 0, 0, 0], box('iinf', cat([0, 0, 0, 0, 0, 1], infe)), box('iloc', loc))));
  assert.equal(quick(1000, () => readMetadata(file, 'heic')), null);
});

test('RAW full of false JPEG starts', () => {
  for (const pattern of [[255, 216, 255, 224, 0, 4, 0, 0], [255, 216, 255, 0], [255, 216, 255, 224, 0, 8], [255, 216, 255, 218, 0, 2]]) {
    const file = new Uint8Array(32 << 20);
    for (let i = 0; i + pattern.length <= file.length; i += pattern.length) file.set(pattern, i);
    assert.equal(quick(3000, () => findPreview(file)), null);
  }
});
