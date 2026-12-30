// The film looks: the same in the Presets tab as in the files of Pandorabox.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { codeFor, runCode } from '../src/lib/code.js';
import { BUILT_IN, sameLook, scaleLook } from '../src/lib/presets.js';
import { NEUTRAL } from '../src/lib/renderer.js';

const at = new URL('../node_modules/pandorabox/examples/film/', import.meta.url), nameOf = (f) => f.replace('.yaml', '').replace('-', ' ');
const LOOKS = readdirSync(at).map((f) => ({ f, text: readFileSync(new URL(f, at), 'utf8'), preset: BUILT_IN.flatMap(([, l]) => l).find((p) => p.name.toLowerCase() === nameOf(f)) }));
const run = (text, values = {}) => { const r = runCode([{ file: 'a.yaml', text, values, known: [] }], {}, {}); assert.deepEqual(r.errors, []); return r.look; };

/** Curves to a millionth: a formula gives 0.0699999999999999 for 0.07. */
const tidy = (look) => ({ ...look, curves: Object.fromEntries(Object.entries(look.curves).map(([k, c]) => [k, c.map((p) => p.map((v) => +v.toFixed(6)))])) });

test('each is in the tab, with the same settings', () => {
  assert.equal(LOOKS.length, 8);
  for (const { f, text, preset } of LOOKS) {
    assert.ok(preset, f);
    assert.ok(sameLook(tidy(run(text)), tidy(preset.look)), f);
    assert.ok(sameLook(run(codeFor(preset.look, preset.name)), preset.look), f);
  }
});

test('Amount does what strength does', () => {
  for (const { f, text, preset } of LOOKS) for (const part of [0, 25, 50, 75]) {
    const file = run(text, { strength: part }), tab = scaleLook(preset.look, part / 100);
    for (const k of Object.keys(NEUTRAL)) if (!/^grade.*Hue$/.test(k) || tab[k.replace('Hue', 'Sat')]) assert.ok(Math.abs(file[k] - tab[k]) <= 1, `${f} at ${part}: ${k}`);
    for (const c of ['rgb', 'r', 'g', 'b']) (tab.curves?.[c] ?? []).forEach(([, y], i) => assert.ok(Math.abs((file.curves?.[c][i]?.[1] ?? y) - y) < 1e-6, `${f} at ${part}: ${c}`));
  }
});
