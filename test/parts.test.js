// Modules that need a browser or a server around them, tested with stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { gestures } from '../src/lib/gestures.js';
import { buildExif, describe, parseTiff, readMetadata, takenAt } from '../src/lib/metadata.js';
import { loadImage, FULL_PIXELS, SMALL_PIXELS, pixelLimit } from '../src/lib/image.js';
import { findPreview } from '../src/lib/preview.js';
import { peak } from '../src/lib/histogram.js';
import { BUILT_IN, cleanName, loadCopied, NEUTRAL_LOOK, sameLook, storeCopied } from '../src/lib/presets.js';
import { autosaveOn, cleanPhoto, markRestoring, matches, restoreCrashed, setAutosave, sortPhotos } from '../src/lib/library.js';
import { makeCr3, makeDng, makeHeif } from './fixtures.mjs';

const enc = (s) => new TextEncoder().encode(s);
const txt = (s) => ({ type: 2, count: s.length + 1, data: enc(s + '\0') });
const deg = (d) => ({ type: 5, count: 3, data: new Uint8Array(new Uint32Array([d, 1, 0, 1, 0, 1]).buffer) });
const META = { ifd0: new Map([[0x010f, txt('Testcam')], [0x0110, txt('T-1')]]), exif: new Map([[0x9003, txt('2026:12:25 10:00:00')]]), gps: new Map([[1, txt('S')], [2, deg(8)], [3, txt('E')], [4, deg(115)]]) };
const FACTS = { camera: 'Testcam T-1', date: '2026-12-25 10:00', location: true };
const tiff = buildExif(META, { location: true, w: 9, h: 9 });

test('metadata is read from HEIC, AVIF, Canon CR3, Fuji RAF and DNG', () => {
  assert.deepEqual(describe(readMetadata(makeHeif(tiff), 'heic')), FACTS);
  assert.deepEqual(describe(readMetadata(makeHeif(tiff, 'avif'), 'avif')), FACTS);
  // CR3 keeps each part as the first directory of its own TIFF block.
  const part = (k) => { const n = META[k].size; return buildExif({ ifd0: META[k], exif: new Map(), gps: new Map() }, { location: false, w: 1, h: n }); };
  assert.equal(describe(readMetadata(makeCr3({ ifd0: part('ifd0'), exif: part('exif'), gps: part('gps') }), 'raw')).camera, 'Testcam T-1');
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, (tiff.length + 8) >> 8, (tiff.length + 8) & 255, ...enc('Exif\0\0'), ...tiff, 0xff, 0xd9]);
  const raf = new Uint8Array(100 + jpg.length); raf.set(enc('FUJIFILMCCD-RAW ')); const v = new DataView(raf.buffer); v.setUint32(84, 100); v.setUint32(88, jpg.length); raf.set(jpg, 100);
  assert.deepEqual(describe(readMetadata(raf, 'raw')), FACTS);
  assert.equal(describe(readMetadata(makeDng(16, 16, () => [0, 0, 0]), 'raw')).camera, 'Testcam R-1');
  assert.equal(readMetadata(new Uint8Array(40), 'heic'), null);
  assert.ok(parseTiff(tiff));
});

test('loadImage refuses bad input before decoding anything', async () => {
  await assert.rejects(loadImage('x', 4096), /not a file/);
  await assert.rejects(loadImage(new File([], 'a.jpg'), 4096), /empty/);
  await assert.rejects(loadImage(new File(['<svg/>'], 'a.jpg'), 4096), /Not a supported image/);
  const big = new File(['x'], 'a.jpg'); Object.defineProperty(big, 'size', { value: 201 * 1024 * 1024 });
  await assert.rejects(loadImage(big, 4096), /over 200 MB/);
});

