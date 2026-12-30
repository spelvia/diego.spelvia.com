// Masks: slider values that apply to a part of the photo.
//   { id, type: 'brush' | 'linear' | 'radial', on, invert, adj: { slider: value }, ...shape }
//   With process 2, adj can also have every other setting but the vignette, and curves.
//   and file, name when it comes from an Aureliano file on the photo, see code.js
//   linear: x0, y0 (full effect) to x1, y1 (none)
//   radial: cx, cy, rx, ry, turn (radians), feather (0..100)
//   brush:  strokes: [{ r, soft (0..100), erase, pts: [x, y, x, y, ...] }]
// Positions belong to the original photo, so masks stay on their subject when it
// is cropped, turned or straightened. The unit is the photo's long side.
//
// Masks are never changed in place: a new object is a changed mask. That lets
// the painted ones be cached by their strokes.

import { isStraight, mapPoint, unmapPoint } from './geometry.js';
import { cleanMaskLook } from './process2.js';

export const MAX_MASKS = 8, MORE_MASKS = 32; // with process 1, with process 2
export const mostMasks = (process) => (process === 2 ? MORE_MASKS : MAX_MASKS);
export const MASK_SIDE = 1024; // long side of a painted mask
const MAX_STROKES = 500, MAX_NUMBERS = 4000; // per brush mask, per stroke

export const MASK_SLIDERS = [
  ['exposure', 'Exposure'], ['contrast', 'Contrast'], ['highlights', 'Highlights'], ['shadows', 'Shadows'],
  ['whites', 'Whites'], ['blacks', 'Blacks'], ['temperature', 'Temperature'], ['tint', 'Tint'],
  ['saturation', 'Saturation'], ['texture', 'Texture'], ['clarity', 'Clarity'], ['dehaze', 'Dehaze'], ['sharpen', 'Sharpen'],
];
export const MASK_NAMES = { brush: 'Brush', linear: 'Linear', radial: 'Radial' };

export const noAdj = () => Object.fromEntries(MASK_SLIDERS.map(([k]) => [k, 0]));
export const isFlat = (m) => Object.entries(m.adj).every(([k, v]) => !v || k === 'process');
/** The values of a mask: those with a slider always, others when they do something. */
export const maskAdj = (v) => ({ ...noAdj(), ...cleanMaskLook(v) });
export const isFull = (m) => m.type === 'brush' && (m.strokes.length >= MAX_STROKES);
export const strokeFull = (s) => s.pts.length >= MAX_NUMBERS;

/** Between points on the stage and points on the photo. map: see sourceMap(). */
export function photoSpace(map, box, w, h) {
  const side = Math.max(w, h), unit = 1 / (box.s * side), straight = isStraight(map);
  const back = (x, y) => unmapPoint(map, x * side / w, y * side / h);
  const toStage = (x, y) => { const [u, v] = back(x, y); return [box.x + u * box.w, box.y + v * box.h]; };
  return {
    unit, straight, toStage,
    /** Photo units per CSS pixel at a point of the photo; tilted, that differs. */
    unitAt(x, y) {
      if (straight) return unit;
      const e = 1e-3, a = toStage(x, y), b = toStage(x + e, y), c = toStage(x, y + e);
      return e / Math.sqrt(Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) || 1e-9);
    },
    fromStage(x, y) {
      const p = mapPoint(map, (x - box.x) / box.w, (y - box.y) / box.h);
      return [p[0] * w / side, p[1] * h / side];
    },
    /** A line through (x, y) along (dx, dy), right across the photo. */
    across(x, y, dx, dy) {
      const k = 1 / (Math.hypot(dx, dy) || 1), n = straight ? 1 : 60, out = [];
      for (let i = 0; i <= n; i++) {
        const t = (i / n * 2 - 1) * (straight ? 4 : 1.5) * k, p = [x + dx * t, y + dy * t];
        if (straight || back(...p)[2] > 0.05) out.push(toStage(...p));
      }
      return out;
    },
  };
}

/** A new mask in the middle of what is on screen. */
export function newMask(type, space, view) {
  const m = { id: crypto.randomUUID(), type, on: true, invert: false, adj: noAdj() };
  const at = (u, v) => space.fromStage(view.x + view.w * u, view.y + view.h * v);
  if (type === 'linear') { const [x0, y0] = at(0.5, 0.2), [x1, y1] = at(0.5, 0.6); return { ...m, x0, y0, x1, y1 }; }
  if (type === 'radial') {
    const [cx, cy] = at(0.5, 0.5), [ex, ey] = at(0.75, 0.5), rx = Math.hypot(ex - cx, ey - cy);
    return { ...m, cx, cy, rx, ry: Math.min(rx, view.h * 0.3 * space.unit), turn: Math.atan2(ey - cy, ex - cx), feather: 50 };
  }
  return { ...m, strokes: [] };
}

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Strength (0..1) of a linear or radial mask at a point: the same sums as the shader. */
export function strength(m, x, y) {
  let k;
  if (m.type === 'linear') {
    const dx = m.x1 - m.x0, dy = m.y1 - m.y0;
    k = 1 - smooth(0, 1, ((x - m.x0) * dx + (y - m.y0) * dy) / Math.max(dx * dx + dy * dy, 1e-8));
  } else {
    const c = Math.cos(m.turn), s = Math.sin(m.turn), dx = x - m.cx, dy = y - m.cy;
    k = 1 - smooth(1 - m.feather / 100, 1.002, Math.hypot((c * dx + s * dy) / m.rx, (c * dy - s * dx) / m.ry));
  }
  return m.invert ? 1 - k : k;
}

