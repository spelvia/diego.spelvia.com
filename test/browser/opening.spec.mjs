// Pipelines opened from files: alone, with the files they use, from a manifest and from a
// photo that holds one. What was there stays. See kit.mjs.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { embedManifest } from '../../src/lib/embed.js';
import { sha256 } from '../../src/lib/manifest.js';
import { file as whole } from '../aureliano.js';
import { sleep, test } from './kit.mjs';

const film = whole('process: 2\nvalues:\n  strength:\n    default: 10\n    label: Strength\nlook:\n  contrast: = values.strength\n', 'film');
const PIPE = whole('jobs:\n  base: # the start\n    use: [looks/film.yaml]\n  grey:\n    from: base\n    use: [mono.yaml]\noutputs:\n  web: { from: grey, longSide: 300 }\n', 'evening', 'Pipeline');
const mono = whole('process: 2\nlook:\n  saturation: -100\n', 'mono');

test('a pipeline from a file', async ({ app }) => {
  const { page, soon, step, shot, status, open, photo, tmp, has, noErrors } = app;
  const put = (name, text) => { const p = join(tmp, name); writeFileSync(p, text); return p; };
  const evening = put('evening.yaml', PIPE), films = [put('film.yaml', film), put('mono.yaml', mono)];
  const pick = (...paths) => page.files('input[accept*=".dng"]', paths);
  const says = (what) => soon(async () => assert.match(await status(), what));
  const stored = () => page.eval("JSON.parse(localStorage.getItem('pandora.files') ?? '{}')");
  const ready = (n) => page.wait(`document.querySelectorAll('.board .card canvas').length === ${n}`, `${n} pictures`);
  const text = () => page.eval("document.querySelector('.editor textarea').value");
  const front = () => page.eval("document.querySelector('.tab.on .open').title");
  const lacks = () => page.eval("[...document.querySelectorAll('.needs code')].map((e) => e.textContent)");

  await step('without a photo it waits, and says what it needs', async () => {
    await pick(evening);
    await says(/^Added evening\.yaml to your files\. It needs 2 files you do not have here: looks\/film\.yaml, mono\.yaml\. Open a photo to see it\. Any photo will do\.$/);
    await open(photo);
    await soon(async () => assert.deepEqual(await lacks(), ['looks/film.yaml', 'mono.yaml']));
    assert.equal(await front(), 'evening.yaml'); await shot('pipeline-needs');
  });

  await step('the files it lacks come from their button, or by name', async () => {
    await page.files('.needs input', [put('unknown.yaml', mono)]); await soon(async () => assert.match(await status(), /None of these has the name/)); await page.click('Dismiss');
    await page.files('.needs input', [films[1]]); await soon(async () => assert.deepEqual(await lacks(), ['looks/film.yaml']));
    await pick(films[0]); await ready(3); // dropped on the page is the same
    assert.equal(await has('.needs'), false); assert.equal(await text(), PIPE);
    const f = await stored(); assert.deepEqual(Object.keys(f).sort(), ['evening.yaml', 'looks/film.yaml', 'mono.yaml']); assert.equal(f['evening.yaml'], PIPE); assert.equal(f['looks/film.yaml'], film);
  });

  await step('downloaded, it is the same file', async () => {
    rmSync(evening); await page.click('Download');
    await soon(() => assert.ok(existsSync(evening))); assert.equal(readFileSync(evening, 'utf8'), PIPE);
  });

  await step('opened again, unsaved changes stay', async () => {
    await pick(evening); await says(/^evening\.yaml is already in your files\.$/);
    await page.eval("document.querySelector('[data-box=\"job-base\"]').click()"); await page.settle(); await app.slide('value-strength', 60);
    await soon(async () => assert.match(await text(), /strength: 60/)); const changed = await text();
    await pick(evening); await says(/^Added evening-2\.yaml to your files\.$/); assert.equal(await text(), PIPE); await ready(3);
    await page.eval("document.querySelector('[data-path=\"evening.yaml\"]').click()"); await soon(async () => assert.equal(await text(), changed));
  });

  await step('with another film than yours, it gets a folder', async () => {
    await pick(evening, put('film.yaml', film.replace('10', '50')), films[1]); await says(/^Added evening\/evening\.yaml and 2 more to your files\.$/); await ready(3);
    const f = await stored(); assert.equal(f['looks/film.yaml'], film); assert.match(f['evening/looks/film.yaml'], /default: 50/);
  });

  await step('a broken one opens as text, one that is too large does not', async () => {
    await pick(put('broken.yaml', PIPE.replace('from: base', 'from: bsae').replace('looks/film.yaml', 'mono.yaml'))); await says(/broken\.yaml/);
    await soon(async () => assert.match(await page.eval("document.getElementById('code-problems').textContent"), /no job "bsae"/));
    await pick(put('huge.yaml', `${PIPE}${'# x\n'.repeat(20_000)}`)); await says(/huge\.yaml is too large/); await page.click('Dismiss');
    assert.ok(!Object.keys(await stored()).includes('huge.yaml'));
  });
  await sleep(100); noErrors();
});

