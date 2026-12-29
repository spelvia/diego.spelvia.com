// RAW as each process gets it: a DNG made in code, whose light is known. The numbers
// here are what Pandorabox has to find too.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { test } from '@playwright/test';
import { driver } from './kit.mjs';
import { makeDng } from '../fixtures.mjs';
import { lightOf, startOf } from '../../src/raw/light.js';

const LIGHTS = [0.02, 0.05, 0.125, 0.25, 0.5, 0.75]; // greys, 40 pixels wide each
const encode = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), decode = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** How process 2 shows a grey with this much light, in levels of 255. The whole of it. */
function shown(light, base, stops) {
  const white = base * 2 ** Math.max(stops, 0), room = (white - 0.18) / 0.82;
  let v = light * base * 2 ** stops;
  if (v > 0.18) { const t = Math.min(1, (v - 0.18) / (white - 0.18)); v = 0.18 + 0.82 * room * t / (1 + (room - 1) * t); }
  const g = encode(Math.min(1, v)) ** 1.33;
  return 255 * encode(decode(g + 0.7 * g * (1 - g)));
}

test('RAW light', async ({ page: pw }) => {
  const server = await createServer({ server: { port: 8826, strictPort: true }, logLevel: 'error' });
  await server.listen();
  try {
    const page = await driver(pw), dng = Buffer.from(makeDng(240, 80, (x) => Array(3).fill(LIGHTS[Math.min(5, Math.floor(x / 40))]))).toString('base64');
    await page.goto('http://localhost:8826/test/browser/process2.html');
    await page.wait("document.getElementById('result').textContent === 'ready'", 'the page');
    /** Opens it, and gives what is kept and what is drawn in the middle of each grey. */
    const open = (process, deep, { maxTexture = 4096, exposure = 0 } = {}) => page.eval(`(async () => {
      const { loadImage } = await import('/src/lib/image.js'), { createRenderer } = await import('/src/lib/renderer.js');
      const file = new File([Uint8Array.from(atob('${dng}'), (c) => c.charCodeAt(0))], 'greys.dng');
      const { bitmap: b } = await loadImage(file, ${maxTexture}, { process: ${process}, deep: ${deep} }), { width: w, height: h } = b;
      const at = [0, 1, 2, 3, 4, 5].map((i) => Math.floor(h / 2) * w + Math.floor((i + 0.5) * w / 6));
      const kept = at.map((p) => (b.deep ? [0, 1, 2].map((k) => b.deep[p * 3 + k]) : [0, 10, 20].map((s) => (b.data[p] >>> s) & 1023)));
      const r = createRenderer(document.createElement('canvas'), { preserve: true }), px = new Uint8Array(w * h * 4);
      r.upload(b, w / h, ${process});
      r.draw(w, h, { origin: [0, 0], ax: [1, 0], ay: [0, 1], w: [1, 0, 0], bend: 0, side: [1, 1], edges: false }, { process: ${process}, exposure: ${exposure} }, { colours: 'srgb' });
      r.gl.readPixels(0, 0, w, h, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px); r.destroy();
      return { w, base: b.base, space: b.space, kept, drawn: at.map((p) => [...px.subarray(p * 4, p * 4 + 3)]) };
    })()`);
    const all = (got, want, by, what) => got.forEach((c, i) => c.forEach((v) => assert.ok(Math.abs(v - want[i]) <= by(want[i]), `${what}, grey ${LIGHTS[i]}: ${c}, not ${want[i]}`)));

    for (const deep of [false, true]) {
      const most = deep ? 65535 : 1023, two = await open(2, deep);
      assert.equal(two.space, 'wide');
      all(two.kept.map((c) => c.map((v) => lightOf(v / most))), LIGHTS, (v) => v * (deep ? 0.004 : 0.02), 'light');
      assert.ok(Math.abs(two.base - startOf(0.75)) < 0.01, `starts at ${two.base}`);
      all(two.drawn, LIGHTS.map((v) => shown(v, two.base, 0)), () => 1.5, 'as it starts');
      // Exposure is light: 50 is one stop, twice as much.
      for (const stops of [1, -1]) all((await open(2, deep, { exposure: stops * 50 })).drawn, LIGHTS.map((v) => shown(v, two.base, stops)), () => 1.5, `${stops} stop`);
    }
    // Made smaller, it is still the same light.
    const small = await open(2, false, { maxTexture: 120 }); assert.equal(small.w, 120);
    all(small.kept.map((c) => c.map((v) => lightOf(v / 1023))), LIGHTS, (v) => v * 0.02, 'smaller');

    // Process 1 never changes: these are its numbers from before there was a process 2.
    const one = await open(1, false);
    assert.equal(one.space, 'srgb'); assert.equal(one.base.toFixed(6), '1.158031');
    assert.deepEqual(one.kept.map((c) => c[0]), [342, 477, 620, 740, 873, 958]);
    all(one.drawn, [44, 81, 130, 176, 227, 255], () => 1, 'process 1');
    assert.deepEqual((await open(1, true)).kept.map((c) => c[0]), [21909, 30527, 39699, 47378, 55923, 61403]);
  } finally { await server.close(); }
});
