// Rotation, flip and crop, kept as a small state object:
//   { rot: 0..3 quarter turns clockwise, fh, fv: flips applied after rotation,
//     angle: straightening in degrees clockwise, about the centre, applied last,
//     crop: {x, y, w, h} normalised to the rotated+flipped image's frame,
//     tilt: {v, h} perspective: + widens the top, or the right side,
//     lens: {bend, corners, purple, green} faults of the lens, see LENS,
//     fill: keep the crop free of empty edges }
// The crop is kept as it was set. What is shown is readyGeo(): that crop, shrunk
// until the turned, tilted and bent photo covers all of it. So taking a
// correction back also brings the crop back.
// The renderer samples the source through one map, so no pixels are copied
// until export. Without tilt and bend that map is affine.

export const FULL = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });

/** Map a point in the oriented (rotated, flipped) image to source UV. */
function orientedToSource(u, v, g) {
  if (g.fh) u = 1 - u;
  if (g.fv) v = 1 - v;
  for (let i = 0; i < g.rot; i++) [u, v] = [v, 1 - u];
  return [u, v];
}

export const MAX_ANGLE = 45;

/** Undo the straightening: frame point -> oriented image point. ratio: frame w/h. */
function unturn(u, v, angle, ratio) {
  if (!angle) return [u, v];
  const a = angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const x = (u - 0.5) * ratio, y = v - 0.5;
  return [(c * x + s * y) / ratio + 0.5, c * y - s * x + 0.5];
}

/** Width/height of the oriented photo, from the source size. */
export const frameRatio = (g, w, h) => (g.rot % 2 ? h / w : w / h);

const LEAN = 0.4;  // perspective at 100; two of them must stay below 1
const BEND = 0.2;  // how far the corners move at 100
/** Sliders for faults of the lens: [key, label, min, max]. */
export const LENS = [['bend', 'Distortion'], ['corners', 'Dark corners'], ['purple', 'Purple fringes', 0, 100], ['green', 'Green fringes', 0, 100]];
export const isWarped = (g) => !!(g.tilt?.v || g.tilt?.h || g.lens?.bend);

/** For a photo of w×h: a test whether the photo covers all of a crop. */
export function coverage(g, w, h) {
  const E = 1e-6, inside = (p) => p.every((n) => n >= -E && n <= 1 + E), all = sourceMap(g, FULL, { w, h });
  // Straight edges are inside when their ends are; bent ones need a closer look.
  const n = g.lens?.bend ? 16 : 1, rim = Array.from({ length: n + 1 }, (_, i) => i / n).flatMap((t) => [[t, 0], [t, 1], [0, t], [1, t]]);
  return (crop) => inside([crop.x, crop.y, crop.x + crop.w, crop.y + crop.h])
    && (g.fill === false || rim.every(([i, j]) => inside(mapPoint(all, crop.x + i * crop.w, crop.y + j * crop.h))));
}

// The largest t in 0..1 that passes, for tests that pass from 0 up to some point.
function furthest(ok) {
  if (ok(1)) return 1;
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const t = (lo + hi) / 2; if (ok(t)) lo = t; else hi = t; }
  return lo;
}

/** Shrink a crop around its centre, keeping its shape, until it is covered. */
export function fitCrop(crop, covered) {
  const about = (cx, cy) => (t) => ({ x: cx - crop.w * t / 2, y: cy - crop.h * t / 2, w: crop.w * t, h: crop.h * t });
  const cx = crop.x + crop.w / 2, cy = crop.y + crop.h / 2;
  // A centre outside the photo cannot work: use the middle of the photo.
  const at = covered(about(cx, cy)(0.05)) ? about(cx, cy) : about(0.5, 0.5);
  const t = furthest((t) => covered(at(t)));
  return t === 1 && cx === at(1).x + crop.w / 2 ? { ...crop } : at(t);
}

