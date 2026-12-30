// Takes the pictures of the docs from the real app. Build the app first.
//   npm run build && PHOTOS="photo.arw more.arw" npx playwright test -c docs/scripts
// The first photo is the one being edited. The ones in the docs are CC0 samples
// from raw.pixls.us.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sleep, test } from '../../test/browser/kit.mjs';

const photos = (process.env.PHOTOS ?? '').split(' ').filter(Boolean).map((p) => resolve(p)), out = new URL('../static/img/', import.meta.url).pathname;
if (!photos.length) throw new Error('Give at least one photo.');

// The mask of the recipes.
const MASK = /```yaml\n(apiVersion: aureliano\/v1\nkind: Mask[\s\S]*?)```/.exec(readFileSync(new URL('../content/ide/recipes.mdx', import.meta.url), 'utf8'))[1];

/** What both tests need. */
function camera({ page }) {
  const size = async (width, height, mobile = false) => { await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile }); await sleep(500); };
  const shot = async (name) => {
    await page.wait("!document.querySelector('.arriving')", 'the photo'); await page.settle(); await sleep(400);
    const { data } = await page.send('Page.captureScreenshot', { format: 'webp', quality: 80 });
    writeFileSync(`${out}${name}.webp`, Buffer.from(data, 'base64'));
    console.log(name);
  };
  return { size, shot };
}

test('the picture of a pipeline', async ({ app }) => {
  const { page, seed } = app, { size, shot } = camera(app);
  await size(1280, 819);
  await page.files('input[accept*=".dng"]', [new URL('../static/play/hills.webp', import.meta.url).pathname]);
  await page.wait("document.querySelector('.frame canvas') && !document.querySelector('nav button').disabled", 'the photo', 90_000);
  await seed(Object.fromEntries(['base/film.yaml', 'masks/darken-sky.yaml', 'clean-raw.yaml', 'night-street.yaml', 'square.yaml', 'two-tone.yaml', 'two-versions.yaml'].map((p) => [p, readFileSync(new URL(`../../node_modules/aureliano/examples/${p}`, import.meta.url), 'utf8')])));
  await page.click('IDE'); await page.settle(); await page.eval(`document.querySelector('[data-path="two-versions.yaml"]').click()`);
  await page.wait(`!!document.querySelector('[data-box="job-two-tone"]')`, 'the boxes'); await page.eval(`document.querySelector('[data-box="job-two-tone"]').click()`);
  await sleep(2500); await page.eval('document.activeElement?.blur()'); await shot('pipeline');
});

test('pictures of the docs', async ({ app }) => {
  const { page, slide, seed, has } = app, { size, shot } = camera(app);
  const quiet = () => page.eval("[...document.querySelectorAll('footer button')].find((b) => b.textContent === 'Dismiss')?.click(); document.activeElement?.blur()");
  const go = async (p) => { await page.eval(`document.querySelector('[data-path="${p}"]').click()`); await page.settle(); };
  await size(1280, 800);
  await page.files('input[accept*=".dng"]', photos);
  await page.wait("document.querySelector('.frame canvas') && !document.querySelector('nav button').disabled", 'the photos', 90_000);
  await page.wait(`${photos.length} < 2 || /Added/.test(document.querySelector('[role=status]').textContent)`, 'all of them', 90_000);
  await page.click('Presets'); await sleep(1500); await shot('presets');
  await page.click('Edit'); for (const [k, v] of [['shadows', 35], ['contrast', 12], ['temperature', 8], ['vibrance', 25]]) await slide(k, v);
  await shot('edit');
  await page.click('Masks'); await page.click('Add linear mask'); await sleep(300); await slide('mask-exposure', -30); await page.click('Show area'); await shot('masks');
  await page.click('Delete'); await page.click('Crop'); await page.click('4:5'); await shot('crop'); await page.click('Cancel');
  await page.click('Export'); await shot('export');
  await page.click('IDE'); await page.settle(); await page.click('Add starter files'); await page.settle(); await go('looks/everyday.yaml'); await go('main.yaml'); await page.click('Apply to this photo'); await page.settle(); await slide('value-contrast', 20); await slide('value-grain', 15); await go('looks/everyday.yaml'); await page.click('Settings'); await quiet(); await shot('ide');
  await seed({ 'masks/soft-sky.yaml': MASK }); await go('masks/soft-sky.yaml'); await page.click('Apply to this photo'); await page.click('Problems'); await quiet(); await shot('ide-mask');
  await page.click('Go to a file or command'); await page.settle(); await page.send('Input.insertText', { text: 'e' }); await shot('palette');
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await page.settle();
  if (photos.length > 1) {
    await page.eval("document.activeElement?.blur(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }))"); await page.settle();
    assert.ok(await has('.gallery'));
    await page.eval("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true }))"); await sleep(800); await shot('library');
    await page.eval("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }))");
  }
  await size(390, 844, true); await page.eval("document.getElementById('tab-edit').click()"); await page.wait("!document.querySelector('[role=status]').textContent.trim()", 'the last message to go'); await shot('phone');
});
