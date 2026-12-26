// The colour mixer (eight hue ranges) and colour grading (tints by brightness).
// Both are plain slider values in a look, so presets, undo and autosave work.

export const COLOURS = [
  ['Red', 0], ['Orange', 30], ['Yellow', 60], ['Green', 120],
  ['Aqua', 180], ['Blue', 240], ['Purple', 280], ['Magenta', 320],
]; // [name, hue at its centre]; the shader has the same list
export const ZONES = [['Shadows', 'Shadows'], ['Midtones', 'Midtones'], ['Highlights', 'Highlights'], ['Global', 'All']];

export const MIXER = COLOURS.flatMap(([c]) => [[`hue${c}`, `${c} hue`], [`sat${c}`, `${c} saturation`], [`lum${c}`, `${c} brightness`]]);
export const GRADING = [
  ...ZONES.flatMap(([z, label]) => [[`grade${z}Hue`, `${label} hue`, 0, 360], [`grade${z}Sat`, `${label} strength`, 0, 100], [`grade${z}Lum`, `${label} brightness`]]),
  ['gradeBalance', 'Balance'],
];
/** A direction on the colour wheel, not an amount: never scaled. */
export const isAngle = (key) => /^grade\w+Hue$/.test(key);

/** Fully saturated colour of a hue in degrees, 0..1 per channel. */
export function hueRgb(h) {
  const f = (n) => { const k = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}

const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : 0);

/** Uniform arrays: 8 × (hue, saturation, brightness), each -1..1. */
export const mixerValues = (look) => new Float32Array(COLOURS.flatMap(([c]) => [`hue${c}`, `sat${c}`, `lum${c}`].map((k) => num(look[k], -100, 100) / 100)));

/** 4 × RGB offset per zone (no change in brightness), and 4 brightness offsets. */
export function gradingValues(look) {
  const tint = new Float32Array(12), lum = new Float32Array(4);
  ZONES.forEach(([z], i) => {
    const c = hueRgb(num(look[`grade${z}Hue`], 0, 360) % 360), s = num(look[`grade${z}Sat`], 0, 100) / 100;
    const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    c.forEach((v, k) => (tint[i * 3 + k] = (v - y) * s * 0.3));
    lum[i] = num(look[`grade${z}Lum`], -100, 100) / 100 * 0.25;
  });
  return { tint, lum };
}