/** Move a covered crop toward another one, as far as it stays covered. */
export function limitCrop(from, to, covered) {
  const at = (t) => Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, from[k] + (to[k] - from[k]) * t]));
  const t = furthest((t) => covered(at(t)));
  return t === 1 ? to : at(t);
}

/**
 * The map from output UV (0..1, y down) to source UV. A point (u, v) goes to
 * (origin + ax u + ay v) / (w0 + w1 u + w2 v), and is then moved along the line
 * through the middle by the lens correction. See mapPoint().
 * size: the source's { w, h }, needed when anything is turned, tilted or bent.
 */
export function sourceMap(g, crop = g.crop, size = null) {
  const ratio = size ? frameRatio(g, size.w, size.h) : 1, long = Math.max(1, ratio);
  const up = LEAN * (g.tilt?.v ?? 0) / 100, right = LEAN * (g.tilt?.h ?? 0) / 100;
  const at = (px, py) => {
    const [u, v] = unturn(crop.x + px * crop.w, crop.y + py * crop.h, g.angle, ratio), s = orientedToSource(u, v, g);
    if (!up && !right) return [...s, 1];
    // The long side runs from -1 to 1.
    const w = 1 - up * (v - 0.5) * 2 / long + right * (u - 0.5) * 2 * ratio / long;
    return [s[0] + (w - 1) / 2, s[1] + (w - 1) / 2, w];
  };
  const o = at(0, 0), x = at(1, 0), y = at(0, 1), diagonal = size ? Math.hypot(size.w, size.h) / 2 : 1;
  return {
    origin: [o[0], o[1]], ax: [x[0] - o[0], x[1] - o[1]], ay: [y[0] - o[0], y[1] - o[1]], w: [o[2], x[2] - o[2], y[2] - o[2]],
    bend: -BEND * (g.lens?.bend ?? 0) / 100, side: size ? [size.w / diagonal, size.h / diagonal] : [1, 1], // the corners are at distance 1
    edges: g.fill === false, lens: g.lens ?? null,
  };
}
export const isStraight = (m) => !m.w[1] && !m.w[2] && !m.bend;

/** Where (u, v) of the output is in the source. The shader does the same sums. */
export function mapPoint(m, u, v) {
  const w = m.w[0] + m.w[1] * u + m.w[2] * v, x = (m.origin[0] + m.ax[0] * u + m.ay[0] * v) / w, y = (m.origin[1] + m.ax[1] * u + m.ay[1] * v) / w;
  if (!m.bend) return [x, y];
  // Past the corners it stops growing, so the picture never folds over itself.
  const k = 1 + m.bend * Math.min(1, ((x - 0.5) * m.side[0]) ** 2 + ((y - 0.5) * m.side[1]) ** 2);
  return [0.5 + (x - 0.5) * k, 0.5 + (y - 0.5) * k];
}
/** The way back: [u, v, w]; w is above 0 unless the point is behind the viewer. */
export function unmapPoint(m, x, y) {
  if (m.bend) {
    const r = Math.hypot((x - 0.5) * m.side[0], (y - 0.5) * m.side[1]);
    let lo = 0, hi = r * 2;
    for (let i = 0; i < 50; i++) { const t = (lo + hi) / 2; if (t * (1 + m.bend * Math.min(1, t * t)) < r) lo = t; else hi = t; }
    if (r > 0) { x = 0.5 + (x - 0.5) * lo / r; y = 0.5 + (y - 0.5) * lo / r; }
  }
  const ax = [0, 1].map((i) => m.ax[i] - [x, y][i] * m.w[1]), ay = [0, 1].map((i) => m.ay[i] - [x, y][i] * m.w[2]);
  const a = x * m.w[0] - m.origin[0], b = y * m.w[0] - m.origin[1], det = ax[0] * ay[1] - ax[1] * ay[0];
  const u = (a * ay[1] - b * ay[0]) / det, v = (b * ax[0] - a * ax[1]) / det;
  return [u, v, m.w[0] + m.w[1] * u + m.w[2] * v];
}

