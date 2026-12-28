// Opens test/browser/grain.html and checks that grain survives export.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { test } from '@playwright/test';
import { driver } from './kit.mjs';

test('grain', async ({ page: pw }) => {
  const server = await createServer({ server: { port: 8823, strictPort: true }, logLevel: 'error' });
  await server.listen();
  try {
    const page = await driver(pw);
    await page.goto('http://localhost:8823/test/browser/grain.html');
    await page.wait("!document.getElementById('result').textContent.startsWith('running')", 'grain results', 180_000);
    const text = await page.eval("document.getElementById('result').textContent");
    assert.ok(text.startsWith('RESULT '), text);

    const { renderer, precision, results } = JSON.parse(text.slice(7));
    console.log(`renderer: ${renderer}\nfragment int precision (min/max/bits): ${JSON.stringify(precision)}`);
    console.table(results);
    for (const f of ['jpeg', 'png']) {
      const base = results.find((x) => x.format === f && x.grain === 0), some = results.filter((x) => x.format === f && x.grain > 0);
      assert.ok(base && some.length, f);
      // Grain must add clearly measurable noise in the file, also at phone width.
      for (const x of some) assert.ok(x.full >= base.full + 1 && x.phone1170 >= base.phone1170 + 1, `${f} grain ${x.grain}: no grain in the exported file`);
    }
  } finally { await server.close(); }
});
