// Tone curves. A curve is a list of [x, y] points in 0..1, sorted by x. A set
// is { rgb, r, g, b }; null means "no curves". Points are joined by a monotone
// cubic, so a curve never overshoots between two points.

export const CHANNELS = [['rgb', 'RGB'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']];
export const MAX_POINTS = 16;
export const MIN_GAP = 0.01;
export const LINE = () => [[0, 0], [1, 1]];
export const LUT_SIZE = 1024;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const isLine = (p) => p.length === 2 && p[0][0] === 0 && p[0][1] === 0 && p[1][0] === 1 && p[1][1] === 1;

/** Clean untrusted points: finite, clamped, sorted, spaced. Falls back to a line. */
export function cleanPoints(points) {
  if (!Array.isArray(points)) return LINE();
  const sorted = points
    .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(([x, y]) => [clamp01(x), clamp01(y)])
    .sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const p of sorted) if (!out.length || p[0] - out.at(-1)[0] >= MIN_GAP - 1e-9) out.push(p);
  return out.length >= 2 && out.length <= MAX_POINTS ? out : LINE();
}

/** Clean a set of curves; returns null when every curve is a straight line. */
export function cleanCurves(c) {
  if (!c || typeof c !== 'object') return null;
  const out = Object.fromEntries(CHANNELS.map(([k]) => [k, cleanPoints(c[k])]));
  return CHANNELS.every(([k]) => isLine(out[k])) ? null : out;
}

/** Returns f(x) for a point list (Fritsch–Carlson monotone cubic). */
export function interpolator(p) {
  const n = p.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0;
    while (x > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, u = 1 - t;
    return clamp01((1 + 2 * t) * u * u * p[i][1] + t * u * u * h * m[i] + t * t * (3 - 2 * t) * p[i + 1][1] - t * t * u * h * m[i + 1]);
  };
}

/** RGBA float table for the shader: the RGB curve first, then each channel's own. */
export function buildLUT(curves, n = LUT_SIZE) {
  const out = new Float32Array(n * 4);
  const f = Object.fromEntries(CHANNELS.map(([k]) => [k, interpolator(curves?.[k] ?? LINE())]));
  for (let i = 0; i < n; i++) {
    const v = f.rgb(i / (n - 1));
    out.set([f.r(v), f.g(v), f.b(v), 1], i * 4);
  }
  return out;
}

/** Fade curves toward a straight line (amount 0) or past themselves (amount > 1). */
export function scaleCurves(curves, amount) {
  if (!curves) return null;
  return cleanCurves(Object.fromEntries(CHANNELS.map(([k]) =>
    [k, curves[k].map(([x, y]) => [x, clamp01(x + (y - x) * amount)])])));
}