export function orientedSize(g, w, h) {
  return g.rot % 2 ? { w: h, h: w } : { w, h };
}

/** The map for a part (x, y, w, h: 0..1) of what `m` covers. */
export const partMap = (m, p) => ({
  ...m, w: [m.w[0] + m.w[1] * p.x + m.w[2] * p.y, m.w[1] * p.w, m.w[2] * p.h],
  origin: [0, 1].map((i) => m.origin[i] + m.ax[i] * p.x + m.ay[i] * p.y), ax: m.ax.map((v) => v * p.w), ay: m.ay.map((v) => v * p.h),
});
export function outputSize(g, w, h, crop = g.crop) {
  const o = orientedSize(g, w, h);
  return { w: Math.max(1, Math.round(o.w * crop.w)), h: Math.max(1, Math.round(o.h * crop.h)) };
}

/** Whether every pixel of the picture can be one of the photo. */
const isExact = (g) => !g.angle && !isWarped(g);
/** For a file: the crop of a straight photo on whole pixels, or it would blur the photo a little. */
export function wholePixels(g, w, h) {
  if (!isExact(g)) return g;
  const o = orientedSize(g, w, h), size = outputSize(g, w, h), at = (v, all, len) => Math.min(Math.round(v * all), all - len) / all;
  return { ...g, crop: { x: at(g.crop.x, o.w, size.w), y: at(g.crop.y, o.h, size.h), w: size.w / o.w, h: size.h / o.h } };
}
/** The size of a file: as Aureliano counts, from the long side. */
export function smallerSize({ w, h }, scale) {
  if (!(scale < 1)) return { w, h };
  const long = Math.max(w, h), k = Math.max(1, Math.round(long * scale)) / long;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export function rotateCW(g) {
  const c = g.crop;
  // Rotating a flipped image: R∘Fh = Fv∘R, so the flips swap.
  return { ...g, rot: (g.rot + 1) % 4, fh: g.fv, fv: g.fh, tilt: { v: -g.tilt.h || 0, h: g.tilt.v }, crop: { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w } };
}

export function rotateCCW(g) {
  return rotateCW(rotateCW(rotateCW(g)));
}

export function flipH(g) {
  const c = g.crop;
  return { ...g, fh: !g.fh, angle: -g.angle || 0, tilt: { v: g.tilt.v, h: -g.tilt.h || 0 }, crop: { ...c, x: 1 - c.x - c.w } };
}

export function flipV(g) {
  const c = g.crop;
  return { ...g, fv: !g.fv, angle: -g.angle || 0, tilt: { v: -g.tilt.v || 0, h: g.tilt.h }, crop: { ...c, y: 1 - c.y - c.h } };
}

export const freshGeo = () => ({ rot: 0, fh: false, fv: false, angle: 0, crop: { ...FULL }, tilt: { v: 0, h: 0 }, lens: { bend: 0, corners: 0, purple: 0, green: 0 }, fill: true });

/** Turn anything (saved state) into valid geometry. */
export function cleanGeo(v) {
  const g = freshGeo();
  if (!v || typeof v !== 'object') return g;
  if ([0, 1, 2, 3].includes(v.rot)) g.rot = v.rot;
  if (Number.isFinite(v.angle)) g.angle = Math.min(MAX_ANGLE, Math.max(-MAX_ANGLE, v.angle));
  const num = (n, min = -100, max = 100) => (Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0);
  g.tilt = { v: num(v.tilt?.v), h: num(v.tilt?.h) };
  for (const [k, , min, max] of LENS) g.lens[k] = num(v.lens?.[k], min, max);
  g.fill = v.fill !== false;
  g.fh = v.fh === true;
  g.fv = v.fv === true;
  const c = v.crop, ok = c && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(c[k]));
  if (ok && c.x >= 0 && c.y >= 0 && c.w > 0 && c.h > 0 && c.x + c.w <= 1 + 1e-6 && c.y + c.h <= 1 + 1e-6) {
    g.crop = { x: c.x, y: c.y, w: c.w, h: c.h };
  }
  return g;
}

