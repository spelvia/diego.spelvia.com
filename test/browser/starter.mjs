// The first files of IDE mode, names that clash, and people who used the examples
// the app once had. See kit.mjs.
import assert from 'node:assert/strict';
import { sleep } from './harness.mjs';
import { file as whole } from '../pandora.js';
import { SOME_FILES, run } from './kit.mjs';

await run(async ({ page, soon, reopen, step, shot, status, open, seed, has, value, slide, mean, photo, noErrors }) => {
  const text = () => page.eval("document.querySelector('.editor textarea').value");
  const type = async (t) => { await page.eval("(() => { const f = document.querySelector('.editor textarea'); f.focus(); f.select(); })()"); await page.send('Input.insertText', { text: t }); await page.settle(); };
  const go = async (p) => { await page.eval(`document.querySelector('[data-path=${JSON.stringify(p)}]').click()`); await page.settle(); };
  const problems = () => page.eval("document.getElementById('code-problems').textContent.trim()");
  const listed = () => page.eval("[...document.querySelectorAll('.side [data-path]')].map((e) => e.dataset.path)");
  const front = () => page.eval("document.querySelector('.tab.on .open').title");
  const stored = () => page.eval("JSON.parse(localStorage.getItem('pandora.files') ?? '{}')");
  const saveAs = async (name) => { await page.click('Save as'); await page.settle(); await page.eval(`(() => { const i = document.getElementById('code-name'); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await page.click('Save file'); await page.settle(); };
  const near = (a, b, by = 1) => a.every((v, i) => Math.abs(v - b[i]) <= by);
  const ide = () => page.wait("document.querySelector('.editor textarea')", 'IDE mode');

  await open(photo);
  const plain = await mean();
  await step('no files yet: nothing is there unasked, and starter files are one click', async () => {
    await page.click('IDE'); await page.settle();
    assert.deepEqual(await listed(), ['photo.yaml']);
    assert.ok(!/Examples/.test(await page.eval("document.querySelector('.side').textContent")));
    await shot('starter-none');
    await page.click('Add starter files'); await page.settle();
    assert.deepEqual(await listed(), ['photo.yaml', 'looks/everyday.yaml', 'values/defaults.yaml', 'main.yaml']);
    assert.equal(await front(), 'main.yaml');
    assert.match(await status(), /Added 3 files/);
    for (const p of ['values/defaults.yaml', 'looks/everyday.yaml', 'main.yaml']) { await go(p); assert.match(await problems(), /No problems/); }
    assert.ok(!await has('.under'), 'the photo has none of it yet');
  });

  await step('applied, the photo stays the same until a slider moves', async () => {
    await page.click('Apply to this photo'); await page.settle();
    assert.ok(near(await mean(), plain));
    await shot('starter-applied');
    await slide('value-exposure', 40);
    await soon(async () => assert.ok((await mean())[0] > plain[0] + 10));
    await page.click('Manual'); assert.equal(await value('exposure'), 40); await page.click('IDE'); await page.settle();
    await page.click('Undo'); await soon(async () => assert.ok(near(await mean(), plain)));
  });

  await step('a second set does not overwrite the first', async () => {
    await go('values/defaults.yaml'); const first = await text(); await type(whole('values:\n  mine: 1\n', 'mine')); await page.click('Save'); await page.settle();
    await page.eval("[...document.querySelectorAll('.menus .top')].find((b) => b.textContent === 'File').click()"); await page.settle();
    await page.eval("[...document.querySelectorAll('.menus [role=menu] button')].find((b) => b.textContent.includes('Add starter files')).click()"); await page.settle();
    assert.equal(await front(), 'starter/main.yaml'); assert.match(await problems(), /No problems/);
    assert.match((await stored())['values/defaults.yaml'], /mine: 1/);
    assert.equal(Object.keys(await stored()).length, 6);
    await seed({ 'values/defaults.yaml': first });
  });

  await step('one name twice: replaced with a word about it; typed by hand it says what to do; Save as avoids it', async () => {
    await seed({ 'values/base.yaml': whole('values:\n  grain: 10\n', 'base'), 'looks/base.yaml': whole('extends: ../values/base.yaml\nlook:\n  grain: = values.grain\n', 'base') });
    await go('looks/base.yaml'); assert.match(await problems(), /No problems/, 'it may have the name of what it extends');
    await go('values/base.yaml'); await page.click('Apply to this photo'); await page.settle();
    await go('looks/base.yaml'); await page.click('Apply to this photo'); await page.settle();
    assert.match(await status(), /in place of values\/base\.yaml, which has the same name, "base"/);
    assert.match(await problems(), /No problems/);
    await go('main.yaml'); const main = await text();
    await type(main.replace('name: main', 'name: base'));
    assert.match(await problems(), /"base" is also the name of main\.yaml.*such as looks-base, or take one/);
    await shot('starter-name');
    await type(main); assert.match(await problems(), /No problems/);
    // The copy would get the name of a file that is on this photo already.
    await go('looks/base.yaml'); await type(whole('look:\n  fade: 1\n', 'x-base')); await go('main.yaml'); await saveAs('x-base');
    assert.match(await text(), /name: x-base-2\n/); assert.match(await problems(), /No problems/);
  });

  await step('people who used the examples: each one in use becomes a file, once', async () => {
    // As the version before left it: a photo and a file built on examples, and no mark yet.
    while (await page.eval("[...document.querySelectorAll('.tab .open')].filter((b) => /on this photo/.test(b.title)).length") > 1) { await page.eval("[...document.querySelectorAll('.tab .open')].findLast((b) => /on this photo/.test(b.title)).click()"); await page.settle(); await page.click('Take off'); await page.settle(); }
    await seed({ 'base/film.yaml': SOME_FILES['base/film.yaml'], 'two-tone.yaml': SOME_FILES['two-tone.yaml'] });
    await page.eval("document.querySelector('.tab .open').click()"); await page.settle();
    await type(whole('extends: base/film.yaml\nlook:\n  brightness: 30\n', 'on-the-photo')); assert.match(await problems(), /No problems/);
    const look = await mean(); await sleep(700);
    const before = async (files) => { await reopen(); await ide(); await page.settle(); await page.eval(`localStorage.setItem('pandora.files', ${JSON.stringify(JSON.stringify(files))}); localStorage.removeItem('pandora.examples')`); await reopen(); await ide(); await page.settle(); };
    const mine = { 'night-street.yaml': whole('extends: two-tone.yaml\nlook:\n  grain: 18\n', 'night-street') };
    await before(mine);
    assert.deepEqual(Object.keys(await stored()).sort(), ['base/film.yaml', 'night-street.yaml', 'two-tone.yaml']);
    assert.equal((await stored())['night-street.yaml'], mine['night-street.yaml'], 'your own one is left alone');
    assert.match(await status(), /You use 2 of them/);
    assert.match(await problems(), /No problems/); assert.ok(near(await mean(), look));
    await go('night-street.yaml'); assert.match(await problems(), /No problems/);
    await reopen(); await ide(); assert.match(await problems(), /No problems/); assert.ok(near(await mean(), look), 'and after another reload');
    await page.eval('window.confirm = () => true'); await go('two-tone.yaml'); await page.click('Delete'); await page.settle();
    await reopen(); await ide(); assert.ok(!(await listed()).includes('two-tone.yaml'), 'deleted stays deleted');
  });
  noErrors();
});