test('settings kept in the browser survive refusals and nonsense', () => {
  const mem = new Map();
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  assert.equal(autosaveOn(), true); setAutosave(false); assert.equal(autosaveOn(), false); setAutosave(true); assert.equal(autosaveOn(), true);
  assert.equal(restoreCrashed(), null); markRestoring('a'); assert.equal(restoreCrashed(), 'a'); markRestoring(null); assert.equal(restoreCrashed(), null);
  assert.equal(loadCopied(localStorage), null); storeCopied(localStorage, { ...NEUTRAL_LOOK, exposure: 500 }); assert.equal(loadCopied(localStorage).exposure, 100);
  mem.set('pandora.copied', '{no'); assert.equal(loadCopied(localStorage), null);
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(autosaveOn(), true); setAutosave(false); assert.equal(restoreCrashed(), null);
  delete globalThis.localStorage;
});

test('built-in presets have unique names and each changes the picture', () => {
  const all = BUILT_IN.flatMap(([, list]) => list);
  assert.equal(new Set(all.map((p) => p.id)).size, all.length);
  for (const p of all) assert.ok(!sameLook(p.look, NEUTRAL_LOOK), p.id);
  assert.equal(cleanName('  a\u202E\u0000b ' + 'x'.repeat(99)).length, 40);
});

test('the histogram scale ignores the clipped end bins', () => {
  const bins = () => new Uint32Array(256), h = { r: bins(), g: bins(), b: bins() };
  assert.equal(peak(h), 1); h.r[255] = 9999; h.g[0] = 9999; h.b[100] = 7; assert.equal(peak(h), 7);
});

test('gestures: pan, pinch, double tap, hold, wheel, Safari trackpad', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const on = {}, calls = [];
  const el = { addEventListener: (k, f) => (on[k] = f), removeEventListener: (k) => delete on[k], getBoundingClientRect: () => ({ left: 10, top: 10 }), setPointerCapture() {} };
  let enabled = true, tool = false;
  const stop = gestures(el, { enabled: () => enabled, onpan: (...a) => calls.push(['pan', ...a]), onzoom: (...a) => calls.push(['zoom', ...a]), ontoggle: (...a) => calls.push(['toggle', ...a]), onhold: (v) => calls.push(['hold', v]), ontap: () => tool });
  const ev = (type, x, y, extra = {}) => on[type]({ type, clientX: x, clientY: y, pointerId: 1, button: 0, timeStamp: 0, target: { closest: () => null }, preventDefault() {}, ...extra });
  const take = () => calls.splice(0);

  ev('pointerdown', 50, 50); ev('pointermove', 52, 50); assert.deepEqual(take(), [], 'a shaky tap is not a pan');
  ev('pointermove', 70, 60); ev('pointerup', 70, 60); assert.deepEqual(take(), [['pan', 20, 10]]);
  for (const s of [100, 250]) { ev('pointerdown', 50, 50); ev('pointerup', 50, 50, { timeStamp: s }); } assert.deepEqual(take(), [['toggle', 40, 40]]);
  for (const s of [1000, 1900]) { ev('pointerdown', 50, 50); ev('pointerup', 50, 50, { timeStamp: s }); } assert.deepEqual(take(), [], 'too slow for a double tap');
  tool = true; for (const s of [3000, 3100]) { ev('pointerdown', 50, 50); ev('pointerup', 50, 50, { timeStamp: s }); } assert.deepEqual(take(), [], 'a tool takes the taps'); tool = false;
  ev('pointerdown', 50, 50); t.mock.timers.tick(300); ev('pointermove', 90, 90, { timeStamp: 300 }); ev('pointerup', 90, 90, { timeStamp: 300 }); assert.deepEqual(take(), [['hold', true], ['hold', false]], 'holding never pans');
  for (const s of [5000, 5100]) { ev('pointerdown', 50, 50, { timeStamp: s }); t.mock.timers.tick(300); ev('pointerup', 50, 50, { timeStamp: s + 60 }); }
  assert.deepEqual(take().at(-1), ['toggle', 40, 40], 'quick taps on a slow device are still taps');
  ev('pointerdown', 50, 50); ev('pointerdown', 150, 50, { pointerId: 2 }); ev('pointermove', 250, 50, { pointerId: 2 });
  assert.deepEqual(take(), [['pan', 50, 0], ['zoom', 2, 140, 40]]); t.mock.timers.tick(300); assert.deepEqual(take(), [], 'a pinch never holds');
  ev('gesturechange', 50, 50, { scale: 3 }); assert.deepEqual(take(), [], 'fingers already handled'); ev('pointerup', 250, 50, { pointerId: 2 }); ev('pointercancel', 50, 50);
  ev('wheel', 50, 50, { deltaX: 3, deltaY: 4, deltaMode: 0 }); assert.deepEqual(take(), [['pan', -3, -4]]);
  ev('wheel', 50, 50, { deltaX: 0, deltaY: -500, deltaMode: 0, ctrlKey: true }); const [z] = take(); assert.ok(z[0] === 'zoom' && Math.abs(z[1] - Math.exp(0.4)) < 1e-9);
  ev('gesturestart', 50, 50); ev('gesturechange', 50, 50, { scale: 2 }); ev('gesturechange', 50, 50, { scale: 3 }); assert.deepEqual(take(), [['zoom', 2, 40, 40], ['zoom', 1.5, 40, 40]]);
  enabled = false; ev('pointerdown', 50, 50); ev('wheel', 50, 50, { deltaX: 1, deltaY: 1 }); assert.deepEqual(take(), []);
  stop(); assert.deepEqual(on, {});
});

