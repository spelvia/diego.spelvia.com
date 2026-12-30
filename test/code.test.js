import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFile, blank, cleanCode, cleanPath, codeFor, factsFrom, factsOf, followSliders, loadFiles, refit, runCode, storeFiles } from '../src/lib/code.js';
import { changedAt, colour, complete, indentLines, newLine, pathAt } from '../src/lib/editor.js';
import { BUILT_IN, NEUTRAL_LOOK, sameLook } from '../src/lib/presets.js';
import { RANGES } from '../src/lib/renderer.js';
import { cleanEdits, isEdited } from '../src/lib/library.js';
import { buildExif, embedExif, parseTiff, readMetadata } from '../src/lib/metadata.js';
import { LIMITS, SETTINGS, compile } from '../src/engine/index.js';
import { file as whole } from './aureliano.js';

const one = (path, spec, more) => ({ file: path, text: whole(spec, path.replace(/\W/g, '-')), values: {}, known: [], ...more });
const code = (spec, more) => ({ files: [one('photo.yaml', spec, more)], look: NEUTRAL_LOOK });
const having = (c, values) => c.files.map((f) => ({ ...f, values }));
const NIGHT = code('values:\n  mood: 40\nlook:\n  contrast: = values.mood   # mine\n  noise: = if(photo.iso > 3200, 50, 10)\n');

test('Aureliano files and the sliders have the same settings and ranges', () => {
  assert.deepEqual(Object.fromEntries(SETTINGS.map((s) => [s.key, [s.min, s.max]])), { ...RANGES });
});

test('every built-in preset survives as code', () => {
  for (const [, list] of BUILT_IN) for (const p of list) assert.ok(sameLook(runCode([{ file: 'a.yaml', text: codeFor(p.look, p.name) }], {}, {}).look, p.look), p.id);
  assert.ok(sameLook(runCode([{ file: 'a.yaml', text: codeFor(NEUTRAL_LOOK) }], {}, {}).look, NEUTRAL_LOOK));
});

test('values that no longer fit go back to the default', () => {
  const r = runCode(having(NIGHT, { mood: 70, gone: 1 }), {}, {});
  assert.deepEqual([r.look.contrast, r.files[0].values], [70, { mood: 70 }]);
  assert.equal(runCode(having(NIGHT, { mood: 700 }), {}, {}).look.contrast, 40);
  assert.equal(runCode(having(NIGHT, { mood: 'x' }), {}, {}).look.contrast, 40);
});

test('a slider changes its own line; mistakes leave the code alone', () => {
  const now = runCode(NIGHT.files, { iso: 100 }, {}).look, next = followSliders(NIGHT, { ...now, contrast: 5, grain: 9 }, { iso: 100 }, {});
  assert.equal(next.files[0].text, whole('values:\n  mood: 40\nlook:\n  contrast: 5   # mine\n  noise: = if(photo.iso > 3200, 50, 10)\n  grain: 9\n', 'photo-yaml'));
  assert.equal(next.look.contrast, 5);
  assert.equal(followSliders(code('look:\n  contrast: = (\n'), { ...NEUTRAL_LOOK, grain: 9 }, {}, {}), null);
});

test('facts about the photo from its metadata', () => {
  const txt = (s) => ({ type: 2, count: s.length + 1, data: new TextEncoder().encode(`${s}\0`) }), short = (n) => ({ type: 3, count: 1, data: new Uint8Array([n & 255, n >> 8]) });
  const ratio = (a, b) => ({ type: 5, count: 1, data: new Uint8Array(new Uint32Array([a, b]).buffer) });
  const meta = { ifd0: new Map([[0x010f, txt('SONY')], [0x0110, txt('ILCE-7M4')]]), gps: new Map(),
    exif: new Map([[0x8827, short(6400)], [0x829d, ratio(28, 10)], [0x829a, ratio(1, 250)], [0x920a, ratio(35, 1)], [0xa434, txt('FE 35mm')]]) };
  const want = { iso: 6400, aperture: 2.8, shutter: 0.004, focalLength: 35, camera: 'SONY ILCE-7M4', lens: 'FE 35mm', width: 600, height: 400, raw: false };
  assert.deepEqual(factsFrom(meta, 'jpeg', { w: 600, h: 400 }), want);
  assert.deepEqual(factsFrom(parseTiff(buildExif(meta, { location: false, w: 600, h: 400 })), 'raw', null), { ...want, width: null, height: null, raw: true });
  assert.deepEqual(factsFrom(null, 'png', null), { iso: null, aperture: null, shutter: null, focalLength: null, camera: null, lens: null, width: null, height: null, raw: false });
  const odd = { ifd0: new Map([[0x010f, short(3)]]), exif: new Map([[0x8827, short(0)], [0x829d, ratio(1, 0)], [0x829a, txt('x')]]) };
  assert.ok(Object.values(factsFrom(odd, 'jpeg', null)).every((v) => v === null || v === false));
});

