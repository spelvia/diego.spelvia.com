import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outputName, sniff } from '../src/lib/image.js';
import { buildLUT, cleanCurves, cleanPoints, interpolator, scaleCurves } from '../src/lib/curves.js';
import { BUILT_IN, cleanLook, fromLightroom, loadPresets, mergePresets, NEUTRAL_LOOK, presetFile, readPresetFile, sameLook, scaleLook, storePresets } from '../src/lib/presets.js';
import { buildExif, describe, embedExif, parseTiff, readMetadata } from '../src/lib/metadata.js';
import { cleanEdits } from '../src/lib/library.js';
import { neutralise } from '../src/lib/white.js';
import { countPixels } from '../src/lib/histogram.js';
import { gradingValues, hueRgb } from '../src/lib/colour.js';
import { shrinkRaw } from '../src/lib/pixels.js';
import { patchLibraw } from '../build/plugins.js';

const enc = (s) => new TextEncoder().encode(s);

test('outputName keeps normal names and drops unsafe characters', () => {
  assert.equal(outputName('Bali trip 2026.12'), 'Bali trip 2026.12');
  assert.equal(outputName('旅行 写真'), '旅行 写真');
  assert.equal(outputName('photo.jpg'), 'photo');
  assert.equal(outputName('../../etc/passwd'), 'etcpasswd');
  assert.equal(outputName('a\u202Egpj.exe\u0000'), 'agpj.exe');
  assert.equal(outputName('...  '), '');
  assert.equal(outputName('x'.repeat(500)).length, 120);
});

test('sniff recognises RAW containers', () => {
  const b = (s, at = 0) => { const a = new Uint8Array(32); a.set(enc(s), at); return a; };
  for (const s of ['II*\0', 'MM\0*', 'IIRO', 'FUJIFILMCCD-RAW ', 'FOVb']) assert.equal(sniff(b(s)), 'raw', s);
  assert.equal(sniff(b('ftypcrx ', 4)), 'raw');
  assert.equal(sniff(b('ftypheic', 4)), 'heic');
});

test('curves pass through their points, stay monotone and never overshoot', () => {
  const p = [[0, 0], [0.2, 0.05], [0.25, 0.7], [0.8, 0.72], [1, 1]], f = interpolator(p);
  for (const [x, y] of p) assert.ok(Math.abs(f(x) - y) < 1e-9);
  let last = -1;
  for (let i = 0; i <= 1000; i++) { const y = f(i / 1000); assert.ok(y >= last - 1e-9 && y <= 1); last = y; }
});

test('a straight line is no curve; bad points are rejected', () => {
  assert.equal(cleanCurves({ rgb: [[0, 0], [1, 1]] }), null);
  assert.equal(cleanCurves('x'), null);
  assert.deepEqual(cleanPoints([[NaN, 1], [0.5, 9]]), [[0, 0], [1, 1]]);
  assert.deepEqual(cleanPoints([[1, 2], [0, -1]]), [[0, 0], [1, 1]]);
  const lut = buildLUT(null, 5);
  assert.deepEqual([...lut.slice(4, 8)], [0.25, 0.25, 0.25, 1]);
  assert.equal(scaleCurves({ rgb: [[0, 0.2], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] }, 0), null);
});

test('presets: amount scales, values are clamped, storage round-trips', () => {
  const noir = BUILT_IN.flatMap(([, i]) => i).find((p) => p.name === 'Noir').look;
  assert.ok(sameLook(scaleLook(noir, 0), NEUTRAL_LOOK));
  assert.ok(sameLook(scaleLook(noir, 1), noir));
  assert.equal(scaleLook(noir, 0.5).contrast, 28);
  assert.equal(scaleLook(noir, 2).saturation, -100);
  assert.equal(cleanLook({ grain: -50 }).grain, 0);
  assert.equal(cleanLook({ exposure: '<img>' }).exposure, 0);

  const mem = new Map(), storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(loadPresets(storage), []);
  assert.ok(storePresets(storage, mergePresets([{ name: 'A', look: NEUTRAL_LOOK }], [{ name: 'A', look: noir }])));
  const back = loadPresets(storage);
  assert.equal(back.length, 1);
  assert.ok(sameLook(back[0].look, noir));
  mem.set('diego.presets', '{broken');
  assert.deepEqual(loadPresets(storage), []);
});

