// Spot removal: { id, x, y, r, sx, sy, clone }. A circle at (x, y) is covered by
// the one at (sx, sy). Positions belong to the original photo and the unit is
// its long side, as for masks. Lists are replaced, never changed in place.
//
// Healing copies the source's texture and adds a smooth correction, so that it
// meets the surroundings of the spot without an edge. The correction is the
// harmonic function in the circle that equals the difference on its rim.

export const MAX_SPOTS = 100;
export const NO_SPOTS = Object.freeze([]);
const R_MIN = 0.001, R_MAX = 0.15;

// Slider value (1..100) <-> radius: fine steps for small spots.
export const radiusOf = (size) => 0.002 + (size / 100) ** 2 * 0.1;
export const sizeOf = (r) => Math.min(100, Math.max(1, Math.round(Math.sqrt(Math.max(0, r - 0.002) / 0.1) * 100)));

/** The window of pixels a spot changes or looks at, inside a w×h photo; null if it is too small to matter. */
export function windowOf(s, w, h) {
  const S = Math.max(w, h), r = s.r * S, cx = s.x * S, cy = s.y * S, out = Math.max(r * 1.25, r + 1.5) + 1;
  const x = Math.max(0, Math.floor(cx - out)), y = Math.max(0, Math.floor(cy - out));
  const x1 = Math.min(w, Math.ceil(cx + out)), y1 = Math.min(h, Math.ceil(cy + out));
  if (r < 0.7 || x1 <= x || y1 <= y) return null;
  // Whole pixels, so the copy stays as sharp as the original.
  return { x, y, w: x1 - x, h: y1 - y, cx: cx - x, cy: cy - y, r, dx: Math.round((s.sx - s.x) * S), dy: Math.round((s.sy - s.y) * S) };
}

/** Cover a spot. dst, src: RGB floats of the window and of the same window at the source. Changes dst. */
export function heal(dst, src, win, clone = false) {
  const { w, h, cx, cy, r } = win, BINS = 48, K = clone ? 0 : r < 6 ? 2 : 6, far = Math.max(1.25, 1 + 1.5 / r);
  const coef = new Float64Array((K + 1) * 6); // per k: cos r, g, b, sin r, g, b
  if (!clone) {
    const sum = new Float64Array(BINS * 3), n = new Uint32Array(BINS);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x + 0.5 - cx, py = y + 0.5 - cy, d = Math.hypot(px, py) / r;
      if (d < 0.97 || d > far) continue;
      const b = Math.min(BINS - 1, Math.floor((Math.atan2(py, px) / (2 * Math.PI) + 0.5) * BINS)), i = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) sum[b * 3 + c] += dst[i + c] - src[i + c];
      n[b]++;
    }
    const filled = [];
    for (let b = 0; b < BINS; b++) if (n[b]) filled.push(b);
    for (let b = 0; b < BINS && filled.length; b++) {
      // Directions without pixels (small spots, the photo's edge) come from their neighbours.
      let a = b, z = b;
      while (!n[(a + BINS) % BINS]) a--;
      while (!n[z % BINS]) z++;
      const A = (a + BINS) % BINS, Z = z % BINS, t = z === a ? 0 : (b - a) / (z - a), angle = ((b + 0.5) / BINS - 0.5) * 2 * Math.PI;
      for (let c = 0; c < 3; c++) {
        const v = sum[A * 3 + c] / n[A] * (1 - t) + sum[Z * 3 + c] / n[Z] * t;
        for (let k = 0; k <= K; k++) {
          coef[k * 6 + c] += v * Math.cos(k * angle) * (k ? 2 : 1) / BINS;
          coef[k * 6 + 3 + c] += v * Math.sin(k * angle) * (k ? 2 : 1) / BINS;
        }
      }
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = (x + 0.5 - cx) / r, py = (y + 0.5 - cy) / r, d = Math.hypot(px, py);
    if (d >= 1) continue;
    const t = Math.min(1, (1 - d) / 0.25), mix = t * t * (3 - 2 * t), i = (y * w + x) * 3;
    let fix0 = coef[0], fix1 = coef[1], fix2 = coef[2], re = 1, im = 0; // (px + i py)^k
    for (let k = 1; k <= K; k++) {
      const q = re * px - im * py; im = re * py + im * px; re = q;
      fix0 += re * coef[k * 6] + im * coef[k * 6 + 3]; fix1 += re * coef[k * 6 + 1] + im * coef[k * 6 + 4]; fix2 += re * coef[k * 6 + 2] + im * coef[k * 6 + 5];
    }
    dst[i] += (Math.min(1, Math.max(0, src[i] + fix0)) - dst[i]) * mix;
    dst[i + 1] += (Math.min(1, Math.max(0, src[i + 1] + fix1)) - dst[i + 1]) * mix;
    dst[i + 2] += (Math.min(1, Math.max(0, src[i + 2] + fix2)) - dst[i + 2]) * mix;
  }
}

