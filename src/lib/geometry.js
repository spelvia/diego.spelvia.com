// Rotation, flip and crop, kept as a small state object:
//   { rot: 0..3 quarter turns clockwise, fh, fv: flips applied after rotation,
//     crop: {x, y, w, h} normalised to the rotated+flipped image }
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

/** Affine map from output UV (0..1, y down) to source UV, as origin + axes. */
export function sourceMap(g, crop = g.crop) {
  const at = (px, py) => orientedToSource(crop.x + px * crop.w, crop.y + py * crop.h, g);
  const o = at(0, 0), x = at(1, 0), y = at(0, 1);
  return { origin: o, ax: [x[0] - o[0], x[1] - o[1]], ay: [y[0] - o[0], y[1] - o[1]] };
}

export function orientedSize(g, w, h) {
  return g.rot % 2 ? { w: h, h: w } : { w, h };
}

export function outputSize(g, w, h, crop = g.crop) {
  const o = orientedSize(g, w, h);
  return { w: Math.max(1, Math.round(o.w * crop.w)), h: Math.max(1, Math.round(o.h * crop.h)) };
}

export function rotateCW(g) {
  const c = g.crop;
  // Rotating a flipped image: R∘Fh = Fv∘R, so the flips swap.
  return { rot: (g.rot + 1) % 4, fh: g.fv, fv: g.fh, crop: { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w } };
}

export function rotateCCW(g) {
  return rotateCW(rotateCW(rotateCW(g)));
}

export function flipH(g) {
  const c = g.crop;
  return { ...g, fh: !g.fh, crop: { ...c, x: 1 - c.x - c.w } };
}

export function flipV(g) {
  const c = g.crop;
  return { ...g, fv: !g.fv, crop: { ...c, y: 1 - c.y - c.h } };
}

export const freshGeo = () => ({ rot: 0, fh: false, fv: false, crop: { ...FULL } });

/** Turn anything (saved state) into valid geometry. */
export function cleanGeo(v) {
  const g = freshGeo();
  if (!v || typeof v !== 'object') return g;
  if ([0, 1, 2, 3].includes(v.rot)) g.rot = v.rot;
  g.fh = v.fh === true;
  g.fv = v.fv === true;
  const c = v.crop, ok = c && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(c[k]));
  if (ok && c.x >= 0 && c.y >= 0 && c.w > 0 && c.h > 0 && c.x + c.w <= 1 + 1e-6 && c.y + c.h <= 1 + 1e-6) {
    g.crop = { x: c.x, y: c.y, w: c.w, h: c.h };
  }
  return g;
}
