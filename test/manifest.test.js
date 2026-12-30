// Edits written as a manifest, and read again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isManifest, manifestOf, openManifest, sha256 } from '../src/lib/manifest.js';
import { cleanGeo, freshGeo } from '../src/lib/geometry.js';
import { cleanMasks } from '../src/lib/masks.js';
import { cleanSpots } from '../src/lib/heal.js';
import { NEUTRAL_LOOK, cleanLook } from '../src/lib/presets.js';

const W = 600, H = 400, bytes = new TextEncoder().encode('a photo');
const photo = { name: 'IMG 1.JPG', bytes, format: 'jpeg', w: W, h: H, wide: true, facts: { iso: 100, camera: 'secret', width: W } };
const how = { format: 'jpeg', quality: 0.8, scale: 1, metaMode: 'strip', colours: 'photo' };
const edits = (more = {}) => ({ adj: cleanLook({ ...NEUTRAL_LOOK, process: 2 }), geo: freshGeo(), masks: [], spots: [], code: null, ...more });
const masks = cleanMasks([
  { type: 'brush', on: true, invert: false, adj: { exposure: 40, hue: 12, process: 2 }, strokes: [{ r: 0.05, soft: 60, erase: false, pts: [0.1, 0.2, 0.5, 0.3] }, { r: 0.01, soft: 0, erase: true, pts: [0.3, 0.25] }] },
  { type: 'linear', on: true, invert: true, adj: { exposure: -20, process: 2 }, x0: 0.5, y0: 0, x1: 0.5, y1: 0.4 },
  { type: 'radial', on: true, invert: false, adj: { clarity: 10, process: 2 }, cx: 0.3, cy: 0.3, rx: 0.2, ry: 0.1, turn: 0.5, feather: 40 },
  { type: 'brush', on: false, invert: false, adj: {}, strokes: [] },
]);
const all = () => edits({
  adj: cleanLook({ ...NEUTRAL_LOOK, process: 2, exposure: 25, hueBlue: 10, curves: { rgb: [[0, 0.1], [1, 1]] } }), masks,
  geo: cleanGeo({ rot: 1, fh: true, angle: 3.5, tilt: { v: 20, h: -10 }, lens: { bend: 30, corners: 20, purple: 40, green: 10 }, fill: false, crop: { x: 0.1, y: 0.05, w: 0.7, h: 0.8 } }),
  spots: cleanSpots([{ x: 0.4, y: 0.2, r: 0.02, sx: 0.5, sy: 0.25, clone: false }, { x: 0.1, y: 0.1, r: 0.01, sx: 0.2, sy: 0.1, clone: true }]),
});
const near = (a, b, path = '') => {
  if (typeof a === 'number' && typeof b === 'number') return assert.ok(Math.abs(a - b) < 2e-5, `${path}: ${a} and ${b}`);
  if (a && b && typeof a === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (k !== 'id') near(a[k], b[k], `${path}.${k}`); return; }
  assert.equal(a, b, path);
};

test('everything comes back', async () => {
  const from = all(), { text, left } = await manifestOf(from, photo, { ...how, scale: 0.5, metaMode: 'noloc' }, 'new');
  assert.deepEqual(left, ['The mask that is turned off is not in it.']);
  assert.ok(isManifest(text)); assert.ok(!text.includes('secret'));
  for (const part of ['kind: Edit', `sha256: "${await sha256(bytes)}"`, 'file: "IMG 1.JPG"', 'iso: 100', 'turn: 90', 'method: clone', 'erase: true', 'colours: p3', 'quality: 80', 'keep: no-location', '- name: "Brush"', '- name: "Linear"']) assert.ok(text.includes(part), `${part}\n${text}`);
  const back = openManifest(text, 'new.yaml'), now = back.edits(W, H);
  assert.equal(back.photo.file, 'IMG 1.JPG');
  near(now.adj, from.adj); near(now.geo, from.geo); near(now.spots, from.spots); near(now.masks, from.masks.slice(0, 3));
  const s = back.settings(W, H);
  near(s.scale, 0.5, 'scale'.padEnd(5)); assert.deepEqual({ ...s, scale: 0 }, { format: 'jpeg', quality: 80, scale: 0, colours: 'photo', metaMode: 'noloc' });
  // Written again it is the same file, so nothing drifts.
  assert.equal((await manifestOf(now, photo, { ...how, scale: s.scale, metaMode: 'noloc' }, 'new')).text, text);
});

