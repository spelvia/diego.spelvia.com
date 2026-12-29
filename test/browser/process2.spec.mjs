// Process 2 in the browser next to the pictures that the command draws, see process2/cases.mjs.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { test } from '@playwright/test';
import { driver } from './kit.mjs';
import { runCode } from '../../src/lib/code.js';
import { CASES, text } from './process2/cases.mjs';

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
    console.table(seen);
    // Levels of 255: only rounding may differ.
    for (const r of seen) assert.ok(r.error === 0 && r.mean < 0.2 && r.p99 <= 1 && r.most <= 3, `${r.name}: ${JSON.stringify(r)}`);
  } finally { await server.close(); }
});
