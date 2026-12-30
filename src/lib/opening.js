// Pipelines that come from outside: which files they need, where opened files go among
// your own, and the manifest of a pipeline's picture as a pipeline again. Nothing here
// takes the place of a file that is there already: what does not fit goes in a folder.
import { CURVES, MORE_SETTINGS, SETTINGS, SHAPES, compile, readPipeline, toName } from '../engine/index.js';
import { UNTITLED, cleanPath, kindOf } from './code.js';
import { GEOMETRY } from './editor.js';

const loadFrom = (shelf, seen) => (p) => { const there = Object.hasOwn(shelf, p); seen(p, there); return there ? shelf[p] : null; };
const last = (path) => path.split(/[/\\]/).at(-1), bare = (path) => path.replace(/\.ya?ml$/i, '');

/** Every file that a pipeline is built on, also through `extends`: { missing: [path], found: [path] }. */
export function needsOf(text, file, shelf) {
  const missing = new Set(), found = new Set(), load = loadFrom(shelf, (p, there) => (there ? found : missing).add(p));
  readPipeline(text, { file, load });
  for (const p of found) if (kindOf(shelf[p]) !== 'Pipeline') compile(shelf[p], { file: p, load }); // grows while it goes
  return { missing: [...missing], found: [...found] };
}

/** How many folders above its own a pipeline looks for files, for "../film.yaml". */
function foldersUp(text) {
  const deep = Array.from({ length: 8 }, (_, i) => `~${i}~`);
  let up = 0;
  readPipeline(text, { file: [...deep, 'x.yaml'].join('/'), load: (p) => { const parts = p.split('/'), same = deep.findIndex((d, i) => parts[i] !== d); if (same >= 0) up = Math.max(up, deep.length - same); return null; } });
  return up;
}

/**
 * Where files opened together go. given: [{ name, text }], the pipeline first. shelf: your files.
 * taken(path): whether that is the name of something that is not saved. inFolder: not among the others.
 * { main, add: { path: text } }: only files that are new, never one in place of another. A
 * file goes where the pipeline looks for one with its name, any other beside the pipeline.
 */
export function placeFiles([pipeline, ...others], shelf, taken = () => false, inFolder = false) {
  const own = cleanPath(last(pipeline.name)), name = !own || own === UNTITLED ? 'pipeline.yaml' : own, stem = bare(name).slice(0, 40).trim(), ext = name.slice(bare(name).length);
  const inner = `${stem}/`.repeat(foldersUp(pipeline.text));
  const free = (p, text) => (Object.hasOwn(shelf, p) ? shelf[p] === text && !taken(p) : !taken(p));
  /** The others by path, or null when one of them would be in the place of another file. */
  const lay = (main) => {
    const set = {}, here = main.slice(0, main.lastIndexOf('/') + 1);
    let rest = [...others];
    for (let n = -1; n !== rest.length;) { // a file that has its place can need the next one
      n = rest.length;
      const { missing, found } = needsOf(pipeline.text, main, { ...shelf, ...set }), wanted = [...missing, ...found].filter((p) => !Object.hasOwn(set, p));
      rest = rest.filter((f) => {
        const at = wanted.filter((p) => same(p, f.name));
        // With two places for one name nobody can say which: the pipeline view asks.
        if (at.length !== 1 || Object.hasOwn(set, at[0]) || cleanPath(at[0]) !== at[0]) return true;
        set[at[0]] = f.text;
        return false;
      });
    }
    for (const f of rest) {
      const p = here + (cleanPath(last(f.name)) ?? 'file.yaml');
      let to = p;
      for (let i = 2; Object.hasOwn(set, to) || to === main; i++) to = `${bare(p)}-${i}.yaml`;
      if (cleanPath(to) !== to) return null;
      set[to] = f.text;
    }
    return Object.entries(set).every(([p, t]) => free(p, t)) ? set : null;
  };
  for (let i = inFolder ? 1 : 0; i < 200; i++) {
    const here = `${i ? `${stem}${i > 1 ? `-${i}` : ''}/` : ''}${inner}`;
    // Alone, a pipeline that is another one than yours of that name still finds your files beside it.
    for (let k = 1; k <= (i ? 1 : 200); k++) {
      const main = `${here}${k > 1 ? `${stem}-${k}${ext}` : name}`;
      if (cleanPath(main) !== main || !free(main, pipeline.text)) continue;
      const set = lay(main);
      if (!set) break;
      return { main, add: Object.fromEntries(Object.entries({ [main]: pipeline.text, ...set }).filter(([p]) => !Object.hasOwn(shelf, p))) };
    }
  }
  return null;
}
const same = (path, name) => last(path).toLowerCase() === last(name).toLowerCase();

/** Files for a pipeline that misses some: { path: text }. to: the place for a single one, whatever its name. */
export function fillFiles(given, missing, to = null) {
  if (to && given.length === 1) return { [to]: given[0].text };
  const set = {};
  for (const f of given) { const at = missing.filter((p) => same(p, f.name)); if (at.length === 1 && cleanPath(at[0]) === at[0]) set[at[0]] ??= f.text; }
  return set;
}

// ---- a manifest as a pipeline ----------------------------------------------------

/** A name for a command line. People copy it, and names come from files of others: nothing in it may run. */
const quoted = (n) => { const s = n.replace(/\p{C}/gu, '?'), t = /^-/.test(s) ? `./${s}` : s; return /^[\w./-]+$/.test(t) ? t : `'${t.replaceAll("'", "'\\''")}'`; };
/** The command that makes the picture of a manifest again. */
export const reproduce = (file, photo) => `aureliano reproduce ${quoted(file)} ${quoted(photo)}`;