/**
 * Pick a source for a spot. rgb: w×h pixels around it, cx, cy, r: the spot in it.
 * ok(x, y): may the source's centre be there? Returns its offset [dx, dy] or null.
 */
export function findSource(rgb, w, h, cx, cy, r, ok = () => true) {
  // Points on and inside the circle, the same for every candidate.
  const rim = [], inner = [];
  for (let k = 0; k < 40; k++) for (const d of [1.08, 1.3]) rim.push([Math.cos(k * Math.PI / 20) * r * d, Math.sin(k * Math.PI / 20) * r * d]);
  for (let k = 0; k < 48; k++) { const a = k * 2.39996, d = r * Math.sqrt((k + 0.5) / 48); inner.push([Math.cos(a) * d, Math.sin(a) * d]); }
  const at = (x, y) => { const i = Math.floor(x), j = Math.floor(y); return i < 0 || j < 0 || i >= w || j >= h ? -1 : (j * w + i) * 3; };
  const spread = (x, y, pts) => { // how busy it is there
    let n = 0, s = 0, q = 0;
    for (const [a, b] of pts) { const i = at(x + a, y + b); if (i < 0) continue; const v = (rgb[i] + rgb[i + 1] + rgb[i + 2]) / 3; n++; s += v; q += v * v; }
    return n ? Math.sqrt(Math.max(0, q / n - (s / n) ** 2)) : 1;
  };
  const calm = spread(cx, cy, rim);
  let best = null, low = Infinity;
  for (const far of [2.3, 2.9, 3.6, 4.5, 5.6]) for (let k = 0; k < 24; k++) {
    const dx = Math.round(Math.cos(k * Math.PI / 12) * r * far), dy = Math.round(Math.sin(k * Math.PI / 12) * r * far), x = cx + dx, y = cy + dy;
    if (x - r < 0 || y - r < 0 || x + r > w || y + r > h || !ok(x, y)) continue;
    let n = 0, sum = 0;
    for (const [a, b] of rim) {
      const i = at(cx + a, cy + b), j = at(x + a, y + b);
      if (i < 0 || j < 0) continue;
      for (let c = 0; c < 3; c++) sum += (rgb[i + c] - rgb[j + c]) ** 2;
      n += 3;
    }
    if (!n) continue;
    // Alike around the rim, nothing standing out inside, and rather near than far.
    const score = Math.sqrt(sum / n) + Math.max(0, spread(x, y, inner) - calm) * 1.5 + far * 0.002;
    if (score < low) { low = score; best = [dx, dy]; }
  }
  return best;
}

/** Turn anything (saved state) into valid spots. */
export function cleanSpots(list) {
  if (!Array.isArray(list)) return [];
  const out = [], ids = new Set();
  for (const v of list.slice(0, MAX_SPOTS)) {
    if (!v || !['x', 'y', 'r', 'sx', 'sy'].every((k) => typeof v[k] === 'number' && Number.isFinite(v[k]))) continue;
    const at = (n) => Math.min(1, Math.max(0, n));
    const id = typeof v.id === 'string' && v.id && !ids.has(v.id) ? v.id.slice(0, 40) : crypto.randomUUID();
    ids.add(id);
    out.push({ id, x: at(v.x), y: at(v.y), r: Math.min(R_MAX, Math.max(R_MIN, v.r)), sx: at(v.sx), sy: at(v.sy), clone: v.clone === true });
  }
  return out;
}