test('copied code is worked out again for the other photo', async () => {
  const exif = (iso) => buildExif({ ifd0: new Map(), exif: new Map([[0x8827, { type: 3, count: 1, data: new Uint8Array([iso & 255, iso >> 8]) }]]), gps: new Map() }, { location: false, w: 1, h: 1 });
  const jpeg = (iso) => new File([embedExif(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xd9, 0, 0, 0, 0]), 'jpg', exif(iso), 1, 1)], 'a.jpg');
  assert.equal(factsFrom(readMetadata(new Uint8Array(await jpeg(6400).arrayBuffer()), 'jpeg')).iso, 6400);
  assert.equal((await factsOf(jpeg(200), {})).iso, 200);
  const look = runCode(NIGHT.files, { iso: 100 }, {}).look, edits = { adj: look, code: { ...NIGHT, look } };
  const there = await refit(edits, jpeg(6400), {}, 4096);
  assert.deepEqual([there.adj.noise, there.code.look.noise, there.code.files], [50, 50, NIGHT.files]);
  // Sliders moved while the code had mistakes: the picture wins.
  const stale = { adj: { ...look, noise: 1 }, code: { ...NIGHT, look } };
  const kept = await refit(stale, jpeg(6400), {}, 4096);
  assert.deepEqual([kept.adj, kept.code.look], [stale.adj, look]);
});

test('stored code and files are checked', () => {
  for (const bad of [{ text: 'aureliano: 1\n' }, { files: 5 }, { files: [] }, { files: [null, { text: 5 }, { text: 'x'.repeat(70_000) }] }]) assert.equal(cleanEdits({ code: bad }).code, null);
  assert.equal(cleanEdits({}).code, null);
  const c = cleanCode({ files: [{ text: 'x', file: '../../etc', values: { mood: 1, __proto__: 2, Bad: 3, list: [], n: NaN }, known: [1, -1, 'x'] }, { file: 'photo.yaml', text: 'same path' }, { file: 'b.yaml', text: 'y' }], look: { contrast: 900 } });
  assert.deepEqual([c.files, c.look.contrast], [[{ file: 'photo.yaml', text: 'x', values: { mood: 1 }, known: [1] }, { file: 'b.yaml', text: 'y', values: {}, known: [] }], 100]);
  assert.equal(cleanCode({ files: Array.from({ length: 50 }, (_, i) => ({ file: `${i}.yaml`, text: '' })) }).files.length, LIMITS.moreFiles);
  assert.equal(isEdited(cleanEdits({ code: c })), true);
  assert.equal(isEdited(cleanEdits({})), false);
  const box = new Map(), storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  assert.equal(storeFiles(storage, { 'a/b.yaml': 'x' }), '');
  assert.deepEqual(loadFiles(storage), { 'a/b.yaml': 'x' });
  box.set('diego.files', JSON.stringify({ '../a.yaml': 'x', 'b.yaml': 5, 'c.yaml': 'ok' }));
  assert.deepEqual(loadFiles(storage), { 'c.yaml': 'ok' });
  box.set('diego.files', '{');
  assert.deepEqual(loadFiles(storage), {});
  assert.match(storeFiles(storage, Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`${i}.yaml`, '']))), /room for/);
  assert.match(storeFiles({ setItem() { throw new Error(); } }, {}), /Download/);
  for (const [a, b] of [['mine', 'mine.yaml'], ['a/b.yml', 'a/b.yml'], ['../x', null], ['', null], ['/x', null], ['a\u202eb', 'ab.yaml']]) assert.equal(cleanPath(a), b);
  for (let n = 90; n < 130; n++) { const p = cleanPath('é'.repeat(n)); assert.ok(p.length <= 100); assert.equal(cleanPath(p), p); }
  for (const odd of [`${'a'.repeat(94)}\u{1F600}b`, './ foo', 'a/../ b', 'x.yaml.yaml', '.yaml', 'a/.yaml', ' . ', 'a//b/', '\ud800', 'e\u0301'.repeat(96)]) { const p = cleanPath(odd); if (p !== null) assert.equal(cleanPath(p), p, JSON.stringify(odd)); }
});