/** The geometry as shown: with the crop shrunk to what the photo, of w×h, covers. */
export const readyGeo = (geo, w, h) => (geo.fill !== false && (geo.angle || isWarped(geo)) ? { ...geo, crop: fitCrop(geo.crop, coverage(geo, w, h)) } : geo);

// ---- Aureliano files: the same with the names that the engine uses --------------------

const LENS_KEYS = { bend: 'lensDistortion', corners: 'lensDarkCorners', purple: 'lensPurpleFringes', green: 'lensGreenFringes' };
export function geometryOf(geo) {
  const { x, y, w, h } = geo.crop;
  return {
    turn: geo.rot * 90, flipHorizontal: geo.fh, flipVertical: geo.fv, straighten: geo.angle, perspectiveVertical: geo.tilt.v, perspectiveHorizontal: geo.tilt.h,
    crop: [x, y, x + w, y + h].map((v) => Math.min(100, v * 100)), emptyEdges: geo.fill === false,
    ...Object.fromEntries(Object.entries(LENS_KEYS).map(([k, name]) => [name, geo.lens[k]])),
  };
}
export function toGeo(g) {
  const c = g.crop ?? [0, 0, 100, 100];
  return cleanGeo({
    rot: (((g.turn ?? 0) / 90) % 4 + 4) % 4, fh: g.flipHorizontal, fv: g.flipVertical, angle: g.straighten ?? 0, tilt: { v: g.perspectiveVertical, h: g.perspectiveHorizontal },
    crop: { x: c[0] / 100, y: c[1] / 100, w: (c[2] - c[0]) / 100, h: (c[3] - c[1]) / 100 }, fill: g.emptyEdges !== true,
    lens: Object.fromEntries(Object.entries(LENS_KEYS).map(([k, name]) => [k, g[name]])),
  });
}
/** The part of the size, 0..1, that a longSide asks for, of a photo of w×h. */
export function scaleOf(geo, longSide, w, h) {
  const full = outputSize(readyGeo(geo, w, h), w, h), long = Math.max(full.w, full.h);
  return longSide > 0 && longSide < long ? longSide / long : 1;
}

const KNOWN = Object.keys(geometryOf(freshGeo()));
/** What files say about the geometry, from storage: only what it can be. */
export function cleanFlat(v) {
  const clean = v && typeof v === 'object' ? geometryOf(toGeo({ ...v, crop: Array.isArray(v.crop) ? v.crop : undefined })) : {};
  const out = Object.fromEntries(KNOWN.filter((k) => Object.hasOwn(clean, k) && Object.hasOwn(v, k)).map((k) => [k, clean[k]]));
  return v && Number.isFinite(v.longSide) && v.longSide > 0 ? { ...out, longSide: Math.min(65535, v.longSide) } : out;
}
const alike = (a, b) => (Array.isArray(a) && Array.isArray(b) ? a.every((v, i) => Math.abs(v - b[i]) < 1e-6) : a === b);
/**
 * The geometry of a photo after its files changed what they say from `was` to `now`.
 * Only those parts change: a crop by hand stays while another file is edited. What
 * no file says any more goes back, unless it was changed by hand since.
 */
export function followFlat(geo, was, now) {
  const own = geometryOf(geo), fresh = geometryOf(freshGeo()), before = cleanFlat(was), after = cleanFlat(now), out = { ...own };
  for (const k of KNOWN) {
    if (alike(before[k], after[k])) continue;
    if (Object.hasOwn(after, k)) out[k] = after[k];
    else if (alike(own[k], before[k])) out[k] = fresh[k];
  }
  return KNOWN.every((k) => alike(out[k], own[k])) ? geo : toGeo(out);
}
/** The part of the full size for a file: as chosen, and not above the longSide of the photo's files. */
export const scaleWith = ({ geo, code }, scale, w, h) => Math.min(scale, scaleOf(geo, code?.geometry?.longSide, w, h));
