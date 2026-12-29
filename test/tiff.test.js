import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTiff, parseTiff, readMetadata } from '../src/lib/metadata.js';
import { colourProfile } from '../src/lib/icc.js';
import { readTiff } from './tiff.mjs';

const txt = (s) => ({ type: 2, count: s.length + 1, data: new TextEncoder().encode(s + '\0') });
const META = { ifd0: new Map([[0x0110, txt('T-1')]]), exif: new Map([[0x9003, txt('2026:12:25 10:00:00')]]), gps: new Map([[1, txt('S')]]) };

test('TIFF: the head points at the pixels that follow it', () => {
  const w = 5, h = 7, px = new Uint16Array(w * h * 3).map((_, i) => i * 601), icc = colourProfile();
  for (const [meta, location] of [[null, false], [META, false], [META, true]]) for (const rows of [3, 7, 512]) {
    const head = buildTiff(meta, { location, w, h, rows, icc }), file = new Uint8Array(head.length + px.byteLength);
    file.set(head); file.set(new Uint8Array(px.buffer), head.length);
    const t = readTiff(file);
    assert.deepEqual([t.w, t.h, t.strips], [w, h, Math.ceil(h / rows)]);
    assert.deepEqual(t.px, px); assert.deepEqual(t.icc, icc);
    const m = readMetadata(file, 'raw'); // only what was asked for
    assert.equal(m.ifd0.has(0x0110), !!meta); assert.equal(m.exif.has(0x9003), !!meta); assert.equal(m.gps.size > 0, location);
  }
  assert.equal(parseTiff(buildTiff(null, { location: true, w, h, rows: 3, icc })).exif.size, 0);
});

test('colour profile: sizes and offsets add up, and white is white', () => {
  const p = colourProfile(), v = new DataView(p.buffer), n = v.getUint32(128), name = (at) => String.fromCharCode(...p.subarray(at, at + 4));
  assert.equal(v.getUint32(0), p.length); assert.equal(name(36), 'acsp'); assert.equal(n, 9);
  const sum = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const at = v.getUint32(136 + i * 12), size = v.getUint32(140 + i * 12);
    assert.ok(at % 4 === 0 && at >= 132 + n * 12 && at + size <= p.length);
    if (/[rgb]XYZ/.test(name(132 + i * 12))) for (let k = 0; k < 3; k++) sum[k] += v.getInt32(at + 8 + k * 4) / 65536;
  }
  assert.ok(sum.every((s, i) => Math.abs(s - [0.9642, 1, 0.8249][i]) < 0.0003), `${sum}`);
});
