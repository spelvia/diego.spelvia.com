// The pages about Aureliano files, docs/content/files/, against the engine in use: every
// example works, every kind has a page, and every field is on it with its range.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as engine from 'aureliano';

const { KINDS, SETTINGS, SHAPES, compile, readManifest, readPipeline } = engine;
const dir = new URL('../docs/content/files/', import.meta.url), wasm = readFileSync(new URL('../node_modules/aureliano/rust/aureliano.wasm', import.meta.url), 'latin1');
const pages = Object.fromEntries(readdirSync(dir).map((f) => [f.replace(/\.mdx?$/, ''), readFileSync(new URL(f, dir), 'utf8')]));
const PAGE = { Preset: 'preset', Mask: 'mask', Geometry: 'geometry', Pipeline: 'pipeline', Edit: 'manifest' };

/** { name: text } of every example. One is called like its own name, so that others can use it. */
const examples = {}, titles = {};
for (const [page, text] of Object.entries(pages)) for (const [, title, code] of text.matchAll(/```yaml(?: title="([^"]+)")?\n([\s\S]*?)```/g)) {
  const name = title ?? `${/^ {2}name: (.+)$/m.exec(code)?.[1]}.yaml`;
  assert.ok(!Object.hasOwn(examples, name), `${name} is there once`);
  examples[name] = code; titles[name] = page;
}
const load = (p) => examples[p] ?? null, kindOf = (text) => /^kind: (\w+)$/m.exec(text)?.[1];
/** What is wrong with a file, also once it is used on photos. */
function wrong(text, file = 'x.yaml') {
  if (kindOf(text) === 'Pipeline') return readPipeline(text, { file, load }).errors;
  if (kindOf(text) === 'Edit') return readManifest(text, { file }).errors;
  const { preset, errors } = compile(text, { file, load });
  return preset ? [{}, { iso: 12800, width: 4000, height: 6000, raw: true }].flatMap((photo) => preset.render({ photo }).errors) : errors;
}

test('every example works', () => {
  assert.ok(Object.keys(examples).length >= 12);
  for (const [name, text] of Object.entries(examples)) assert.deepEqual(wrong(text, name), [], name);
  for (const [name, text] of Object.entries(examples)) if (!['Edit', 'Pipeline'].includes(kindOf(text))) assert.equal(name, `${compile(text).preset.name}.yaml`);
});