test('offline worker: saves its files, cleans up old copies, prefers a fresh page, ignores the rest', async () => {
  const on = {}, store = new Map([['pandora-old', new Map()], ['someone-else', new Map()]]);
  let net = async (u) => ({ ok: true, redirected: false, from: 'net', url: u });
  const caches = {
    open: async (n) => { if (!store.has(n)) store.set(n, new Map()); return { put: async (u, r) => store.get(n).set(u, r) }; },
    keys: async () => [...store.keys()], delete: async (n) => store.delete(n), match: async (u, { cacheName }) => store.get(cacheName)?.get(u),
  };
  const code = readFileSync(new URL('../src/sw/sw.js', import.meta.url), 'utf8').replace("'__VERSION__'", "'v2'").replace("['__FILES__']", "['/', '/assets/a.js']");
  const self = { addEventListener: (k, f) => (on[k] = f), location: { origin: 'https://x.test' }, clients: { claim: async () => {} } };
  vm.runInNewContext(code, { self, caches, URL, AbortSignal, fetch: (...a) => net(...a) });
  const fire = async (k) => { let p; on[k]({ waitUntil: (x) => (p = x) }); await p; };
  const get = async (url, extra = {}) => { let p = 'untouched'; on.fetch({ request: { url, method: 'GET', mode: 'no-cors', ...extra }, respondWith: (x) => (p = x) }); return p; };

  const good = net; net = async () => ({ ok: false }); await assert.rejects(fire('install'), /could not save/); net = good;
  await fire('install'); await fire('activate');
  assert.deepEqual([...store.keys()], ['someone-else', 'pandora-v2']); assert.equal(store.get('pandora-v2').size, 2);
  const saved = store.get('pandora-v2').get('/'), nav = { mode: 'navigate' };
  assert.equal((await get('https://x.test/', nav)).from, 'net'); assert.notEqual(await get('https://x.test/', nav), saved);
  net = async () => { throw new Error('offline'); }; assert.equal(await get('https://x.test/', nav), saved);
  net = async () => ({ ok: false, status: 500 }); assert.equal(await get('https://x.test/', nav), saved, 'a broken server does not replace a working copy');
  assert.equal(await get('https://x.test/assets/a.js'), store.get('pandora-v2').get('/assets/a.js'));
  for (const [url, extra] of [['https://x.test/other', {}], ['https://evil.test/assets/a.js', {}], ['https://x.test/', { method: 'POST' }], ['https://x.test/other', nav]]) assert.equal(await get(url, extra), 'untouched', url);
});