test('colours never change the text', () => {
  const lines = ['', '  contrast: = if(photo.iso > 3200, 50, 10) # why', "a: '= x' # b", '    - [0, = values.s / 100]', 'k: { a: 1, b: "x # y" }', '# note', '- - a', 'x:y # z', "'", '"', '=', ' = ', 'a: ==', 'a: [=, =]', 'label: Mood = 3 #x', 'name: it\'s', '\t\0é日本'];
  let seed = 5;
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }, bits = ['a', '1', ' ', ':', ': ', '=', '#', ' #', '"', "'", '[', ']', '{', '}', ',', '-', '- ', '.', 'values.a', '(', '\t', 'é'];
  for (let i = 0; i < 5000; i++) lines.push(Array.from({ length: r() * 14 }, () => bits[Math.floor(r() * bits.length)]).join(''));
  for (const l of lines) assert.equal(colour(l).map(([, t]) => t).join(''), l);
  const kinds = (l) => Object.fromEntries(colour(l).filter(([k]) => k).map(([k, t]) => [t, k]));
  assert.deepEqual(kinds('  noise: = max(photo.iso, 5) # x'), { noise: 'key', '=': 'op', max: 'name', '(': 'op', 'photo.iso': 'ref', ',': 'op', ' ': 'op', 5: 'num', ')': 'op', '# x': 'note' });
});

test('suggestions follow the place in the file', () => {
  const at = (t, more) => { const caret = t.indexOf('|'); return complete(t.replace('|', ''), caret, more)?.items.map((i) => i.label) ?? null; };
  assert.deepEqual(at('ap|'), ['apiVersion']);
  assert.equal(complete('ki', 2).items[0].insert, 'kind: Preset');
  assert.deepEqual(at('metadata:\n  na|'), ['name']);
  assert.deepEqual(at('spec:\n  lo|'), ['look']);
  assert.deepEqual(at('spec:\n  look:\n    contr|'), ['contrast']);
  assert.deepEqual(at('spec:\n  look:\n    mixer:\n      re|'), ['red', 'green']);
  assert.deepEqual(at('spec:\n  look:\n    mixer:\n      red:\n        s|'), ['saturation']);
  assert.deepEqual(at('spec:\n  look:\n    grading:\n      all:\n        hue: 1\n        |', { asked: true }), ['strength', 'brightness']);
  assert.deepEqual(at('spec:\n  look:\n    curves:\n      bl|'), ['blue']);
  assert.deepEqual(at('spec:\n  look:\n    noise: = photo.i|'), ['iso']);
  assert.ok(at('spec:\n  look:\n    noise: = photo.|').includes('iso'));
  assert.deepEqual(at('spec:\n  look:\n    noise: = values.|', { values: [{ key: 'mood', type: 'number' }] }), ['mood']);
  assert.equal(at('spec:\n  look:\n    noise: = values.|'), null);
  assert.ok(at('spec:\n  look:\n    noise: = 5 + m|').includes('min'));
  assert.deepEqual(at('spec:\n  extends: fi|', { files: ['base/film.yaml'] }), ['base/film.yaml']);
  for (const t of ['|', '# lo|', 'lo|', 'metadata:\n  name: lo|', 'spec:\n  look:\n    noise: = contains(photo.lens, "m|', 'spec:\n  look:\n    con|trast', 'spec:\n  values:\n    mo|', 'spec:\n  look:\n    noise: 5|', 'odd:\n  lo|']) assert.equal(at(t), null, t);
  assert.deepEqual(pathAt(['a:', '  b:', '', '    c'], 3), ['a', 'b']);
});

test('keys that write more than one character', () => {
  assert.equal(newLine('look:', 5), '\n  ');
  assert.equal(newLine('  mixer: # x', 12), '\n    ');
  assert.equal(newLine('  a: 1', 6), '\n  ');
  assert.equal(newLine('\nx', 0), '\n');
  assert.deepEqual(indentLines('a\nb\nc', 0, 3, false), { from: 0, to: 3, insert: '  a\n  b' });
  assert.equal(indentLines('  a\n b', 3, 6, true).insert, 'a\nb');
  assert.equal(changedAt('a: 1\nb', 'a: 25\nb'), 5);
  assert.equal(changedAt('abc', 'abc'), 0);
});

