import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32, createZip, createZips } from '../src/lib/zip.js';

const enc = (s) => new TextEncoder().encode(s);
/** Read a stored ZIP through its index: [[name, text]]. */
async function read(blob) {
  const b = new Uint8Array(await blob.arrayBuffer()), v = new DataView(b.buffer), end = b.length - 22, out = [];
  assert.equal(v.getUint32(end, true), 0x06054b50);
  let at = v.getUint32(end + 16, true); assert.equal(at + v.getUint32(end + 12, true), end);
  for (let n = v.getUint16(end + 10, true); n--;) {
    assert.equal(v.getUint32(at, true), 0x02014b50);
    const crc = v.getUint32(at + 16, true), size = v.getUint32(at + 20, true), len = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true);
    assert.equal(v.getUint32(from, true), 0x04034b50); assert.deepEqual(b.slice(from + 4, from + 30), b.slice(at + 6, at + 32), 'both headers agree');
    const data = b.slice(from + 30 + len, from + 30 + len + size); assert.equal(crc32(data), crc);
    out.push([new TextDecoder().decode(b.slice(at + 46, at + 46 + len)), new TextDecoder().decode(data)]); at += 46 + len;
  }
  return out;
}

test('zip: checksums, names in any script, no two the same', async () => {
  assert.equal(crc32(enc('123456789')), 0xcbf43926);
  const z = createZip(new Date(2026, 11, 27, 9, 30, 20)); assert.equal(z.count, 0);
  for (const [name, text] of [['a', 'one'], ['A', 'two'], ['a', 'three'], ['写真 é', 'four'], ['empty', '']]) await z.add(name, 'jpg', new Blob([text]));
  assert.equal(z.count, 5);
  assert.deepEqual(await read(z.finish()), [['a.jpg', 'one'], ['A-2.jpg', 'two'], ['a-3.jpg', 'three'], ['写真 é.jpg', 'four'], ['empty.jpg', '']]);
});

test('zips: split when full, a large file gets its own, nothing is lost', async () => {
  const made = [], z = createZips(100, (blob, n) => made.push([n, blob]));
  for (const n of [40, 5, 300, 10, 10]) await z.add('p', 'jpg', new Blob(['x'.repeat(n)]));
  assert.equal(z.flush(), 3); assert.equal(z.flush(), 3, 'nothing twice'); assert.deepEqual(made.map(([n]) => n), [1, 2, 3]);
  const sizes = []; for (const [, b] of made) sizes.push((await read(b)).map(([, t]) => t.length)); assert.deepEqual(sizes, [[40, 5], [300], [10, 10]]);
});