test('a file with presets, and one from Pandora', async () => {
  const text = presetFile([{ name: 'A', look: { ...NEUTRAL_LOOK, exposure: 5 } }]), named = (t) => Object.assign(new Blob([t]), { name: 'p.json' });
  assert.equal((await readPresetFile(named(text))).presets[0].look.exposure, 5);
  const old = text.replace('"app": "diego-studio"', '"app": "pandora"');
  assert.notEqual(old, text);
  await assert.rejects(readPresetFile(named(old)), /from Pandora, which is now Diego Studio\. Change "app": "pandora" to "app": "diego-studio"/);
});

test('Lightroom settings map to ours and report what was left out', () => {
  const { look, skipped } = fromLightroom({
    Exposure2012: '+0.50', Contrast2012: '+20', PostCropVignetteAmount: '-30', ClarityX: '3', Clarity2012: '+10', Dehaze: '-5', RedHue: '+4', Whites2012: '+12', Blacks2012: '-7',
    HueAdjustmentRed: '0', ToneCurvePV2012: ['0, 26', '128, 128', '255, 255'], ConvertToGrayscale: 'True',
  });
  assert.equal(look.exposure, 25); assert.equal(look.contrast, 20); assert.equal(look.vignette, 30);
  assert.equal(look.saturation, -100); assert.equal(look.whites, 12); assert.equal(look.blacks, -7);
  assert.ok(Math.abs(look.curves.rgb[0][1] - 26 / 255) < 1e-9);
  assert.equal(look.clarity, 10); assert.equal(look.dehaze, -5);
  assert.deepEqual(skipped, ['camera calibration']);
});

// A big-endian TIFF with camera, date, maker note, serial and GPS.
function sampleExif() {
  const out = new Uint8Array(400), v = new DataView(out.buffer);
  out.set(enc('MM\0*')); v.setUint32(4, 8);
  let data = 200;
  const ifd = (at, list) => {
    v.setUint16(at, list.length);
    list.forEach(([tag, type, count, val], i) => {
      const p = at + 2 + i * 12;
      v.setUint16(p, tag); v.setUint16(p + 2, type); v.setUint32(p + 4, count);
      if (typeof val === 'number') return type === 3 ? v.setUint16(p + 8, val) : v.setUint32(p + 8, val);
      if (val.length <= 4) return out.set(val, p + 8);
      v.setUint32(p + 8, data); out.set(val, data); data += val.length + (val.length & 1);
    });
  };
  const rat = (...n) => { const b = new Uint8Array(n.length * 4), d = new DataView(b.buffer); n.forEach((x, i) => d.setUint32(i * 4, x)); return b; };
  ifd(8, [[0x010f, 2, 6, enc('Canon\0')], [0x0110, 2, 10, enc('Canon R6 \0')], [0x0112, 3, 1, 6], [0x8769, 4, 1, 70], [0x8825, 4, 1, 140]]);
  ifd(70, [[0x829a, 5, 1, rat(1, 250)], [0x8827, 3, 1, 400], [0x9003, 2, 20, enc('2026:12:25 10:00:00\0')], [0x927c, 7, 8, enc('SECRET!!')]]);
  ifd(140, [[1, 2, 2, enc('N\0')], [2, 5, 3, rat(35, 1, 30, 1, 0, 1)], [3, 2, 2, enc('E\0')], [4, 5, 3, rat(139, 1, 0, 1, 0, 1)]]);
  return out;
}
const has = (hay, s) => Buffer.from(hay).includes(s);

