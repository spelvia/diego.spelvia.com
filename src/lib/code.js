// IDE mode: the Aureliano files behind a photo's look. The format and its engine
// are the package aureliano; this is the glue between it and the editor.
//
// code: { files: [{ file, text, values, known }], look, masks } or null. files: what is
// applied to the photo, in order; a later one wins. The photo has its own copy of
// each text. values: what the sliders of that file are set to. known: marks of the
// saved texts of that file the photo has had, so a newer one is not replaced unasked.
// look, masks, geometry: the settings, the masks and the geometry of files when both sides last agreed. While a file has mistakes
// the photo keeps that look.
import { CURVES, LIMITS, MORE_SETTINGS, SETTINGS, SHAPES, apply, compile, resolvePath, shapeValue, toName, update, write, writeMask } from '../engine/index.js';
import { cleanFlat, followFlat } from './geometry.js';
import { MAX_MASKS, cleanMasks, maskAdj, mostMasks } from './masks.js';
import { wholeMaskLook } from './process2.js';
import { NEUTRAL_LOOK, cleanLook, sameLook } from './presets.js';
import { readMetadata } from './metadata.js';
import { identify, loadImage } from './image.js';

export const UNTITLED = 'photo.yaml';
export const MAX_TEXT = LIMITS.fileSize;
const MAX_FILES = 100, MOST = LIMITS.moreFiles; // on one photo; with process 1 the engine allows fewer
const LINE = [[0, 0], [1, 1]];

/** A file name typed by someone, or null. Cleaning a clean one changes nothing. */
export function cleanPath(v) {
  let p = cleanOnce(v);
  for (let i = 0; i < 4 && p; i++) { const again = cleanOnce(p); if (again === p) return p; p = again; }
  return null;
}
function cleanOnce(v) {
  const typed = String(v ?? '').normalize('NFC').replace(/\p{C}/gu, '').trim(), ext = /\.ya?ml$/i.exec(typed)?.[0] ?? '.yaml';
  const p = resolvePath('x', (/\.ya?ml$/i.test(typed) ? typed.slice(0, -ext.length) : typed).slice(0, 100 - ext.length));
  return p && p + ext;
}

/** A short number for a text, to tell whether a saved file is still the one a photo knows. */
export function mark(t) {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const cleanValues = (v) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).slice(0, LIMITS.values)
  .filter(([k, x]) => /^[a-z][A-Za-z0-9]{0,39}$/.test(k) && (typeof x === 'boolean' || Number.isFinite(x) || (typeof x === 'string' && x.length <= LIMITS.text))));

/** Stored code is checked like any other input. */
export function cleanCode(c) {
  const files = [];
  for (const f of (Array.isArray(c?.files) ? c.files : []).slice(0, MOST)) {
    const file = cleanPath(f?.file) ?? UNTITLED;
    if (typeof f?.text !== 'string' || f.text.length > MAX_TEXT || files.some((o) => o.file === file)) continue;
    files.push({ file, text: f.text, values: cleanValues(f.values), known: (Array.isArray(f.known) ? f.known : []).slice(0, 4).filter((n) => Number.isInteger(n) && n >= 0 && n < 2 ** 32) });
  }
  return files.length ? { files, look: cleanLook(c.look), masks: ofFiles(cleanMasks(c.masks)), geometry: cleanFlat(c.geometry) } : null;
}

const fits = (d, v) => (d.type === 'number' ? Number.isFinite(v) && v >= d.min && v <= d.max : d.type === 'yes/no' ? typeof v === 'boolean' : typeof v === 'string' && (!d.options || d.options.includes(v)));

