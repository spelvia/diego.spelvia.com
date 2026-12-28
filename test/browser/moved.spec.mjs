// The note about the new address: only at the old one, where the photos are.
import assert from 'node:assert/strict';
import { sleep, test } from './kit.mjs';

// The offline worker would load its files from the real site, past the route below.
test.use({ serviceWorkers: 'block' });

test('the old address says where Pandora is now', async ({ app: { page, URL_, has, shot }, page: pw }) => {
  assert.equal(await has('.moved'), false, 'not at any other address');
  await pw.route('https://pandora.frandika.com/**', async (route) => {
    const { pathname } = new URL(route.request().url()), r = await fetch(new URL(pathname, URL_));
    await route.fulfill({ status: r.status, headers: Object.fromEntries([...r.headers].filter(([k]) => !/^content-(encoding|length)$/.test(k))), body: Buffer.from(await r.arrayBuffer()) });
  });
  for (const [width, height] of [[1280, 800], [375, 667]]) {
    await pw.setViewportSize({ width, height });
    await pw.goto('https://pandora.frandika.com/');
    await pw.locator('.moved').waitFor({ timeout: 20_000 });
    assert.match(await pw.locator('.moved').innerText(), /has moved to pandora\.spelvia\.com\..*export what you need/s);
    assert.equal(await pw.locator('.moved a').getAttribute('href'), 'https://pandora.spelvia.com/');
    assert.ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), 'fits the width');
    await shot(`moved-${width}`);
    await sleep(1500); // time for an offline worker, if there were one
    assert.deepEqual(pw.context().serviceWorkers().map((w) => w.url()).filter((u) => u.includes('frandika')), []);
    await pw.locator('.moved button').click();
    assert.equal(await has('.moved'), false);
  }
});