test('several files: a slider changes the file its setting comes from', () => {
  const film = one('film.yaml', 'values:\n  s: 20\nlook:\n  grain: = values.s\n  curves: { red: [[0, 0.1], [1, 1]] }\n'), mine = one('photo.yaml', 'look:\n  contrast: 5\n'), top = one('top.yaml', 'look:\n  fade: 7\n');
  const c = { files: [film, mine, top], look: NEUTRAL_LOOK }, now = runCode(c.files, {}, {}).look;
  assert.deepEqual([now.grain, now.contrast, now.fade], [20, 5, 7]);
  const texts = (adj) => followSliders(c, { ...now, ...adj }, {}, {}).files.map((f, i) => (f.text === c.files[i].text ? '' : f.text));
  assert.deepEqual(texts({}), ['', '', '']);
  assert.deepEqual(texts({ grain: 3 }), [film.text.replace('= values.s', '3'), '', '']);
  assert.deepEqual(texts({ fade: 1 }), ['', '', top.text.replace('7', '1')]);
  assert.deepEqual(texts({ dehaze: 4 }), ['', `${mine.text}    dehaze: 4\n`, ''], 'a new one goes in photo.yaml');
  assert.deepEqual(followSliders({ ...c, files: [film, top] }, { ...now, contrast: 9 }, {}, {}).files.map((f) => /contrast: 9/.test(f.text)), [false, true], 'or else in the last file');
  const line = [[0, 0], [1, 1]], curves = { rgb: line, r: [[0, 0.2], [1, 1]], g: line, b: [[0, 0.3], [1, 1]] };
  const [a, b] = texts({ curves }); assert.match(a, /0\.2/); assert.match(b, /blue/);
  assert.equal(runCode(followSliders(c, { ...now, curves: null }, {}, {}).files, {}, {}).look.curves, null);
});

test('sliders and files agree after any change', () => {
  let seed = 9; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const files = [one('film.yaml', 'look:\n  grain: 5\n  grading: { shadows: { hue: 215, strength: 0 } }\n'), one('b.yaml', 'extends: base.yaml\nlook:\n  contrast: = 1 + 1\n'), one('photo.yaml', '')], shelf = { 'base.yaml': whole('look:\n  fade: 4\n  mixer: { red: { hue: 3 } }\n') };
  let c = { files, look: runCode(files, {}, shelf).look };
  for (let i = 0; i < 150; i++) {
    const adj = { ...c.look };
    for (let k = 0; k < 3; k++) { const s = SETTINGS[Math.floor(rnd() * SETTINGS.length)]; adj[s.key] = Math.round(s.min + rnd() * (s.max - s.min)); }
    c = followSliders(c, adj, {}, shelf); assert.ok(c, `round ${i}`);
    assert.ok(sameLook(runCode(c.files, {}, shelf).look, adj) && sameLook(c.look, adj));
  }
});

test('applying: on top, in place of the same path or name, and only so many', () => {
  const a = one('a.yaml', ''), b = one('b.yaml', ''), names = (l) => l.map((f) => f.file);
  assert.deepEqual(names(applyFile([a], b, {})), ['a.yaml', 'b.yaml']);
  const again = { ...a, text: whole('look:\n  fade: 1\n', 'a-yaml') };
  assert.equal(applyFile([a, b], again, {})[0], again);
  const twin = { ...one('other/a.yaml', ''), text: a.text };
  assert.deepEqual(names(applyFile([a, b], twin, {})), ['other/a.yaml', 'b.yaml']);
  assert.deepEqual(names(applyFile([a, b], { ...b, text: a.text }, {})), ['b.yaml'], 'its name was the one of another file');
  assert.deepEqual(names(applyFile([{ ...a, text: '{' }], { ...b, text: '{' }, {})), ['a.yaml', 'b.yaml'], 'mistakes have no name');
  const full = Array.from({ length: LIMITS.moreFiles }, (_, i) => one(`${i}.yaml`, ''));
  assert.equal(applyFile(full, a, {}), null);
  assert.equal(applyFile(full, full[3], {}).length, full.length);
});

test('what several files say together', () => {
  const broken = { 'base.yaml': 'aureliano: 1\n' }, r = runCode([one('a.yaml', 'extends: base.yaml\n'), one('b.yaml', 'extends: base.yaml\n'), one('c.yaml', 'values:\n  m: 1\n')], {}, broken);
  assert.deepEqual([r.look, r.errors.length, r.uses, r.files.map((f) => f.defs.length)], [null, 1, ['base.yaml'], [0, 0, 1]], 'one mistake is said once');
  assert.deepEqual(compile(blank('looks/Été 2.yaml')).preset.name, 'looks-ete-2');
});