/** A clean name as YAML: 12 and true would be read as something else. */
const word = (n) => (/^(?!(?:true|false|null|yes|no|on|off|y|n)$)[a-z][a-z0-9-]*$/.test(n) ? n : JSON.stringify(n));
const head = (kind, name) => `apiVersion: aureliano/v1\nkind: ${kind}\nmetadata:\n  name: ${word(name)}\nspec:\n`;
/** YAML of plain objects, `depth` steps in. Lists stay on one line; nothing in it needs quotes. */
const block = (o, depth) => Object.entries(o).map(([k, v]) => `${'  '.repeat(depth)}${k}:${Array.isArray(v) ? ` ${flat(v)}` : typeof v === 'object' ? `\n${block(v, depth + 1)}` : ` ${v}`}${typeof v === 'object' && !Array.isArray(v) ? '' : '\n'}`).join('');
const flat = (v) => (Array.isArray(v) ? `[${v.map(flat).join(', ')}]` : String(v));
const put = (o, path, v) => { path.slice(0, -1).reduce((at, k) => (at[k] ??= {}), o)[path.at(-1)] = v; };

function lookOf(look) {
  const out = {};
  for (const { path, key, rest = 0 } of [...SETTINGS, ...MORE_SETTINGS]) if ((look[key] ?? rest) !== rest) put(out, path, look[key]);
  for (const [name, c] of Object.entries(CURVES)) { const p = look.curves?.[c]; if (p && JSON.stringify(p) !== '[[0,0],[1,1]]') put(out, ['curves', name], p); }
  return out;
}
const preset = (name, look) => { const own = lookOf(look), some = Object.keys(own).length; return `${head('Preset', name)}  process: 2\n  look:${some ? `\n${block(own, 2)}` : ' {}\n'}`; };
function mask(name, { type, invert, ...parts }, look) {
  const own = lookOf(look), shape = {}, unit = (k, v) => (SHAPES[type][k].unit ? `${v}%` : v);
  for (const k of Object.keys(SHAPES[type])) if (parts[k] !== undefined) shape[k] = Array.isArray(parts[k]) ? parts[k].map((v) => unit(k, v)) : unit(k, parts[k]);
  return `${head('Mask', name)}  process: 2\n  ${type}:\n${block(shape, 2)}${invert ? '  invert: true\n' : ''}  look:${Object.keys(own).length ? `\n${block(own, 2)}` : ' {}\n'}`;
}
function geometry(name, g) {
  const out = {};
  for (const [path, id] of GEOMETRY) if (g[id] !== undefined) put(out, path, id === 'crop' ? { from: g.crop.slice(0, 2).map((v) => `${v}%`), to: g.crop.slice(2).map((v) => `${v}%`) } : g[id]);
  return head('Geometry', name) + block(out, 1);
}

/**
 * A manifest with jobs, see readManifest(), as [{ name, text }]: a pipeline and the files it
 * uses, with the same numbers. Throws an Error with what a pipeline cannot hold.
 */
export function pipelineOf(m, file) {
  const no = (what) => new Error(`${file} has ${what}, which the files of a pipeline cannot hold. A terminal can make the picture again: ${reproduce(file, m.photo.file)}`);
  if (m.heal.length) throw no('healed spots');
  if (m.jobs.some((j) => j.masks?.some((o) => o.shape.type === 'brush'))) throw no('painted masks');
  const names = new Set(), out = [];
  /** Free, as a name of a job and of a file. */
  const free = (like, set = names) => { const n = toName(like) || 'job'; for (let i = 1; ; i++) { const x = i > 1 ? `${n.slice(0, 36)}-${i}` : n; if (!set.has(x)) { set.add(x); return x; } } };
  const title = free(m.name || 'pipeline'), jobs = new Set();
  let before = null, body = '  jobs:\n';
  const named = new Map(), at = (n) => (n === null ? 'null' : word(named.get(n))); // the last one with a name, as in the manifest
  for (const j of m.jobs) {
    const job = free(j.name, jobs), use = [], add = (like, make) => { const name = free(like); use.push(`${name}.yaml`); out.push({ name: `${name}.yaml`, text: make(name) }); };
    const from = j.from === undefined ? before : j.from === null ? null : named.get(j.from), start = `    ${word(job)}:\n${from === null ? '' : `      from: ${word(from)}\n`}`;
    const lone = j.blend && from === (j.blend.with === null ? null : named.get(j.blend.with)); // a picture on itself, when jobs between were off: a pipeline refuses that
    if (j.blend && !lone) {
      const { amount, mask: shape } = j.blend, top = at(j.blend.with);
      if (shape) add(`${job}-mask`, (n) => mask(n, shape, {}));
      body += `${start}      blend: { with: ${top}, amount: ${amount}${shape ? `, mask: ${use[0]}` : ''} }\n`;
      named.set(j.name, before = job);
      continue;
    }
    const { geometry: g = {}, look = {}, masks = [] } = lone ? {} : j;
    if (Object.keys(g).length) add(`${job}-crop`, (n) => geometry(n, g));
    if (Object.keys(lookOf(look)).length || !(use.length + masks.length)) add(job, (n) => preset(n, look));
    for (const o of masks) add(`${job}-${o.name}`, (n) => mask(n, o.shape, o.look));
    body += `${start}      use: [${use.join(', ')}]\n`;
    named.set(j.name, before = job);
  }
  const { format, quality, colours, bits, keep, longSide } = m.output;
  body += `  outputs:\n    picture: { from: ${word(before)}, format: ${format}${format === 'jpeg' ? `, quality: ${quality}` : ''}, colours: ${colours}${bits === 16 ? ', bits: 16' : ''}, keep: ${keep}${longSide ? `, longSide: ${longSide}` : ''} }\n`;
  return [{ name: `${title}.yaml`, text: head('Pipeline', title) + body }, ...out];
}