// ---- painted masks ----------------------------------------------------------

/** Paint points from number `from` on into cover, keeping the strongest value. */
function cover(out, w, h, stroke, from) {
  const S = Math.max(w, h), r = Math.max(0.7, stroke.r * S), inner = Math.min(r * (1 - stroke.soft / 100), r - 0.7), p = stroke.pts;
  for (let i = Math.max(0, from - 2); i < p.length; i += 2) {
    // A segment to the next point; the last point alone is a dot.
    const last = i + 3 >= p.length;
    if (last && p.length > 2) break;
    const ax = p[i] * S, ay = p[i + 1] * S, bx = last ? ax : p[i + 2] * S, by = last ? ay : p[i + 3] * S;
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r)), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - ax, py = y + 0.5 - ay, t = len ? Math.min(1, Math.max(0, (px * dx + py * dy) / len)) : 0;
      const ex = px - t * dx, ey = py - t * dy, d = ex * ex + ey * ey;
      if (d >= r * r) continue;
      const v = 255 * (1 - smooth(inner, r, Math.sqrt(d))), k = y * w + x;
      if (v > out[k]) out[k] = v;
    }
  }
}

function blend(out, c, erase) {
  if (erase) { for (let i = 0; i < c.length; i++) if (c[i]) out[i] = out[i] * (255 - c[i]) / 255; }
  else for (let i = 0; i < c.length; i++) if (c[i]) out[i] = out[i] + c[i] * (255 - out[i]) / 255;
}

const painted = new WeakMap(); // strokes -> { w, h, data }
// While painting, only the last stroke grows. Keep what lies under it, and the
// part of it already painted.
let live = null;

/** The brush mask as bytes, w×h. aspect: photo width / height. */
export function paint(strokes, aspect) {
  const hit = painted.get(strokes);
  if (hit) return hit;
  const w = Math.max(1, Math.round(MASK_SIDE * Math.min(1, aspect))), h = Math.max(1, Math.round(MASK_SIDE * Math.min(1, 1 / aspect)));
  const last = strokes.at(-1), under = strokes.slice(0, -1);
  let data = new Uint8ClampedArray(w * h);
  if (last) {
    const known = live && live.w === w && live.h === h && live.under.every((s, i) => s === under[i]);
    if (known && under.length === live.under.length + 1 && under.at(-1) === live.stroke) {
      // The previous stroke is finished: it becomes part of what lies under.
      blend(live.base, live.cover, live.stroke.erase);
      live = { w, h, under, base: live.base, stroke: null, cover: null };
    } else if (!known || under.length !== live.under.length) {
      const base = new Uint8ClampedArray(w * h);
      const c = new Uint8ClampedArray(w * h);
      for (const s of under) { c.fill(0); cover(c, w, h, s, 0); blend(base, c, s.erase); }
      live = { w, h, under, base, stroke: null, cover: null };
    }
    const was = live.stroke, grown = was && was.r === last.r && was.soft === last.soft && was.pts.length <= last.pts.length && was.pts.every((v, i) => v === last.pts[i]);
    if (!grown) live.cover = new Uint8ClampedArray(w * h);
    cover(live.cover, w, h, last, grown ? was.pts.length : 0);
    live.stroke = last;
    data = live.base.slice();
    blend(data, live.cover, last.erase);
  }
  const made = { w, h, data: new Uint8Array(data.buffer) };
  painted.set(strokes, made);
  return made;
}

// ---- checking ---------------------------------------------------------------

const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

/** Turn anything (saved state) into valid masks. */
export function cleanMasks(list) {
  if (!Array.isArray(list)) return [];
  const out = [], ids = new Set();
  for (const v of list.slice(0, MORE_MASKS)) {
    if (!v || !Object.hasOwn(MASK_NAMES, v.type)) continue;
    const id = typeof v.id === 'string' && v.id && !ids.has(v.id) ? v.id.slice(0, 40) : crypto.randomUUID();
    const m = { id, type: v.type, on: v.on !== false, invert: v.invert === true, adj: maskAdj(v.adj) };
    const read = (keys, lo, hi) => keys.every((k) => (m[k] = num(v[k], lo, hi)) !== null);
    if (v.type === 'linear') { if (!read(['x0', 'y0', 'x1', 'y1'], -4, 5)) continue; }
    else if (v.type === 'radial') { if (!read(['cx', 'cy'], -4, 5) || !read(['rx', 'ry'], 0.002, 8) || !read(['turn'], -7, 7) || !read(['feather'], 0, 100)) continue; }
    else m.strokes = (Array.isArray(v.strokes) ? v.strokes : []).slice(0, MAX_STROKES).map(cleanStroke).filter(Boolean);
    if (typeof v.file === 'string' && v.type !== 'brush') { m.file = v.file.slice(0, 100); m.name = String(v.name ?? '').slice(0, 40); }
    ids.add(id);
    out.push(m);
  }
  return out;
}

function cleanStroke(s) {
  const r = num(s?.r, 0.0002, 1), soft = num(s?.soft, 0, 100);
  if (r === null || soft === null || !Array.isArray(s.pts)) return null;
  const pts = s.pts.slice(0, MAX_NUMBERS).map((v) => num(v, -4, 5));
  if (pts.length < 2 || pts.length % 2 || pts.includes(null)) return null;
  return { r, soft, erase: s.erase === true, pts };
}