test('every kind has a page, with an example, in the same order', () => {
  // Pipelines and manifests are read by functions of their own. A new one is a new kind of file.
  assert.deepEqual(Object.keys(engine).filter((k) => /^read[A-Z]/.test(k)).sort(), ['readManifest', 'readPipeline']);
  assert.deepEqual([...KINDS, 'Pipeline', 'Edit'].sort(), Object.keys(PAGE).sort());
  assert.deepEqual(Object.keys(pages).sort(), [...Object.values(PAGE), 'overview'].sort());
  for (const [kind, page] of Object.entries(PAGE)) {
    assert.ok(pages.overview.includes(`| [${kind}](/files/${page})`), kind);
    assert.ok(Object.keys(examples).filter((n) => titles[n] === page && kindOf(examples[n]) === kind).length >= 2, kind);
    assert.deepEqual([...pages[page].matchAll(/^## (.+)$/gm)].map((m) => m[1]), ['The smallest example', 'A fuller example', 'Every field', 'With other files', 'In the app', 'In the terminal', 'Common mistakes'], page);
  }
});

// ---- fields: the engine does not list them all, but it does say which names it does not know ----

const head = (kind, spec) => `apiVersion: aureliano/v1\nkind: ${kind}\nmetadata: { name: a }\nspec: { ${spec} }`;
const file = (kind, before = '', after = '') => (inside) => head(kind, `${before}${inside}${after}`);
const [FILM, LINE] = [head('Preset', ''), 'linear: { from: [0%, 0%], to: [1%, 1%] }'];
const read = (text) => (kindOf(text) === 'Pipeline' ? readPipeline(text, { load: () => FILM }) : kindOf(text) === 'Edit' ? readManifest(text) : compile(text)).errors.map((e) => e.message);
/** [page, heading, a file with those names in the place that the part is about, what comes before a name in the table] */
const PARTS = [
  ['overview', 'The parts every file has', (s) => `apiVersion: aureliano/v1\nkind: Preset\nmetadata: { ${s} }`],
  ['preset', 'In spec', file('Preset')],
  ['preset', 'One of your values', file('Preset', 'values: { a: { ', ' } }')],
  ['preset', 'Light, colour, effects and detail', file('Preset', 'look: { ', ' }'), '', ['mixer', 'grading', 'curves']],
  ['preset', 'The mixer', file('Preset', 'look: { mixer: { ', ' } }')], ['preset', 'The mixer', file('Preset', 'look: { mixer: { red: { ', ' } } }')],
  ['preset', 'Grading', file('Preset', 'look: { grading: { ', ' } }')], ['preset', 'Grading', file('Preset', 'look: { grading: { all: { ', ' } } }')],
  ['preset', 'Curves', file('Preset', 'look: { curves: { ', ' } }')],
  ['mask', 'In spec', file('Mask')],
  ['mask', 'Linear', file('Mask', 'linear: { ', ' }')], ['mask', 'Radial', file('Mask', 'radial: { ', ' }')],
  ['mask', 'The look of a mask', file('Mask', `${LINE}, look: { `, ' }')], ['mask', 'The look of a mask', file('Mask', `process: 2, ${LINE}, look: { `, ' }')],
  ['geometry', 'Every field', file('Geometry'), '', ['lens', 'flip', 'perspective', 'crop']],
  ...['lens', 'flip', 'perspective', 'crop'].map((k) => ['geometry', 'Every field', file('Geometry', `${k}: { `, ' }'), `${k}.`]),
  ['pipeline', 'In spec', file('Pipeline')], ['pipeline', 'A job', file('Pipeline', 'jobs: { a: { ', ' } }')],
  ['pipeline', 'A file in use', file('Pipeline', 'jobs: { a: { use: [{ ', ' }] } }')],
  ['pipeline', 'A blend', file('Pipeline', 'jobs: { a: { blend: { ', ' } } }')],
  ['pipeline', 'An output', (s) => head('Pipeline', `jobs: { a: { use: [x.yaml] } }, outputs: { b: { ${s.includes('from: ') ? '' : 'from: a, '}${s} } }`)],
  ['manifest', 'In spec', file('Edit')], ['manifest', 'The photo', file('Edit', 'process: 2, photo: { ', ' }')],
  ['manifest', 'A file it came from', file('Edit', 'process: 2, files: [{ ', ' }]')], ['manifest', 'A healed spot', file('Edit', 'process: 2, heal: [{ ', ' }]')],
  ['manifest', 'A mask', file('Edit', 'process: 2, masks: [{ ', ' }]')], ['manifest', 'A stroke of the brush', file('Edit', 'process: 2, masks: [{ brush: [{ ', ' }] }]')],
  ['manifest', 'A job', file('Edit', 'process: 2, jobs: [{ ', ' }]')], ['manifest', 'A blend', file('Edit', 'process: 2, jobs: [{ blend: { ', ' } }]')], ['manifest', 'The mask of a blend', file('Edit', 'process: 2, jobs: [{ blend: { with: null, amount: 5, mask: { ', ' } } }]')], ['manifest', 'The picture', file('Edit', 'process: 2, output: { ', ' }')],
];
/** What is under a heading, up to the next one of any kind. */
const section = (page, title) => { const all = pages[page].split(/^(?=#{2,3} )/m).filter((s) => s.slice(s.indexOf(' ') + 1, s.indexOf('\n')) === title); assert.equal(all.length, 1, `${page}: ${title}`); return all[0]; };
const code = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
/** { field: its row } of the tables in a text. */
const table = (text) => Object.fromEntries([...text.matchAll(/^\| `([^`]+)` \|(.*)\|$/gm)].map((m) => [m[1], m[2]]));

// Every piece of text in the engine that could be the name of a field.
const words = new Set();
for (const [run] of wasm.matchAll(/[A-Za-z0-9]{2,}/g)) for (let i = 0; i < run.length; i++) for (let n = 2; n <= 14 && i + n <= run.length; n++) {
  const w = run.slice(i, i + n);
  if (/^[a-z]+([A-Z][a-z]+)*(256)?$/.test(w)) words.add(w);
}
/** The names that a place in a file can have. The engine stops after 50 mistakes, so a few at a time. */
function known(make) {
  const all = [...words], out = [];
  for (let i = 0; i < all.length; i += 40) {
    const some = all.slice(i, i + 40), not = new Set(read(make(some.map((w) => `${w}: 1`).join(', '))).map((m) => / has no "([^"]+)"/.exec(m)?.[1]));
    out.push(...some.filter((w) => !not.has(w)));
  }
  return out;
}

test('every field the engine knows is on its page, and nothing else is', () => {
  const real = {};
  for (const [page, title, make, before = '', elsewhere = []] of PARTS) {
    const text = section(page, title), names = known(make);
    assert.ok(names.length > 1 && names.length < 40, `${title}: ${names}`);
    for (const k of elsewhere) assert.ok(names.includes(k), k);
    const mine = names.filter((n) => !elsewhere.includes(n)).map((n) => before + n);
    for (const n of mine) assert.ok(code(text).includes(n), `${page}, "${title}" does not say what ${n} is`);
    (real[`${page}/${title}`] ??= []).push(...mine);
  }
  // The start of a file is not in spec, so it is not asked for above.
  real['overview/The parts every file has'].push('apiVersion', 'kind', 'metadata', 'spec');
  for (const [at, names] of Object.entries(real)) for (const n of Object.keys(table(section(...at.split('/'))))) assert.ok(names.includes(n), `${at}: there is no ${n}`);
  // Each table of fields is one of the parts.
  for (const [page, text] of Object.entries(pages)) for (const [, s, t] of text.matchAll(/^(#{2,3}) (.+)$/gm)) if (/^\| Field \|/m.test(section(page, t))) assert.ok(real[`${page}/${t}`], `${s} ${t} is not compared with the engine`);
});

test('every range is the one of the engine', () => {
  let n = 0;
  for (const [page, title, make, before = ''] of PARTS) for (const [name, row] of Object.entries(table(section(page, title)))) {
    if (!name.startsWith(before) || (!before && name.includes('.'))) continue;
    for (const value of ['1e9', '99999%', '[99999%, 0%]']) for (const m of read(make(`${name.slice(before.length)}: ${value}`))) {
      const last = name.split('.').at(-1), [, from, to] = /^.*(?:goes|number|radius) from (-?[\d.]+%?) to ([\d.]+%?)\.$/.exec(m) ?? [];
      if (from === undefined || name === 'bits' || !(m.startsWith(`"${name}"`) || m.startsWith(`"${last}"`) || m.startsWith(`The ${name} `))) continue; // bits: 8 or 16, nothing in between
      n++;
      assert.ok(row.includes(`${from} to ${to}`), `${page}, ${name}: ${from} to ${to}, not${row}`);
    }
  }
  assert.ok(n > 50, `${n}`);
  for (const s of SETTINGS.filter((s) => s.path.length === 1)) assert.ok(table(section('preset', 'Light, colour, effects and detail'))[s.path[0]].includes(`${s.min} to ${s.max}`), s.key);
});

test('every default is the one of the engine', () => {
  const cells = (page, title) => Object.fromEntries(Object.entries(table(section(page, title))).map(([k, row]) => [k, row.split(' | ')[1].replace(/[`*]/g, '').trim()]));
  for (const [title, parts] of [['Linear', SHAPES.linear], ['Radial', SHAPES.radial]]) for (const [k, p] of Object.entries(parts)) {
    const d = p.default === undefined ? 'Required' : p.pair ? `[${p.default.map((v) => `${v}%`).join(', ')}]` : String(p.default);
    assert.equal(cells('mask', title)[k], d, k);
  }
  const [out] = readPipeline(head('Pipeline', 'jobs: { a: { use: [x.yaml] } }, outputs: { b: { from: a } }'), { load: () => FILM }).pipeline.outputs, said = cells('pipeline', 'An output');
  for (const k of ['format', 'quality', 'bits', 'keep']) assert.equal(said[k], String(out[k]), k);
  assert.ok(out.colours === null && out.longSide === 0);
  const [mood] = compile(head('Preset', 'values: { mood: 40 }')).preset.values, value = cells('preset', 'One of your values');
  assert.ok(value.min.startsWith(`${mood.min},`) && value.max.startsWith(`${mood.max},`));
});

