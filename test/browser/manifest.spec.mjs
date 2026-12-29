// A manifest saved from edits made by hand brings them all back, on the right
// photo only. Run `npm run build` first, or `npm run test:app -- manifest`.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../../src/lib/manifest.js';
import { sleep, test } from './kit.mjs';

test('manifest', async ({ app }) => {
  const { page, soon, tmp, step, shot, status, open, slide, box, read, click, drag, press, has, value, photo, noErrors } = app;
  const POINTS = Array.from({ length: 48 }, (_, i) => [(i % 8 + 0.5) / 8, (Math.floor(i / 8) + 0.5) / 6]);
  const far = (a, b) => Math.max(...a.map((p, i) => Math.max(...p.map((v, k) => Math.abs(v - b[i][k])))));
  const see = async () => { await page.click('Edit'); return read(POINTS); };
  const at = async (x, y) => { const b = await box(); return [b.x + b.width * x, b.y + b.height * y]; };
  const saved = async (name) => { await page.click('Export'); await page.click('Save manifest'); await soon(() => readFileSync(join(tmp, name))); return readFileSync(join(tmp, name), 'utf8'); };
  const pick = (...paths) => page.files('input[accept*=".dng"]', paths);
  const error = async (message) => { await soon(async () => { assert.ok(await has('footer .err')); assert.match(await status(), message); }); await page.click('Dismiss'); };
  let text, want, made;

  await step('everything done by hand goes in', async () => {
    await open(photo);
    await page.click('Heal'); await click(...await at(0.3, 0.3)); await page.settle(); await press('Escape');
    await page.click('Masks'); await page.click('Brush', '.panel'); await page.settle();
    await drag(...await at(0.6, 0.3), ...await at(0.8, 0.6)); await page.settle(); await slide('mask-exposure', 60);
    await page.click('Edit'); await slide('exposure', 15); await slide('contrast', 20);
    await page.click('Crop'); await page.click('Rotate right'); await slide('angle', 4); await page.click('Edit');
    want = await see(); await shot('manifest-before');
    text = await saved('my-photo-pandora.yaml'); made = join(tmp, 'my-photo-pandora.yaml');
    assert.match(await status(), /^Saved my-photo-pandora\.yaml\.$/); await shot('manifest');
    for (const part of [/^kind: Edit$/m, /^ {2}heal:$/m, /turn: 90/, /straighten: 4\b/, /exposure: 15/, /contrast: 20/, /brush:/, /exposure: 60/, /width: 1200/]) assert.match(text, part);
    assert.ok(text.includes(await sha256(readFileSync(photo)))); assert.ok(!text.includes('Testcam'), 'no camera');
  });

  await step('opened again, all of it is back, as one step to undo', async () => {
    await page.click('Edit'); await page.click('Reset all'); await soon(async () => assert.equal(await value('exposure'), 0)); assert.ok(far(await see(), want) > 20);
    await pick(made); await soon(async () => assert.match(await status(), /is on the photo now/));
    assert.deepEqual([await value('exposure'), await value('contrast')], [15, 20]);
    assert.ok(far(await see(), want) <= 3, `off by ${far(await see(), want)}`);
    assert.equal(await saved('my-photo-pandora.yaml'), text, 'saved again it is the same file');
    await page.click('Edit'); await page.click('Undo'); assert.equal(await value('exposure'), 0); await page.click('Redo'); assert.equal(await value('exposure'), 15);
  });

  await step('it finds its photo in the library, and refuses another', async () => {
    const other = join(tmp, 'other.jpg'); writeFileSync(other, Buffer.concat([readFileSync(photo), Buffer.from('x')]));
    await open(other); assert.equal(await value('exposure'), 0);
    await pick(made); await page.wait("document.querySelector('footer .mono').textContent.trim().startsWith('my-photo.')", 'its own photo'); await soon(async () => assert.match(await status(), /is on the photo now/));
    const wrong = join(tmp, 'wrong.yaml'), write = (t) => writeFileSync(wrong, t);
    write(text.replace('file: "my photo.jpg"', 'file: "gone.jpg"').replace(await sha256(readFileSync(photo)), 'a'.repeat(64))); await pick(wrong); await error(/This manifest is for gone\.jpg\. Open that photo first/);
    write(text.replace(await sha256(readFileSync(photo)), 'a'.repeat(64))); await pick(wrong); await error(/another version of my photo\.jpg/);
    write(text.replace('contrast: 20', 'contrast: loud')); await pick(wrong); await error(/^wrong\.yaml, line \d+: /);
    write(`${text}  command: rm\n`); await pick(wrong); await error(/no "command"/);
    assert.equal(await value('contrast'), 20, 'the photo keeps its edits');
  });

  await step('a photo and its manifest can come together', async () => {
    const twin = join(tmp, 'twin.jpg'); writeFileSync(twin, Buffer.concat([readFileSync(photo), Buffer.from('twin')]));
    const both = join(tmp, 'both.yaml'); writeFileSync(both, text.replace('file: "my photo.jpg"', 'file: "twin.jpg"').replace(await sha256(readFileSync(photo)), await sha256(readFileSync(twin))));
    await pick(twin, both); await soon(async () => assert.match(await status(), /both\.yaml is on the photo now/));
    assert.match(await page.eval("document.querySelector('footer .mono').textContent"), /^\s*twin\.jpe?g/); assert.equal(await value('exposure'), 15); assert.ok(far(await see(), want) <= 3);
  });
  await sleep(100); noErrors();
});
