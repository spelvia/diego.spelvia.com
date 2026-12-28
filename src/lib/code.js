// IDE mode: the Pandora file behind a photo's look. The language and its engine
// are the package pandorabox; this is the glue between it and the editor.
//
// code: { file, text, values, look, known } or null. values: what the file's own
// sliders are set to. look: the settings when text and sliders last agreed. While
// the text has mistakes the photo keeps that look. known: marks of the saved
// texts of this file that the photo has had, so a newer one is not replaced unasked.
import { LIMITS, compile, resolvePath, update, write } from 'pandorabox';
import { NEUTRAL_LOOK, cleanLook, sameLook } from './presets.js';
import { readMetadata } from './metadata.js';
import { identify, loadImage } from './image.js';

export const UNTITLED = 'photo.yaml';
export const MAX_TEXT = LIMITS.fileSize;
const MAX_FILES = 100;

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
  if (typeof c?.text !== 'string' || c.text.length > MAX_TEXT) return null;
  return { file: cleanPath(c.file) ?? UNTITLED, text: c.text, values: cleanValues(c.values), look: cleanLook(c.look),
    known: (Array.isArray(c.known) ? c.known : []).slice(0, 4).filter((n) => Number.isInteger(n) && n >= 0 && n < 2 ** 32) };
}

const fits = (d, v) => (d.type === 'number' ? Number.isFinite(v) && v >= d.min && v <= d.max : d.type === 'yes/no' ? typeof v === 'boolean' : typeof v === 'string' && (!d.options || d.options.includes(v)));

const where = (code, shelf, uses = []) => ({ file: code.file, load: (p) => { uses.push(p); return Object.hasOwn(shelf, p) ? shelf[p] : null; } });

/** { look, errors, defs, values, uses }: look is null when there are mistakes. uses: the files it extends. shelf: { path: text } for `extends`. */
export function runCode(code, photo, shelf) {
  const uses = [], { preset, errors } = compile(code.text, where(code, shelf, uses));
  if (!preset) return { look: null, errors, defs: [], values: {}, uses };
  // A slider whose range or type has changed since goes back to its default.
  const values = Object.fromEntries(preset.values.filter((d) => Object.hasOwn(code.values, d.key) && fits(d, code.values[d.key])).map((d) => [d.key, code.values[d.key]]));
  const r = preset.render({ values, photo });
  return { look: r.look && cleanLook(r.look), errors: r.errors, defs: preset.values, values, uses };
}

/** The code after the sliders moved, or null when the text has mistakes. */
export function followSliders(code, adj, photo, shelf) {
  const { look, values } = runCode(code, photo, shelf);
  if (!look) return null;
  const changes = Object.fromEntries(Object.entries(cleanLook(adj)).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(look[k])));
  const text = update(code.text, changes, { ...where(code, shelf), values, photo });
  return text === null || text.length > MAX_TEXT ? null : { ...code, text, look: cleanLook(adj) };
}

/** Code for a look that was made with sliders or a preset. */
export const codeFor = (look, name = '') => (sameLook(look, NEUTRAL_LOOK)
  ? 'pandora: 1\nname: My look\n\nlook:\n  contrast: 0\n' : write({ name, look: cleanLook(look) }));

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
  const all = [code.text, ...Object.values(shelf)].join('\n'); // it may extend any of them
  const { look } = runCode(code, await factsOf(file, { text: all, maxTex }), shelf);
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