// ---- mistakes: [an example, what to change in it, into what], in the order of the page ----

const TWICE = '3f1c9a52d07be8646a1f0c7d95e2b843';
const MISTAKES = {
  overview: [
    ['warmer', 'apiVersion: aureliano/v1\n', ''], ['warmer', 'kind: Preset', 'kind: preset'], ['warmer', 'name: warmer', 'description: a'], ['warmer', 'name: warmer', 'name: Warm Evening'],
    ['warmer', '  look:', '  lok:'], ['warmer', '    temperature', '  temperature'], ['warmer', '    temperature: 15', '    temperature: 15\n    temperature: 20'], ['warmer', '    temperature', '\ttemperature'],
  ],
  preset: [
    ['blue-hour', 'highlights: -25', 'highlights: -250'], ['blue-hour', '= 10 + values.mood * 0.3', 'lots'], ['blue-hour', 'strength: = values.mood', 'strength: = values.mod'], ['blue-hour', 'if(photo.iso > 3200, 50, 10)', 'photo.iso / 100'],
    ['blue-hour', 'default: 40', 'default: 400'], ['blue-hour', /rgb:\n[\s\S]*$/, 'rgb: [[0, 0]]\n'], ['blue-hour', '[0.5, 0.5]', '[0, 0.5]'], ['blue-hour', 'process: 2', 'extends: base/film.yaml'],
  ],
  mask: [
    ['sky', / {2}linear:[\s\S]*?(?= {2}look)/, ''], ['sky', '  look:', '  radial: { size: 40% }\n  look:'], ['sky', /^ +to:.*\n/m, ''], ['sky', '[50%, 45%]', '[50%, 45]'], ['sky', '[50%, 45%]', '45%'], ['sky', '[50%, 45%]', '[50%, 0%]'],
    ['sky', 'exposure: -30', 'grain: 10'], ['sky', 'spec:', 'spec:\n  extends: evening.yaml'],
  ],
  geometry: [
    ['level', 'straighten: 1.5', 'turn: 45'], ['level', '1.5', '60'], ['old-lens', '[10%, 0%]', '[10, 0%]'], ['old-lens', '[10%, 0%]', '[95%, 0%]'], ['old-lens', 'horizontal: true', 'horizontal: yes'],
    ['level', 'spec:', 'spec:\n  process: 2'], ['level', 'spec:', 'spec:\n  look: { contrast: 10 }'],
  ],
  pipeline: [
    ['one-picture', / {2}jobs:[\s\S]*$/, '  outputs: { a: { from: b } }\n'], ['one-picture', '[evening.yaml]', 'evening.yaml'], ['two-pictures', 'sky.yaml', 'skye.yaml'], ['two-pictures', 'from: base', 'from: bse'],
    ['two-pictures', 'from: base', 'from: square'], ['two-pictures', 'from: square, longSide', 'longSide'], ['two-pictures', 'format: png, bits: 16', 'format: png, quality: 90'], ['two-pictures', 'format: png, bits', 'bits'],
    ['two-pictures', 'mood: 60', 'mood: 160'], ['one-picture', 'evening.yaml', 'two-pictures.yaml'],
    ['two-moods', '      from: warm\n      blend: { with: blue', '      blend: { with: null'], ['two-moods', ', amount: 80, mask: sky.yaml', ''], ['two-moods', 'mask: sky.yaml', 'mask: evening.yaml'],
  ],
  manifest: [
    ['small', 'kind: Edit', 'kind: Preset'], ['small', TWICE + TWICE, TWICE], ['small', '  process: 2\n', ''], ['harbour', 'process: 2', 'process: 1'], ['small', 'spec:', 'spec:\n  values: { mood: 40 }'],
    ['small', '  look:', '  jobs: [{ name: a, look: { contrast: 5 } }]\n  look:'], ['harbour', /^ +pixels:.*\n/m, ''],
  ],
};
test('every mistake on the pages gives that message', () => {
  assert.deepEqual(Object.keys(MISTAKES).sort(), Object.keys(pages).sort());
  for (const [page, list] of Object.entries(MISTAKES)) {
    const said = [...section(page, page === 'overview' ? 'Mistakes in any file' : 'Common mistakes').matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]);
    assert.equal(said.length, list.length, page);
    for (const [i, [name, from, to]] of list.entries()) {
      const text = examples[`${name}.yaml`], bad = text.replace(from, to);
      assert.notEqual(bad, text, `${page}: ${from}`);
      const got = (page === 'manifest' ? readManifest(bad).errors : wrong(bad)).map((e) => e.message);
      assert.ok(got.includes(said[i]), `${page}: "${said[i]}" but the engine says ${JSON.stringify(got)}`);
    }
  }
});
