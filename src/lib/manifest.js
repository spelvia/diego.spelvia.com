// A manifest (kind: Edit) holds everything done to one photo, so that the same
// picture can be made again: here, or in a terminal with `pandorabox reproduce`.
// The engine writes and reads the file; this is the way to and from the app's edits.
import { LIMITS, readManifest, writeManifest } from '../engine/index.js';
import { toMask, toShape } from './code.js';
import { geometryOf, isWarped, outputSize, readyGeo, scaleOf, scaleWith, toGeo } from './geometry.js';
import { cleanSpots } from './heal.js';
import { sniff } from './image.js';
import { MASK_NAMES, MASK_SIDE, cleanMasks, maskAdj } from './masks.js';
import { developOf } from './library.js';
import { pipelineOf } from './opening.js';
import { cleanLook } from './presets.js';

export const isManifest = (text) => /^kind:\s*['"]?Edit\b/m.test(text);
export const MAX_MANIFEST = LIMITS.manifestSize;

const hex = (b) => [...new Uint8Array(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
export const sha256 = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes));
const KEEP = { strip: 'nothing', noloc: 'no-location', all: 'all' };
const SPOT = 'the healed spots', BRUSH = 'the brush masks', CROP = 'the crop, turning and lens fixes';

const list = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]);
/** From parts of the long side to % of width and height; and back. */
const places = (w, h) => { const S = Math.max(w, h); return { to: (x, y) => [x * S / w * 100, y * S / h * 100], from: ([x, y]) => [x / 100 * w / S, y / 100 * h / S] }; };

/** Whether a geometry does anything. */
const lies = (g) => !!(g.rot || g.fh || g.fv || g.angle || isWarped(g) || Object.values(g.lens).some(Boolean) || g.crop.x > 0 || g.crop.y > 0 || g.crop.w < 1 || g.crop.h < 1);

/**
 * The edits of a photo as the text of a manifest: { text, left }. left: what it does
 * not hold, or what is different, as sentences. Throws an Error that says what to do.
 * photo: { name, bytes, format, w, h, wide, facts }: the original, wide: more colours than sRGB.
 * settings: { format, quality 0..1, scale, metaMode, colours }; file: the name for the picture.
 */
export async function manifestOf({ adj, develop, geo, masks, spots, code }, photo, settings, file) {
  const process = adj.process === 2 ? 2 : 1, on = masks.filter((m) => m.on), left = [], { w, h } = photo, at = places(w, h);
  const scale = scaleWith({ geo, code }, settings.scale, w, h), smaller = scale < 1, moved = lies(geo) || smaller;
  if (process === 1) {
    const need = [spots.length && SPOT, on.some((m) => m.type === 'brush') && BRUSH, moved && (lies(geo) ? CROP : 'the smaller size')].filter(Boolean);
    if (need.length) throw new Error(`A manifest can hold ${list(need)} only with the new processing. Press "Use the new processing" at the bottom of Edit first.`);
  }
  if (masks.length > on.length) left.push(masks.length - on.length === 1 ? 'The mask that is turned off is not in it.' : 'The masks that are turned off are not in it.');
  const deep = settings.format === 'tiff', format = deep || settings.format === 'png' ? 'png' : 'jpeg';
  if (deep) left.push(process === 2 ? 'It asks for a 16-bit PNG, as Pandorabox makes no TIFF.' : 'It asks for a PNG, as Pandorabox makes no TIFF.');
  if (settings.format === 'webp') left.push('It asks for a JPEG, as Pandorabox makes no WebP.');
  const raw = sniff(new Uint8Array(photo.bytes)) === 'raw'; // also when only the JPEG in it could be opened here
  if (!raw && !['jpeg', 'png'].includes(photo.format)) left.push('Pandorabox cannot open this kind of photo yet, so for now only this app can use it.');
  const count = {}, nameOf = (m) => m.name || (count[m.type] = (count[m.type] ?? 0) + 1, count[m.type] > 1 ? `${MASK_NAMES[m.type]} ${count[m.type]}` : MASK_NAMES[m.type]);
  const pathOf = (pts) => { const out = []; for (let i = 0; i < pts.length; i += 2) out.push(...at.to(pts[i], pts[i + 1])); return out; };
  const shapeOf = (m) => (m.type === 'brush' ? { type: 'brush', invert: m.invert, strokes: m.strokes.map((s) => ({ size: s.r * 100, soft: s.soft, erase: s.erase, path: pathOf(s.pts) })) } : toShape(m, { width: w, height: h }));
  const full = outputSize(readyGeo(geo, w, h), w, h);
  const { text, errors } = writeManifest({
    name: photo.name.replace(/\.[^.]*$/, ''), process, ...(raw && process === 2 && develop === 2 && { develop }),
    photo: { file: photo.name, sha256: await sha256(photo.bytes), width: w, height: h, facts: photo.facts },
    files: await Promise.all((code?.files ?? []).map(async (f) => ({ file: f.file, sha256: await sha256(new TextEncoder().encode(f.text)) }))),
    heal: spots.map((s) => ({ at: at.to(s.x, s.y), size: s.r * 100, from: at.to(s.sx, s.sy), method: s.clone ? 'clone' : 'heal' })),
    geometry: moved ? { ...geometryOf(geo), ...(smaller && { longSide: Math.max(1, Math.round(Math.max(full.w, full.h) * scale)) }) } : {},
    look: { ...cleanLook(adj), process },
    masks: on.map((m) => ({ name: nameOf(m), shape: shapeOf(m), look: maskAdj(m.adj) })),
    output: { file: `${file}.${format === 'png' ? 'png' : 'jpg'}`, format, quality: Math.round(settings.quality * 100), colours: process === 2 && photo.wide && settings.colours !== 'srgb' ? 'p3' : 'srgb', bits: deep && process === 2 ? 16 : 8, keep: KEEP[settings.metaMode] ?? 'nothing' },
  });
  if (!text) throw new Error(`The manifest could not be written. ${errors[0]?.message ?? ''}`.trim());
  return { text, left };
}