const where = (file, shelf, uses = []) => ({ file, load: (p) => { uses.push(p); return Object.hasOwn(shelf, p) ? shelf[p] : null; } });
const nameOf = (f, shelf) => { const p = compile(f.text, where(f.file, shelf)).preset; return p && `${p.kind} ${p.name}`; };
/** 'Preset', 'Mask', 'Geometry' or 'Pipeline', also while the file has mistakes. */
export const kindOf = (text) => /^kind:\s*['"]?(Mask|Geometry|Pipeline)\b/m.exec(text)?.[1] ?? 'Preset';
export const isLook = (f) => kindOf(f.text) === 'Preset';
export const isGeometry = (f) => kindOf(f.text) === 'Geometry';
/** Never on a photo: it says which files go on it. */
export const isPipeline = (f) => kindOf(f.text) === 'Pipeline';
export const isMask = (f) => kindOf(f.text) === 'Mask';

// ---- masks: a file has places in %, the editor uses parts of the long side -----

const sides = (photo) => { const w = photo?.width || 1, h = photo?.height || 1, S = Math.max(w, h); return [w / S, h / S]; };
export const ofFiles = (masks) => masks.filter((m) => m.file);

export function toMask({ name, shape, look }, file, photo) {
  const [w, h] = sides(photo), at = ([x, y]) => [x / 100 * w, y / 100 * h];
  const m = { id: `file-${mark(file)}`, type: shape.type, on: true, invert: shape.invert, adj: maskAdj(look) };
  if (shape.type === 'linear') { [m.x0, m.y0] = at(shape.from); [m.x1, m.y1] = at(shape.to); } else {
    [m.cx, m.cy] = at(shape.at);
    Object.assign(m, { rx: shape.size[0] / 200, ry: shape.size[1] / 200, turn: shape.turn * Math.PI / 180, feather: shape.feather });
  }
  return { ...m, file, name };
}
export function toShape(m, photo) {
  const [w, h] = sides(photo), at = (x, y) => [x / w * 100, y / h * 100];
  return { type: m.type, invert: m.invert, ...(m.type === 'linear' ? { from: at(m.x0, m.y0), to: at(m.x1, m.y1) } : { at: at(m.cx, m.cy), size: [m.rx * 200, m.ry * 200], turn: m.turn * 180 / Math.PI, feather: m.feather }) };
}
/** As it would be written, so that a rounded number is no difference. */
const written = (m, photo) => { const s = toShape(m, photo); return JSON.stringify([m.file, m.type, m.invert, maskAdj(m.adj), Object.keys(SHAPES[m.type]).map((k) => shapeValue(m.type, k, s[k]))]); };
export const sameMasks = (a, b, photo) => { const say = (l) => ofFiles(l ?? []).map((m) => written(m, photo)).sort().join(); return say(a) === say(b); };
/** The masks drawn by hand, and those of files; one that was turned off stays off. */
export const joinMasks = (before, fresh) => { const off = new Set(before.filter((m) => !m.on).map((m) => m.id)); return [...before.filter((m) => !m.file), ...fresh.map((m) => (off.has(m.id) ? { ...m, on: false } : m))]; };

/**
 * { look, masks, geometry, errors, from, uses, files: [{ file, kind, name, defs, values, look, uses }] }. look is null
 * when there are mistakes. from: which file a setting comes from. uses: the files
 * they extend. shelf: { path: text } for `extends`. room: how many masks still fit
 * with process 1; with 2 there is place for more.
 */
export function runCode(files, photo, shelf, room = MAX_MASKS) {
  const uses = files.map(() => []);
  const list = files.map((f, i) => {
    const at = where(f.file, shelf, uses[i]), defs = compile(f.text, at).preset?.values ?? [];
    // A slider whose range or type has changed since goes back to its default.
    return { ...at, text: f.text, values: Object.fromEntries(defs.filter((d) => Object.hasOwn(f.values ?? {}, d.key) && fits(d, f.values[d.key])).map((d) => [d.key, f.values[d.key]])) };
  });
  const r = apply(list, { photo });
  const most = mostMasks(r.look?.process);
  if (r.masks?.length > room + most - MAX_MASKS) { r.errors.push({ message: `A photo can have ${most} masks, those drawn by hand included.`, file: null, line: null, column: null }); r.look = null; }
  // Two files with one name: say what to do about it.
  for (const e of r.errors) {
    const [, name, other] = /^"([^"]+)" is already the name in (.+)\. Give one of them another name\.$/.exec(e.message) ?? [];
    const free = name && nameFor(e.file) !== name ? `, such as ${nameFor(e.file)}` : '';
    if (name) e.message = `"${name}" is also the name of ${other}, and a photo can have each name once. Type another name in ${e.file}${free}, or take one of the two files off.`;
  }
  // Two files can extend the same broken one: say it once.
  const errors = [...new Map(r.errors.map((e) => [JSON.stringify(e), e])).values()];
  return {
    look: r.look && cleanLook(r.look), masks: r.look && r.masks.map((m) => toMask(m, files[m.file].file, photo)), geometry: cleanFlat(r.look?.geometry), errors, from: r.from, uses: [...new Set(uses.flat())],
    files: r.files.map((f, i) => ({ file: f.file, kind: kindOf(files[i].text), name: f.preset?.name ?? '', defs: f.preset?.values ?? [], values: list[i].values, look: f.look, uses: [...new Set(uses[i])] })),
  };
}