test('a pipeline from a manifest, and from a photo that holds one', async ({ app }) => {
  const { page, soon, step, shot, status, open, slide, value, photo, tmp, noErrors } = app;
  const pick = (...paths) => page.files('input[accept*=".dng"]', paths), says = (what) => soon(async () => assert.match(await status(), what));
  const ready = (n) => page.wait(`document.querySelectorAll('.board .card canvas').length === ${n}`, `${n} pictures`);
  const front = () => page.eval("document.querySelector('.tab.on .open').title"), name = () => page.eval("document.querySelector('footer .mono').textContent.trim()");
  const sum = await sha256(readFileSync(photo));
  const text = readFileSync(new URL('../fixtures/jobs.yaml', import.meta.url), 'utf8').replace(/a364de0b\w+/, sum).replace('"photo.jpg"', '"my photo.jpg"').replace('width: 160', 'width: 1200').replace('height: 240', 'height: 800');
  const plan = join(tmp, 'plan.yaml'), done = join(tmp, 'done.png');
  writeFileSync(plan, text);
  const png = await page.eval("(() => { const c = document.createElement('canvas'); c.width = 90; c.height = 60; c.getContext('2d').fillRect(0, 0, 90, 60); return c.toDataURL('image/png').split(',')[1]; })()");
  writeFileSync(done, embedManifest(new Uint8Array(Buffer.from(png, 'base64')), 'png', text, 90, 60));

  await step('it needs its own photo, and says which', async () => {
    await pick(plan); await says(/This manifest is for my photo\.jpg\. Open that photo first/); await page.click('Dismiss');
  });

  await step('from the finished photo to the original, with the pipeline', async () => {
    await open(photo); await slide('exposure', 25); await open(done); await says(/holds a manifest/);
    await page.click('Export'); await page.click('Use the manifest in this photo');
    await says(/^my photo\.jpg is open, with the pipeline stored in done\.png\. Added two-versions-phone\/two-versions-phone\.yaml and 6 more to your files\.$/);
    assert.match(await name(), /^my-photo|^my photo/); assert.equal(await front(), 'two-versions-phone/two-versions-phone.yaml'); await ready(5); await shot('pipeline-from-photo');
    assert.equal(await page.eval("document.querySelector('.pipe .stale')"), null);
  });

  await step('opened again it is the same one, and the sliders of the photo stay', async () => {
    await pick(plan); await says(/two-versions-phone\/two-versions-phone\.yaml is already in your files\.$/);
    await page.click('Manual'); assert.equal(await value('exposure'), 25);
  });

  await step('what a pipeline cannot hold is refused', async () => {
    writeFileSync(plan, text.replace('  jobs:', '  heal:\n    - at: [10%, 10%]\n      size: 1%\n      from: [20%, 10%]\n  jobs:')); await pick(plan);
    await says(/plan\.yaml has healed spots/); await page.click('Dismiss');
  });
  await sleep(100); noErrors();
});

test('opening on a phone', async ({ app }) => {
  const { page, soon, shot, status, open, photo, tmp, noErrors } = app;
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  const p = join(tmp, 'evening.yaml'); writeFileSync(p, PIPE);
  await open(photo); await page.files('input[accept*=".dng"]', [p]);
  await soon(async () => assert.match(await status(), /It needs 2 files/));
  await page.wait("document.querySelectorAll('.needs button').length === 2", 'what it needs'); await page.settle(); await shot('pipeline-needs-phone');
  const wide = await page.eval("[...document.querySelectorAll('.needs button')].map((b) => { const r = b.getBoundingClientRect(); return [r.height >= 44, r.right <= innerWidth]; }).flat()");
  assert.ok(wide.every(Boolean), 'large enough to tap, and on the screen');
  noErrors();
});