/**
 * The same to store in the picture itself. That needs the photo's own details as little
 * as the picture does: without its metadata, the exposure stays out too.
 * loaded: see loadImage(); file: the original.
 */
export async function manifestFor(file, name, { bitmap, original, format }, facts, edits, settings, stem) {
  const photo = { name: name || 'photo', bytes: await file.arrayBuffer(), format, w: original.w, h: original.h, wide: (bitmap.space ?? 'srgb') !== 'srgb', facts: settings.metaMode === 'strip' ? {} : facts };
  try { return await manifestOf(edits, photo, settings, stem); } catch (e) { throw new Error(`Not exported, because its manifest cannot be stored: ${e.message} Or turn off "${STORE}".`); }
}
export const STORE = 'Store the manifest in the photo';

/** About how many pixels the brushes of a photo look at, see paint(). strokes: [{ r, pts }]. */
function work(strokes) {
  let sum = 0;
  for (const { r, pts } of strokes) for (let i = 0; i < pts.length; i += 2) {
    const j = Math.min(i + 2, pts.length - 2), along = (a, b) => Math.max(0, Math.min(1, Math.max(a, b) + r) - Math.max(0, Math.min(a, b) - r)) * MASK_SIDE + 1;
    sum += along(pts[i], pts[j]) * along(pts[i + 1], pts[j + 1]);
  }
  return sum;
}
const MOST_WORK = 2e9; // seconds, where a file made to do harm would freeze the page

const where = (e) => (e.line ? `${e.file}, line ${e.line}: ` : '');
/**
 * The text of a manifest -> { photo: { file, sha256 }, edits(w, h), settings(w, h) }, or for the picture of a
 * pipeline { photo, develop, pipeline }: its files, see pipelineOf(). It and edits() throw an Error with what is wrong.
 */
export function openManifest(text, file) {
  if (text.length > MAX_MANIFEST) throw new Error(`${file} is too large for a manifest.`);
  const { manifest: m, errors } = readManifest(text, { file });
  if (!m) throw new Error(`${where(errors[0])}${errors[0].message}`);
  // One look and one crop on top of each other is all that sliders have: not what a pipeline did.
  if (m.jobs?.length) return { photo: m.photo, develop: m.develop === 2 ? 2 : 1, pipeline: pipelineOf(m, file) };
  const g = m.geometry, geo = toGeo(g);
  return {
    photo: m.photo,
    /** For a photo of this size, the one it was made for. */
    edits(w, h) {
      const at = places(w, h), size = { width: w, height: h };
      const pts = (path) => { const out = []; for (let i = 0; i < path.length; i += 2) out.push(...at.from([path[i], path[i + 1]])); return out; };
      const masks = m.masks.map(({ name, shape, look }) => {
        const id = crypto.randomUUID();
        if (shape.type !== 'brush') { const { file: _, name: __, ...mask } = toMask({ name, shape, look }, '', size); return { ...mask, id }; }
        return { id, type: 'brush', on: true, invert: shape.invert, adj: maskAdj(look), strokes: shape.strokes.map((s) => ({ r: s.size / 100, soft: s.soft, erase: s.erase, pts: pts(s.path) })) };
      });
      if (work(masks.flatMap((o) => o.strokes ?? [])) > MOST_WORK) throw new Error(`The brushes in ${file} have too many big strokes for this app.`);
      const spots = m.heal.map((s) => { const [x, y] = at.from(s.at), [sx, sy] = at.from(s.from); return { x, y, r: s.size / 100, sx, sy, clone: s.method === 'clone' }; });
      return { adj: cleanLook({ ...m.look, process: m.process }), develop: developOf({ adj: { process: m.process }, develop: m.develop }), geo, masks: cleanMasks(masks), spots: cleanSpots(spots) };
    },
    /** How the picture is saved. */
    settings(w, h) {
      const o = m.output;
      return {
        format: o.bits === 16 ? 'tiff' : o.format, quality: o.format === 'jpeg' ? o.quality : null, scale: scaleOf(geo, g.longSide, w, h),
        colours: o.colours === 'srgb' ? 'srgb' : 'photo', metaMode: Object.keys(KEEP).find((k) => KEEP[k] === o.keep) ?? 'strip',
      };
    },
  };
}
