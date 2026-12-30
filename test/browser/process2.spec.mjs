// Process 2 in the browser next to the pictures that the command draws, see process2/cases.mjs.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { test } from '@playwright/test';
import { file } from '../aureliano.js';
import { driver } from './kit.mjs';
import { apply } from '../../src/engine/index.js';
import { runCode, toMask } from '../../src/lib/code.js';
import { scaleOf, toGeo } from '../../src/lib/geometry.js';
import { CASES, FILES, PHOTOS, TOGETHER, text } from './process2/cases.mjs';

test('process 2', async ({ page: pw }) => {
  const server = await createServer({ server: { port: 8825, strictPort: true }, logLevel: 'error' });
  await server.listen();
  try {
    const page = await driver(pw);
    await page.goto('http://localhost:8825/test/browser/process2.html');
    await page.wait("document.getElementById('result').textContent === 'ready'", 'the page');
    const seen = [];
    for (const [photo, ...files] of CASES) {
      const size = photo === 'phone' ? { width: 160, height: 240 } : { width: 240, height: 160 }, name = [photo, ...files].join('-');
      const { look, masks, errors } = runCode(files.map((f) => ({ file: `${f}.yaml`, text: text(f) })), size, {});
      assert.deepEqual(errors, []);
      const space = photo === 'phone' ? 'p3' : 'srgb', all = JSON.stringify({ ...look, masks });
      const r = await page.eval(`compare('process2/${photo}.png', 'process2/${name}.png', '${space}', ${all})`);
      seen.push({ name, ...r });
    }
    for (const [photo, ...files] of FILES) {
      const size = photo === 'phone' ? { width: 160, height: 240 } : { width: 240, height: 160 }, name = [photo, ...files].join('-');
      const r = apply(files.map((f) => ({ file: `${f}.yaml`, text: text(f), values: {} })), { photo: size }), { geometry, ...look } = r.look;
      assert.deepEqual(r.errors, []);
      const geo = toGeo(geometry), edits = JSON.stringify({ adj: look, geo, masks: r.masks.map((m) => toMask(m, 'a.yaml', size)), spots: [] });
      seen.push({ name, error: 0, ...await page.eval(`compareFile('process2/${photo}.png', 'process2/${name}.png', '${photo === 'phone' ? 'p3' : 'srgb'}', ${edits}, ${scaleOf(geo, geometry.longSide, size.width, size.height)})`) });
    }
    console.table(seen);
    // Levels of 255: only rounding may differ.
    for (const r of seen) assert.ok(r.error === 0 && r.mean < 0.2 && r.p99 <= 1 && r.most <= 3, `${r.name}: ${JSON.stringify(r)}`);
    // Kelvin, film looks, masks and blends in one pipeline. The two read RAW with different programs.
    const pipes = [];
    for (const [name, make] of Object.entries(PHOTOS)) {
      const data = Buffer.from(make()).toString('base64'), r = await page.eval(`comparePipe('${name}', '${data}', 'together.yaml', ${JSON.stringify(TOGETHER)})`);
      for (const [output, o] of Object.entries(r)) pipes.push({ name: `${name}, ${output}`, ...o });
    }
    console.table(pipes);
    assert.equal(pipes.length, 4);
    for (const r of pipes) assert.ok(r.mean < 0.3 && r.p99 <= 1 && r.most <= 3, `${r.name}: ${JSON.stringify(r)}`);
    // A picture that two blends share, and one that is as a whole on the way: never overwritten too early.
    const whole = (kind, name, spec) => file(spec, name, kind), shelf = { 'up.yaml': whole('Preset', 'up', 'process: 2\nlook:\n  exposure: 20\n  grain: 20\n'), 'down.yaml': whole('Preset', 'down', 'process: 2\nlook:\n  exposure: -20\n'),
      'clear.yaml': whole('Preset', 'clear', 'process: 2\nlook:\n  clarity: 30\n'), 'sky.yaml': whole('Mask', 'sky', 'process: 2\nlinear: { from: [50%, 0%], to: [50%, 100%] }\nlook: {}\n'),
      'share.yaml': whole('Pipeline', 'share', 'jobs:\n  a: { use: [up.yaml] }\n  b: { from: a, use: [down.yaml] }\n  x: { from: a, blend: { with: b, amount: 40, mask: sky.yaml } }\n  y: { from: b, blend: { with: a, amount: 70 } }\n  c: { from: a, use: [clear.yaml] }\n  z: { from: c, blend: { with: x, amount: 50 } }\n  end: { from: z, blend: { with: y, amount: 50 } }\noutputs:\n  x: { from: x }\n  y: { from: y }\n  z: { from: z }\n  c: { from: c }\n  end: { from: end }\n') };
    assert.deepEqual(await page.eval(`compareAlone('share.yaml', ${JSON.stringify(shelf)})`), { x: true, y: true, z: true, c: true, end: true });
    // Never drawn from the light of older edits: that would be another picture.
    await assert.rejects(page.eval(`comparePipe('raw.dng', '${Buffer.from(PHOTOS['raw.dng']()).toString('base64')}', 'together.yaml', ${JSON.stringify(TOGETHER)}, 1)`), /old processing/);
  } finally { await server.close(); }
});
