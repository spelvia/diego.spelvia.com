// IDE mode: the Pandora files behind a photo's look. The format and its engine
// are the package pandorabox; this is the glue between it and the editor.
//
// code: { files: [{ file, text, values, known }], look } or null. files: what is
// applied to the photo, in order; a later one wins. The photo has its own copy of
// each text. values: what the sliders of that file are set to. known: marks of the
// saved texts of that file the photo has had, so a newer one is not replaced unasked.
// look: the settings when files and sliders last agreed. While a file has mistakes
// the photo keeps that look.
import { CURVES, LIMITS, SETTINGS, apply, compile, resolvePath, toName, update, write } from 'pandorabox';
import { NEUTRAL_LOOK, cleanLook, sameLook } from './presets.js';
import { readMetadata } from './metadata.js';
import { identify, loadImage } from './image.js';

export const UNTITLED = 'photo.yaml';
export const MAX_TEXT = LIMITS.fileSize;
const MAX_FILES = 100;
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
  for (const f of (Array.isArray(c?.files) ? c.files : []).slice(0, LIMITS.files)) {
    const file = cleanPath(f?.file) ?? UNTITLED;
    if (typeof f?.text !== 'string' || f.text.length > MAX_TEXT || files.some((o) => o.file === file)) continue;
    files.push({ file, text: f.text, values: cleanValues(f.values), known: (Array.isArray(f.known) ? f.known : []).slice(0, 4).filter((n) => Number.isInteger(n) && n >= 0 && n < 2 ** 32) });
  }
  return files.length ? { files, look: cleanLook(c.look) } : null;
}

const fits = (d, v) => (d.type === 'number' ? Number.isFinite(v) && v >= d.min && v <= d.max : d.type === 'yes/no' ? typeof v === 'boolean' : typeof v === 'string' && (!d.options || d.options.includes(v)));

const where = (file, shelf, uses = []) => ({ file, load: (p) => { uses.push(p); return Object.hasOwn(shelf, p) ? shelf[p] : null; } });
const nameOf = (f, shelf) => compile(f.text, where(f.file, shelf)).preset?.name;

/**
 * { look, errors, from, uses, files: [{ file, name, defs, values, look, uses }] }. look is null
 * when there are mistakes. from: which file a setting comes from. uses: the files
 * they extend. shelf: { path: text } for `extends`.
 */
export function runCode(files, photo, shelf) {
  const uses = files.map(() => []);
  const list = files.map((f, i) => {
    const at = where(f.file, shelf, uses[i]), defs = compile(f.text, at).preset?.values ?? [];
    // A slider whose range or type has changed since goes back to its default.
    return { ...at, text: f.text, values: Object.fromEntries(defs.filter((d) => Object.hasOwn(f.values ?? {}, d.key) && fits(d, f.values[d.key])).map((d) => [d.key, f.values[d.key]])) };
  });
  const r = apply(list, { photo });
  // Two files can extend the same broken one: say it once.
  const errors = [...new Map(r.errors.map((e) => [JSON.stringify(e), e])).values()];
  return {
    look: r.look && cleanLook(r.look), errors, from: r.from, uses: [...new Set(uses.flat())],
    files: r.files.map((f, i) => ({ file: f.file, name: f.preset?.name ?? '', defs: f.preset?.values ?? [], values: list[i].values, look: f.look, uses: [...new Set(uses[i])] })),
  };
}

/** The files with one more applied: in place of the one with that path or name, else at the end. null when there is no room. */
export function applyFile(files, f, shelf) {
  const name = nameOf(f, shelf), same = (o) => o.file === f.file, twin = (o) => !!name && nameOf(o, shelf) === name;
  const at = files.findIndex(same) >= 0 ? files.findIndex(same) : files.findIndex(twin);
  const out = (at < 0 ? [...files, f] : files.map((o, i) => (i === at ? f : o))).filter((o) => o === f || !twin(o));
  return out.length > LIMITS.files ? null : out;
}

const points = (p) => JSON.stringify((p ?? LINE).map((q) => q.map((v) => Number(v.toFixed(4)))));

/**
 * The code after the sliders moved, or null when a file has mistakes. A setting
 * changes in the file it comes from. One that no file has goes in photo.yaml, else in the last.
 */
export function followSliders(code, adj, photo, shelf) {
  const want = cleanLook(adj);
  let { files } = code;
  for (let round = 0; round < 3; round++) { // a colour that gets a strength can bring its old hue back
    const r = runCode(files, photo, shelf);
    if (!r.look) return null;
    const own = files.findIndex((f) => f.file === UNTITLED), home = own < 0 ? files.length - 1 : own, changes = new Map();
    const change = (id) => { const i = r.from[id] ?? home; if (!changes.has(i)) changes.set(i, {}); return [changes.get(i), r.files[i].look]; };
    for (const { key } of SETTINGS) if (want[key] !== r.look[key]) change(key)[0][key] = want[key];
    for (const c of Object.values(CURVES)) {
      if (points(want.curves?.[c]) === points(r.look.curves?.[c])) continue;
      const [to, now] = change(`curves.${c}`);
      to.curves ??= Object.fromEntries(Object.values(CURVES).map((k) => [k, now.curves?.[k] ?? LINE]));
      to.curves[c] = want.curves?.[c] ?? LINE;
    }
    if (!changes.size) return { files, look: want };
    files = files.map((f, i) => (changes.has(i) ? { ...f, text: update(f.text, changes.get(i), { ...where(f.file, shelf), values: r.files[i].values, photo }) } : f));
    if (files.some((f) => f.text === null || f.text.length > MAX_TEXT)) return null;
  }
  return null;
}

/** A new file, with the name of its path. */
export const blank = (path) => `apiVersion: pandora/v1\nkind: Preset\nmetadata:\n  name: ${nameFor(path)}\nspec:\n  look:\n    contrast: 0\n`;
/** looks/Evening 2.yaml -> evening-2 */
export const nameFor = (path) => toName(path.split('/').at(-1).replace(/\.ya?ml$/i, ''));

/** Code for a look that was made with sliders or a preset. */
export const codeFor = (look, name = '') => (sameLook(look, NEUTRAL_LOOK) ? blank('') : write({ name, look: cleanLook(look) }));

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
  if (!size && /\b(width|height)\b/.test(text)) {
    const l = await loadImage(file, maxTex);
    l.bitmap.close();
    size = l.original;
  }
  return factsFrom(meta, format, size);
}

/** Edits copied to another photo: its code is worked out again for that photo. */
export async function refit(edits, file, shelf, maxTex) {
  const { code } = edits;
  if (!code || !sameLook(edits.adj, code.look)) return edits;
  const all = [...code.files.map((f) => f.text), ...Object.values(shelf)].join('\n'); // they may extend any of them
  const { look } = runCode(code.files, await factsOf(file, { text: all, maxTex }), shelf);
  return look ? { ...edits, adj: look, code: { ...code, look } } : edits;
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
