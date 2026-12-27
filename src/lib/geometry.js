// Rotation, flip and crop, kept as a small state object:
//   { rot: 0..3 quarter turns clockwise, fh, fv: flips applied after rotation,
//     angle: straightening in degrees clockwise, about the centre, applied last,
//     crop: {x, y, w, h} normalised to the rotated+flipped image's frame }
// With an angle, a crop is valid only while all of it is covered by the photo.
// The renderer samples the source through an affine map, so no pixels are
// copied until export.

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

/** Is every corner of the crop covered by the straightened photo? */
export function covered(crop, angle, ratio) {
  const E = 1e-6;
  return [[0, 0], [1, 0], [0, 1], [1, 1]].every(([i, j]) => {
    const u = crop.x + i * crop.w, v = crop.y + j * crop.h, [x, y] = unturn(u, v, angle, ratio);
    return [u, v, x, y].every((n) => n >= -E && n <= 1 + E);
  });
}

// The largest t in 0..1 that passes, for tests that pass from 0 up to some point.
function furthest(ok) {
  if (ok(1)) return 1;
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const t = (lo + hi) / 2; if (ok(t)) lo = t; else hi = t; }
  return lo;
}

/** Shrink a crop around its centre, keeping its shape, until it is covered. */
export function fitCrop(crop, angle, ratio) {
  const about = (cx, cy) => (t) => ({ x: cx - crop.w * t / 2, y: cy - crop.h * t / 2, w: crop.w * t, h: crop.h * t });
  const cx = crop.x + crop.w / 2, cy = crop.y + crop.h / 2;
  // A centre outside the photo cannot work: use the middle of the photo.
  const at = covered(about(cx, cy)(0.05), angle, ratio) ? about(cx, cy) : about(0.5, 0.5);
  const t = furthest((t) => covered(at(t), angle, ratio));
  return t === 1 && cx === at(1).x + crop.w / 2 ? { ...crop } : at(t);
}

/** Move a covered crop toward another one, as far as it stays covered. */
export function limitCrop(from, to, angle, ratio) {
  const at = (t) => Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, from[k] + (to[k] - from[k]) * t]));
  const t = furthest((t) => covered(at(t), angle, ratio));
  return t === 1 ? to : at(t);
}

/**
 * Affine map from output UV (0..1, y down) to source UV, as origin + axes.
 * size: the source's { w, h }, needed when there is an angle.
 */
export function sourceMap(g, crop = g.crop, size = null) {
  const ratio = size ? frameRatio(g, size.w, size.h) : 1;
  const at = (px, py) => orientedToSource(...unturn(crop.x + px * crop.w, crop.y + py * crop.h, g.angle, ratio), g);
  const o = at(0, 0), x = at(1, 0), y = at(0, 1);
  return { origin: o, ax: [x[0] - o[0], x[1] - o[1]], ay: [y[0] - o[0], y[1] - o[1]] };
}

export function orientedSize(g, w, h) {
  return g.rot % 2 ? { w: h, h: w } : { w, h };
}

/** The map for a part (x, y, w, h: 0..1) of what `m` covers. */
export const partMap = (m, p) => ({
  origin: [0, 1].map((i) => m.origin[i] + m.ax[i] * p.x + m.ay[i] * p.y), ax: m.ax.map((v) => v * p.w), ay: m.ay.map((v) => v * p.h),
});
export function outputSize(g, w, h, crop = g.crop) {
  const o = orientedSize(g, w, h);
  return { w: Math.max(1, Math.round(o.w * crop.w)), h: Math.max(1, Math.round(o.h * crop.h)) };
}

export function rotateCW(g) {
  const c = g.crop;
  // Rotating a flipped image: R∘Fh = Fv∘R, so the flips swap.
  return { ...g, rot: (g.rot + 1) % 4, fh: g.fv, fv: g.fh, crop: { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w } };
}

export function rotateCCW(g) {
  return rotateCW(rotateCW(rotateCW(g)));
}

export function flipH(g) {
  const c = g.crop;
  return { ...g, fh: !g.fh, angle: -g.angle || 0, crop: { ...c, x: 1 - c.x - c.w } };
}

export function flipV(g) {
  const c = g.crop;
  return { ...g, fv: !g.fv, angle: -g.angle || 0, crop: { ...c, y: 1 - c.y - c.h } };
}

export const freshGeo = () => ({ rot: 0, fh: false, fv: false, angle: 0, crop: { ...FULL } });

/** Turn anything (saved state) into valid geometry. */
export function cleanGeo(v) {
  const g = freshGeo();
  if (!v || typeof v !== 'object') return g;
  if ([0, 1, 2, 3].includes(v.rot)) g.rot = v.rot;
  if (Number.isFinite(v.angle)) g.angle = Math.min(MAX_ANGLE, Math.max(-MAX_ANGLE, v.angle));
  g.fh = v.fh === true;
  g.fv = v.fv === true;
  const c = v.crop, ok = c && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(c[k]));
  if (ok && c.x >= 0 && c.y >= 0 && c.w > 0 && c.h > 0 && c.x + c.w <= 1 + 1e-6 && c.y + c.h <= 1 + 1e-6) {
    g.crop = { x: c.x, y: c.y, w: c.w, h: c.h };
  }
  return g;
}

/** Edits made on another photo, or an older version, may leave the crop outside this turned one. */
export const readyGeo = (geo, w, h) => (geo.angle ? { ...geo, crop: fitCrop(geo.crop, geo.angle, frameRatio(geo, w, h)) } : geo);