/** The files with one more applied: in place of the one with that path or name, else at the end. null when there is no room. */
export function applyFile(files, f, shelf) {
  const name = nameOf(f, shelf), same = (o) => o.file === f.file, twin = (o) => !!name && nameOf(o, shelf) === name;
  const at = files.findIndex(same) >= 0 ? files.findIndex(same) : files.findIndex(twin);
  const out = (at < 0 ? [...files, f] : files.map((o, i) => (i === at ? f : o))).filter((o) => o === f || !twin(o));
  return out.length > MOST ? null : out;
}

const points = (p) => JSON.stringify((p ?? LINE).map((q) => q.map((v) => Number(v.toFixed(4)))));

/**
 * The code after the sliders moved, or null when a file has mistakes. A setting
 * changes in the file it comes from. One that no file has goes in photo.yaml, else in the last preset.
 */
export function followSliders(code, adj, photo, shelf) {
  const want = cleanLook(adj);
  let { files } = code;
  if (!files.some(isLook)) files = [presetFile({ ...NEUTRAL_LOOK, process: want.process }, '', files), ...files];
  for (let round = 0; round < 3; round++) { // a colour that gets a strength can bring its old hue back
    const r = runCode(files, photo, shelf);
    if (!r.look) return null;
    const own = files.findIndex((f) => f.file === UNTITLED && isLook(f)), home = own < 0 ? files.findLastIndex(isLook) : own, changes = new Map();
    const change = (id) => { const i = r.from[id] ?? home; if (!changes.has(i)) changes.set(i, {}); return [changes.get(i), r.files[i].look]; };
    for (const { key } of SETTINGS) if (want[key] !== r.look[key]) change(key)[0][key] = want[key];
    for (const { key, rest } of MORE_SETTINGS) {
      if ((want[key] ?? rest) === (r.look[key] ?? rest)) continue;
      // Only a file that asks for process 2 can have it.
      if (r.from[key] === undefined && r.files[home].look?.process !== 2) {
        const other = files.findLastIndex((f, i) => isLook(f) && r.files[i].look?.process === 2);
        if (other < 0) return files.length < MOST ? followSliders({ ...code, files: [...files, presetFile({ ...NEUTRAL_LOOK, process: 2 }, '', files)] }, adj, photo, shelf) : null;
        changes.set(other, { ...changes.get(other), [key]: want[key] ?? rest });
      } else change(key)[0][key] = want[key] ?? rest;
    }
    for (const c of Object.values(CURVES)) {
      if (points(want.curves?.[c]) === points(r.look.curves?.[c])) continue;
      const [to, now] = change(`curves.${c}`);
      to.curves ??= Object.fromEntries(Object.values(CURVES).map((k) => [k, now.curves?.[k] ?? LINE]));
      to.curves[c] = want.curves?.[c] ?? LINE;
    }
    if (!changes.size) return { ...code, files, look: want };
    files = files.map((f, i) => (changes.has(i) ? { ...f, text: update(f.text, changes.get(i), { ...where(f.file, shelf), values: r.files[i].values, photo }) } : f));
    if (files.some((f) => f.text === null || f.text.length > MAX_TEXT)) return null;
  }
  return null;
}

/** The code after masks of files were moved or changed by hand, or null when a file has mistakes. */
export function followMasks(code, masks, photo, shelf) {
  const r = runCode(code.files, photo, shelf);
  if (!r.look) return null;
  const files = code.files.map((f, i) => {
    const m = masks.find((o) => o.file === f.file), now = r.masks.find((o) => o.file === f.file);
    if (!m || !now || written(m, photo) === written(now, photo)) return f;
    return { ...f, text: update(f.text, { ...(m.adj.process === 2 ? wholeMaskLook(m.adj) : m.adj), shape: toShape(m, photo) }, { ...where(f.file, shelf), values: r.files[i].values, photo }) };
  });
  if (files.some((f) => f.text === null || f.text.length > MAX_TEXT)) return null;
  const end = runCode(files, photo, shelf);
  return end.look && sameMasks(end.masks, masks, photo) ? { ...code, files, masks: end.masks } : null;
}