test('the largest ordinary JPEG inside a RAW file is found', () => {
  // Header, size, scan with an escaped 0xff and a restart marker, end.
  const jpg = (w, h, kind = 0xc0) => [0xff, 0xd8, 0xff, kind, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xff, 0xda, 0, 2, 1, 0xff, 0, 2, 0xff, 0xd0, 3, 0xff, 0xd9];
  const small = jpg(160, 120), large = jpg(1600, 1200), sensor = jpg(6000, 4000, 0xc3), junk = [0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2, 0xff];
  assert.deepEqual([...findPreview(new Uint8Array([1, 2, ...small, ...junk, ...sensor, ...large, 9]))], large);
  assert.equal(findPreview(new Uint8Array([...sensor, ...junk])), null);
  assert.equal(findPreview(new Uint8Array(large.slice(0, -2))), null, 'cut off');
  assert.equal(findPreview(new Uint8Array(0)), null);
});

test('stars, flags and dates: stored values are checked, filters and order', () => {
  const p = (o) => cleanPhoto({ id: 'a', ...o });
  assert.deepEqual([p({}).stars, p({}).flag, p({}).taken], [0, 0, null]);
  for (const bad of [6, -1, 2.5, '3', NaN]) assert.equal(p({ stars: bad }).stars, 0);
  for (const bad of [2, '1', {}]) assert.equal(p({ flag: bad }).flag, 0);
  assert.equal(p({ taken: 'x' }).taken, null); assert.equal(p({ taken: 0 }).taken, 0);
  const list = [['IMG_10', 3, 1, 300], ['img_9', 5, 0, 0], ['IMG_2', 0, -1, 100]].map(([name, stars, flag, taken], i) => p({ id: name, name, stars, flag, taken, mod: 200, added: i + 1 }));
  const names = (l) => l.map((x) => x.name).join();
  assert.equal(names(sortPhotos(list, 'name')), 'IMG_2,img_9,IMG_10'); assert.equal(names(sortPhotos(list, 'taken')), 'IMG_2,img_9,IMG_10', 'no date: the file date'); assert.equal(names(sortPhotos(list, 'added')), 'IMG_10,img_9,IMG_2');
  const pass = (flag, stars = 0) => names(list.filter((x) => matches(x, { flag, stars })));
  assert.equal(pass('all'), 'IMG_10,img_9,IMG_2'); assert.equal(pass('picked'), 'IMG_10'); assert.equal(pass('open'), 'IMG_10,img_9'); assert.equal(pass('none'), 'img_9'); assert.equal(pass('rejected'), 'IMG_2'); assert.equal(pass('all', 4), 'img_9');
});

test('takenAt reads the date and refuses nonsense', () => {
  const at = (s) => takenAt({ exif: new Map([[0x9003, { type: 2, count: s.length + 1, data: enc(s + '\0') }]]) });
  assert.equal(at('2026:12:25 10:20:30'), new Date(2026, 11, 25, 10, 20, 30).getTime());
  for (const bad of ['0000:00:00 00:00:00', '    :  :     :  :  ', '2026-12-25', '']) assert.equal(at(bad), 0, bad);
  assert.equal(takenAt(null), 0);
});

test('size limit: full on computers, small on phones and with little memory, but not on what Brave makes up', () => {
  const as = (coarse, nav) => { globalThis.matchMedia = () => ({ matches: coarse }); Object.defineProperty(globalThis, 'navigator', { configurable: true, value: nav }); return pixelLimit(); }, was = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    assert.equal(as(false, { deviceMemory: 16 }), FULL_PIXELS); assert.equal(as(false, {}), FULL_PIXELS, 'Safari and Firefox do not say');
    assert.equal(as(true, {}), SMALL_PIXELS); assert.equal(as(false, { deviceMemory: 4 }), SMALL_PIXELS); assert.equal(as(false, { deviceMemory: 4, brave: {} }), FULL_PIXELS);
  } finally { delete globalThis.matchMedia; if (was) Object.defineProperty(globalThis, 'navigator', was); }
});
