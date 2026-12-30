// White balance in Kelvin, as on a camera: the colour of the light that has to become
// white. A finished photo has the white of daylight, 6500 K, so with that nothing changes,
// and every other number is about the photo as it opened. What a camera chose for a RAW
// photo is not a number that can be read from every file, so it is not shown.
// The reference is balance() in Pandorabox (crates/colour); only for process 2.

/** As in the engine. rest changes nothing: a look only has `kelvin` when it does something. */
export const KELVIN = { min: 2000, max: 12000, rest: 6500 };
const { min, max, rest } = KELVIN;

/** The number for a look, or undefined when it does nothing or is none. */
export function cleanKelvin(v) {
  const n = typeof v === 'number' ? Math.round(v) : NaN;
  return n >= min && n <= max && n !== rest ? n : undefined;
}
/** The look with another one; without `kelvin` when that does nothing. */
export function withKelvin({ kelvin: _, ...look }, v) {
  const kelvin = cleanKelvin(v);
  return kelvin ? { ...look, kelvin } : look;
}
/** A part of it, or more: in steps that look equally large (mired), not in Kelvin. */
export function scaleKelvin(kelvin, amount) {
  if (!cleanKelvin(kelvin)) return undefined;
  const mired = 1e6 / rest + (1e6 / kelvin - 1e6 / rest) * amount;
  return cleanKelvin(Math.min(max, Math.max(min, 1e6 / Math.max(mired, 1))));
}

/** The colour (x, y) of that light: daylight (CIE) from 5000 on, a glowing body up to 4000 (Krystek 1985). */
export function whiteOf(k) {
  const u = (0.860117757 + 1.54118254e-4 * k + 1.28641212e-7 * k * k) / (1 + 8.42420235e-4 * k + 7.08145163e-7 * k * k);
  const v = (0.317398726 + 4.22806245e-5 * k + 4.20481691e-8 * k * k) / (1 - 2.89741816e-5 * k + 1.61456053e-7 * k * k);
  const d = 2 * u - 8 * v + 4, body = [3 * u / d, 2 * v / d], t = Math.max(k, 4000);
  const x = t <= 7000 ? 0.244063 + 99.11 / t + 2.9678e6 / t ** 2 - 4.607e9 / t ** 3 : 0.23704 + 247.48 / t + 1.9018e6 / t ** 2 - 2.0064e9 / t ** 3;
  const day = [x, -3 * x * x + 2.87 * x - 0.275], share = Math.min(1, Math.max(0, (250 - 1e6 / k) / 50));
  return [0, 1].map((i) => body[i] + (day[i] - body[i]) * share);
}
/** Three colours close to those of the eye, from XYZ (Bradford, as in ICC profiles). In those
 * of CAT16 the many stops of blue for a lamp would turn strong blues black. */
export const BRADFORD = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]];
const eye = (k) => { const [x, y] = whiteOf(k); return BRADFORD.map((r) => (r[0] * x + r[1] * y + r[2] * (1 - x - y)) / y); };
/** What makes that light white: stops for each of those three colours. */
export function balance(kelvin) {
  if (!cleanKelvin(kelvin)) return [0, 0, 0];
  const from = eye(kelvin), to = eye(rest);
  return from.map((v, i) => Math.log2(to[i] / v));
}