/** A file on the photo for a look made by hand. files: the paths that are taken. */
function presetFile(look, name, files) {
  let file = UNTITLED;
  for (let i = 2; files.some((f) => f.file === file); i++) file = `photo-${i}.yaml`;
  return { file, text: codeFor(look, name), values: {}, known: [] };
}

/** The code when the whole look is replaced by hand: masks and geometry of files stay. */
export function replaceLook(code, look, name = '') {
  const rest = code?.files.filter((f) => !isLook(f)) ?? [];
  const none = sameLook(look, NEUTRAL_LOOK) && (look.process !== 2 || rest.some((f) => compile(f.text, { file: f.file }).preset?.process === 2));
  return rest.length ? { ...code, files: [...(none ? [] : [presetFile(look, name, rest)]), ...rest], look: cleanLook(look) } : null;
}

/** All code written again from what the photo looks like now. */
export function freshCode(look, masks, photo) {
  const files = ofFiles(masks).map((m) => ({ file: m.file, text: writeMask({ name: m.name, shape: toShape(m, photo), look: m.adj }), values: {}, known: [] }));
  return files.length ? { files: [presetFile(look, '', files), ...files], look: cleanLook(look), masks: ofFiles(masks), geometry: {} } : null;
}

/** The code of `to` with the presets, the masks and the geometry of `from`, as chosen in what. */
export function mixCode(to, from, what) {
  const a = what.look ? from : to, b = what.masks ? from : to, c = what.crop ? from : to;
  if (a === b && b === c) return a.code ?? null;
  const of = (e, is) => e.code?.files.filter(is) ?? [], masks = of(b, isMask), lies = of(c, isGeometry);
  const taken = new Set(masks.map((f) => f.file)), rename = (l) => l.map((f) => ({ ...f, file: free(f.file) })), free = (p) => { for (let i = 2, q = p; ; i++) { if (!taken.has(q)) { taken.add(q); return q; } q = p.replace(/(\.ya?ml)$/i, `-${i}$1`); } };
  const geometry = rename(lies), others = [...geometry, ...masks];
  const presets = a.code ? rename(of(a, isLook)) : others.length && (a.adj.process === 2 || !sameLook(a.adj, NEUTRAL_LOOK)) ? [presetFile(a.adj, '', others)] : [];
  return presets.length || others.length ? { files: [...presets, ...others], look: a.code?.look ?? cleanLook(a.adj), masks: b.code?.masks ?? [], geometry: c.code?.geometry ?? {} } : null;
}

const says = (process) => (process === 2 ? '  process: 2\n' : '');
/** A new file, with the name of its path. use: a path from its folder, for a pipeline. */
export const blank = (path, kind = 'Preset', process = 1, use = 'look.yaml') => (kind === 'Pipeline'
  ? `apiVersion: aureliano/v1\nkind: Pipeline\nmetadata:\n  name: ${nameFor(path)}\nspec:\n  jobs:\n    base:\n      use: [${JSON.stringify(use)}]\n  outputs:\n    web: { from: base, quality: 85, longSide: 2048 }\n` : kind === 'Geometry'
  ? `apiVersion: aureliano/v1\nkind: Geometry\nmetadata:\n  name: ${nameFor(path)}\nspec:\n  straighten: 0\n  crop:\n    from: [0%, 0%]\n    to: [100%, 100%]\n` : kind === 'Mask'
  ? `apiVersion: aureliano/v1\nkind: Mask\nmetadata:\n  name: ${nameFor(path)}\nspec:\n${says(process)}  linear:\n    from: [50%, 0%]\n    to: [50%, 40%]\n  look:\n    exposure: -20\n`
  : `apiVersion: aureliano/v1\nkind: Preset\nmetadata:\n  name: ${nameFor(path)}\nspec:\n${says(process)}  look:\n    contrast: 0\n`);
/** looks/Evening 2.yaml -> looks-evening-2. The folder too, as a photo can have each name once. */
export function nameFor(path) {
  const name = path.replace(/\.ya?ml$/i, '').split('/').filter((p) => /[a-z0-9]/i.test(p.normalize('NFKD'))).map((p) => toName(p)).join('-'); // 晴 leaves nothing for a name
  return toName(name.slice(-40));
}
/** A name for `path` that no other file on the photo has. text says which kind it is. */
export function freeName(path, text, others, shelf) {
  const taken = new Set(others.map((f) => nameOf(f, shelf))), name = nameFor(path);
  for (let i = 1; ; i++) { const n = i > 1 ? `${name.slice(0, 36)}-${i}` : name; if (!taken.has(`${kindOf(text)} ${n}`)) return n; }
}