test('EXIF is rebuilt: orientation reset, maker note dropped, location optional', () => {
  const meta = parseTiff(sampleExif());
  assert.deepEqual(describe(meta), { camera: 'Canon R6', date: '2026-12-25 10:00', location: true });
  const all = buildExif(meta, { location: true, w: 640, h: 480 });
  assert.ok(!has(all, 'SECRET'));
  const back = parseTiff(all);
  assert.deepEqual([...back.exif.get(0x829a).data], [1, 0, 0, 0, 250, 0, 0, 0]);
  assert.deepEqual([...back.exif.get(0x8827).data], [144, 1]);
  assert.equal(back.gps.size, 4);
  assert.equal(new DataView(back.gps.get(2).data.buffer).getUint32(0, true), 35);
  const v = new DataView(all.buffer);
  const n = v.getUint16(8, true), ori = [...Array(n).keys()].map((i) => 10 + i * 12).find((p) => v.getUint16(p, true) === 0x0112);
  assert.equal(v.getUint16(ori + 8, true), 1);

  const noloc = buildExif(meta, { location: false, w: 1, h: 1 });
  assert.equal(parseTiff(noloc).gps.size, 0);
  assert.equal(noloc.length < all.length, true);
  assert.equal(describe(parseTiff(noloc)).camera, 'Canon R6');
});

test('EXIF survives JPEG, PNG and WebP containers', () => {
  const exif = buildExif(parseTiff(sampleExif()), { location: true, w: 5, h: 5 });
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
  const png = new Uint8Array([0x89, ...enc('PNG\r\n\x1a\n'), 0, 0, 0, 13, ...enc('IHDR'), ...Array(17).fill(0), 0, 0, 0, 0, ...enc('IEND'), 0, 0, 0, 0]);
  const webp = new Uint8Array([...enc('RIFF'), 22, 0, 0, 0, ...enc('WEBPVP8 '), 10, 0, 0, 0, ...Array(10).fill(0)]);
  for (const [ext, format, bytes] of [['jpg', 'jpeg', jpg], ['png', 'png', png], ['webp', 'webp', webp]]) {
    const out = embedExif(bytes, ext, exif, 5, 5);
    assert.deepEqual(describe(readMetadata(out, format)), { camera: 'Canon R6', date: '2026-12-25 10:00', location: true }, ext);
  }
});

test('damaged metadata never throws or hangs', () => {
  const good = sampleExif();
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 4000; i++) {
    const b = good.slice(0, 20 + Math.floor(rnd() * 380));
    for (let k = 0; k < 8; k++) b[Math.floor(rnd() * b.length)] = rnd() * 256;
    for (const f of ['jpeg', 'png', 'webp', 'heic', 'avif', 'raw']) {
      const m = readMetadata(b, f);
      if (m) buildExif(m, { location: true, w: 1, h: 1 });
    }
  }
});

test('the LibRaw patch refuses a loader it does not recognise', () => {
  assert.throws(() => patchLibraw('new Function("x")'), /expected exactly one/);
});

test('saved edits are checked before use', () => {
  const bad = cleanEdits({ adj: { exposure: 1e9 }, geo: { rot: 7, fh: 'yes', crop: { x: 0.5, y: 0, w: 2, h: 1 }, tilt: { v: 1e9, h: 'x' }, lens: { bend: NaN, purple: -5, extra: 1 }, fill: 'no' }, applied: { id: 3 }, outName: {} });
  assert.equal(bad.adj.exposure, 100);
  assert.deepEqual(bad.geo, { rot: 0, fh: false, fv: false, angle: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, tilt: { v: 100, h: 0 }, lens: { bend: 0, corners: 0, purple: 0, green: 0 }, fill: true });
  assert.equal(bad.applied, null); assert.equal(bad.outName, '');
  const geo = { rot: 3, fh: true, fv: false, angle: -3.5, crop: { x: 0.25, y: 0, w: 0.75, h: 0.5 } };
  // Edits from before there was tilt and lens correction.
  assert.deepEqual(cleanEdits({ geo }).geo, { ...geo, tilt: { v: 0, h: 0 }, lens: { bend: 0, corners: 0, purple: 0, green: 0 }, fill: true });
  const all = { ...geo, tilt: { v: -20, h: 5.5 }, lens: { bend: 12, corners: -3, purple: 40, green: 1 }, fill: false }; assert.deepEqual(cleanEdits({ geo: all }).geo, all);
  assert.ok(sameLook(cleanEdits(null).adj, NEUTRAL_LOOK));
});