test('what it cannot hold is said', async () => {
  const old = (more) => manifestOf(edits({ adj: cleanLook({ ...NEUTRAL_LOOK, exposure: 5 }), ...more }), photo, how, 'a');
  assert.match((await old()).text, /process: 1[^]*colours: srgb/);
  await assert.rejects(old({ masks: masks.slice(0, 1), spots: all().spots }), /the healed spots and the brush masks only with the new processing/);
  await assert.rejects(old({ geo: all().geo }), /the crop, turning and lens fixes only/);
  await assert.rejects(manifestOf(edits({ adj: cleanLook({}) }), photo, { ...how, scale: 0.5 }, 'a'), /the smaller size only/);
  assert.match((await old({ masks: masks.slice(1, 2) })).text, /linear:/, 'a linear one is fine');
  const says = async (p, s) => { const r = await manifestOf(edits(), { ...photo, ...p }, { ...how, ...s }, 'a'); return [r.left.join(' '), r.text]; };
  let [left, text] = await says({}, { format: 'tiff' }); assert.match(left, /16-bit PNG/); assert.match(text, /file: "a\.png"\n {4}format: png\n {4}colours: p3\n {4}bits: 16/);
  [left, text] = await says({}, { format: 'webp', colours: 'srgb' }); assert.match(left, /asks for a JPEG/); assert.match(text, /colours: srgb/);
  [left] = await says({ format: 'heic' }); assert.match(left, /cannot open this kind of photo/);
  assert.doesNotMatch((await says({}, {}))[1], /geometry:|heal:|masks:/, 'nothing about what was not done');
});

test('how a RAW photo starts goes along, and only for RAW with process 2', async () => {
  const raw = { ...photo, name: 'a.dng', format: 'raw', bytes: new TextEncoder().encode('II*\0 and light') }, make = (e, p = raw) => manifestOf(edits(e), p, how, 'a');
  let { text, left } = await make({ develop: 2 });
  assert.deepEqual(left, [], 'Pandorabox opens RAW'); assert.match(text, /\n {2}process: 2\n {2}develop: 2\n/);
  assert.equal(openManifest(text, 'a.yaml').edits(W, H).develop, 2);
  // From before, also as the app wrote it then: nothing is said, and it stays that way.
  ({ text } = await make({ develop: 1 })); assert.doesNotMatch(text, /develop/);
  const back = openManifest(text, 'a.yaml').edits(W, H); assert.equal(back.develop, 1);
  assert.equal((await manifestOf(back, raw, how, 'a')).text, text);
  // Only the JPEG in it could be opened here: Pandorabox may do better.
  assert.match((await make({ develop: 2 }, { ...raw, format: 'jpeg' })).text, /develop: 2/);
  assert.doesNotMatch((await make({ develop: 2 }, photo)).text, /develop/);
  assert.doesNotMatch((await make({ develop: 2, adj: cleanLook({ exposure: 5 }) })).text, /develop/);
  ({ text } = await make({ develop: 2 }));
  for (const bad of ['3', '1', '"2"', 'yes', '']) assert.throws(() => openManifest(text.replace('develop: 2', `develop: ${bad}`), 'a.yaml'), /a\.yaml, line 8: "develop" is 2/, bad);
  assert.throws(() => openManifest(text.replace('process: 2', 'process: 1'), 'a.yaml'), /needs "process: 2"/);
});

test('a manifest made to freeze the page is refused, hours of painting are not', async () => {
  const strokes = (n, r) => Array.from({ length: n }, (_, k) => ({ r, soft: 60, erase: false, pts: Array.from({ length: 600 }, (_, i) => ((i * 37 + k) % 100) / 150) }));
  const open = async (l) => openManifest((await manifestOf(edits({ masks: cleanMasks([{ type: 'brush', on: true, invert: false, adj: { exposure: 5, process: 2 }, strokes: l }]) }), photo, how, 'a')).text, 'a.yaml');
  const bad = await open(strokes(60, 1)); assert.throws(() => bad.edits(W, H), /too many big strokes/);
  const near = strokes(200, 0.03).map((s) => ({ ...s, pts: s.pts.map((_, i) => 0.2 + (i >> 1) * 0.001) }));
  assert.equal((await open(near)).edits(W, H).masks[0].strokes.length, 200);
});

test('a manifest from the terminal opens, a broken one says where', () => {
  const text = readFileSync(new URL('fixtures/painted.yaml', import.meta.url), 'utf8');
  const m = openManifest(text, 'painted.yaml'), { adj, geo, masks } = m.edits(160, 240);
  assert.deepEqual([adj.exposure, geo.rot, geo.fh, masks.length, masks[0].strokes.length, masks[1].invert], [35, 1, true, 2, 3, true]);
  assert.throws(() => openManifest(text.replace('exposure: 35', 'exposure: loud'), 'a.yaml'), /^Error: a\.yaml, line \d+: /);
  assert.throws(() => openManifest('kind: Edit', 'a.yaml'), /A manifest starts with/);
  assert.ok(!isManifest('kind: Preset\n') && isManifest('kind: "Edit"\n'));
});

test('a manifest of a pipeline is not opened as something else', () => {
  const text = 'apiVersion: pandora/v1\nkind: Edit\nmetadata:\n  name: p\nspec:\n  engine: "0.14.0"\n  process: 2\n  photo:\n    file: a.jpg\n    sha256: ' + 'a'.repeat(64) + '\n    width: 60\n    height: 40\n  jobs:\n    - name: base\n      look:\n        contrast: 10\n    - name: grey\n      look:\n        saturation: -100\n  output:\n    format: png\n    bits: 8\n    colours: srgb\n    keep: nothing\n';
  assert.ok(isManifest(text));
  assert.throws(() => openManifest(text, 'p.yaml'), /p\.yaml is of a picture from a pipeline.*pandorabox reproduce p\.yaml a\.jpg/);
});