/** Code for a look that was made with sliders or a preset. */
export const codeFor = (look, name = '') => (sameLook(look, NEUTRAL_LOOK) ? blank('', 'Preset', look.process) : write({ name, look: cleanLook(look) }));

// ---- what formulas can know about the photo ------------------------------------

function number(e) {
  if (!e?.data) return null;
  const v = new DataView(e.data.buffer, e.data.byteOffset, e.data.byteLength); // little-endian, see metadata.js
  const n = e.type === 3 ? v.getUint16(0, true) : e.type === 4 ? v.getUint32(0, true) : e.type === 5 ? v.getUint32(0, true) / v.getUint32(4, true) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}
const text = (e) => (e?.type === 2 ? new TextDecoder().decode(e.data).replace(/\0[\s\S]*$/, '').replace(/\p{C}/gu, '').trim().slice(0, LIMITS.text) || null : null);

export function factsFrom(meta, format, size) {
  const x = meta?.exif, make = text(meta?.ifd0.get(0x010f)), model = text(meta?.ifd0.get(0x0110));
  return {
    iso: number(x?.get(0x8827)), aperture: number(x?.get(0x829d)), shutter: number(x?.get(0x829a)), focalLength: number(x?.get(0x920a)),
    camera: [make, model].filter(Boolean).join(' ') || null, lens: text(x?.get(0xa434)),
    width: size?.w ?? null, height: size?.h ?? null, raw: format === 'raw',
  };
}

/** Facts of a file. The size needs the whole photo opened, so only when `text` asks for it. */
export async function factsOf(file, { loaded, text = '', maxTex }) {
  const format = await identify(file), meta = loaded ? loaded.meta : readMetadata(new Uint8Array(await file.arrayBuffer()), format);
  let size = loaded?.original;
  if (!size && /\b(width|height)\b|^kind:\s*['"]?Mask/m.test(text)) {
    const l = await loadImage(file, maxTex);
    l.bitmap.close();
    size = l.original;
  }
  return factsFrom(meta, format, size);
}

/**
 * Edits copied to another photo: its code is worked out again for that photo.
 * from: facts of the photo they come from. While a file has mistakes its last good
 * mask goes along, to the same place in %.
 */
export async function refit(edits, file, shelf, maxTex, from) {
  const { code } = edits;
  if (!code) return edits;
  const byHand = (edits.masks ?? []).filter((m) => !m.file).length;
  const { uses } = runCode(code.files, {}, shelf), all = [...code.files.map((f) => f.text), ...uses.map((p) => shelf[p] ?? '')].join('\n');
  const photo = await factsOf(file, { text: all, maxTex }), { look, masks, geometry } = runCode(code.files, photo, shelf, MAX_MASKS - byHand);
  if (!look) {
    const move = (m) => (m.file ? { ...toMask({ name: m.name, shape: toShape(m, from), look: m.adj }, m.file, photo), on: m.on } : m);
    return { ...edits, masks: (edits.masks ?? []).map(move), code: { ...code, masks: (code.masks ?? []).map(move) } };
  }
  const next = { ...edits, masks: joinMasks(edits.masks ?? [], masks), geo: edits.geo && followFlat(edits.geo, code.geometry, geometry), code: { ...code, masks, geometry } };
  return sameLook(edits.adj, code.look) ? { ...next, adj: look, code: { ...next.code, look } } : next;
}

// ---- your files -----------------------------------------------------------------

const KEY = 'pandora.files';
export function cleanFiles(v) {
  const out = {};
  for (const [k, t] of Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {}).slice(0, MAX_FILES)) {
    if (cleanPath(k) === k && typeof t === 'string' && t.length <= MAX_TEXT) out[k] = t;
  }
  return out;
}
export function loadFiles(storage) {
  try { return cleanFiles(JSON.parse(storage.getItem(KEY))); } catch { return {}; }
}
/** Returns why they could not be stored, or ''. */
export function storeFiles(storage, files) {
  if (Object.keys(files).length > MAX_FILES) return `There is room for ${MAX_FILES} files. Delete one first.`;
  try { storage.setItem(KEY, JSON.stringify(files)); return ''; } catch { return 'This browser would not save the file. Download it instead.'; }
}