test('RAW previews average the sensor data and keep its packing', () => {
  const px = (r, g, b) => (r | (g << 10) | (b << 20) | (3 << 30)) >>> 0;
  const data = new Uint32Array([px(0, 1023, 10), px(100, 1023, 30), px(1023, 0, 0), px(1023, 0, 0)]);
  const small = shrinkRaw({ width: 4, height: 1, data, base: 2 }, 2, 1);
  assert.deepEqual([...small.data], [px(50, 1023, 20), px(1023, 0, 0)]);
  assert.equal(small.base, 2);
});

test('white balance: the picked colour becomes grey', () => {
  assert.deepEqual(neutralise([0.5, 0.5, 0.5]), { temperature: 0, tint: 0, limited: false });
  for (const rgb of [[0.55, 0.5, 0.46], [0.45, 0.5, 0.52], [0.5, 0.46, 0.5]]) {
    const { temperature: t, tint: n, limited } = neutralise(rgb);
    const [R, G, B] = rgb.map((v) => v ** 2.2), T = t / 100, N = n / 100;
    const out = [R * (1 + 0.3 * T + 0.1 * N), G * (1 - 0.2 * N), B * (1 - 0.3 * T + 0.1 * N)].map((v) => v ** (1 / 2.2));
    assert.ok(!limited && Math.max(...out) - Math.min(...out) < 0.004, `${rgb} -> ${out}`);
  }
  assert.equal(neutralise([0.9, 0.5, 0.1]).limited, true);
  assert.equal(neutralise([1, 1, 1]), null); assert.equal(neutralise([0, 0, 0]), null);
});

test('histogram counts channels and clipped pixels', () => {
  const h = countPixels(new Uint8Array([255, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9, 255, 9, 0, 9, 255]));
  assert.equal(h.high, 0.25); assert.equal(h.low, 0.25); assert.equal(h.r[9], 2); assert.equal(h.g[0], 3);
});

test('colour mixer and grading: values, amount and Lightroom import', () => {
  assert.deepEqual([0, 60, 120, 180, 240, 300].map((h) => hueRgb(h).join('')), ['100', '110', '010', '011', '001', '101']);
  const { tint } = gradingValues({ gradeShadowsHue: 210, gradeShadowsSat: 80 });
  assert.ok(tint[2] > 0 && tint[0] < 0 && Math.abs(0.2126 * tint[0] + 0.7152 * tint[1] + 0.0722 * tint[2]) < 1e-6, 'a tint does not change brightness');
  const half = scaleLook(cleanLook({ gradeShadowsHue: 210, gradeShadowsSat: 80, satRed: 40 }), 0.5);
  assert.equal(half.gradeShadowsHue, 210); assert.equal(half.gradeShadowsSat, 40); assert.equal(half.satRed, 20);
  assert.ok(sameLook({ gradeShadowsHue: 99 }, NEUTRAL_LOOK));
  const { look, skipped } = fromLightroom({ HueAdjustmentAqua: '-20', LuminanceAdjustmentBlue: '+15', SplitToningShadowHue: '220', SplitToningShadowSaturation: '12', ColorGradeMidtoneSat: '5', ColorGradeMidtoneHue: '40', ColorGradeBlending: '50' });
  assert.deepEqual([look.hueAqua, look.lumBlue, look.gradeShadowsHue, look.gradeShadowsSat, look.gradeMidtonesHue], [-20, 15, 220, 12, 40]);
  assert.deepEqual(skipped, []);
  const grey = fromLightroom({ ConvertToGrayscale: 'True', GrayMixerRed: '-30', LuminanceAdjustmentRed: '50' }).look;
  assert.equal(grey.lumRed, -30); assert.equal(grey.saturation, -100);
});
