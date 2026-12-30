// Two finished pictures into one, for a pipeline: the same sums as Pandorabox, on the
// processor, so that every device gets the same numbers.
import { strength } from './masks.js';

const TOP = 65535;
export const decode = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encode = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

let tables = null;
/** light: of every number. from: the light where a number starts. near: a number just below, by the root of the light. */
function makeTables() {
  const light = new Float64Array(TOP + 1), from = new Float64Array(TOP + 2), near = new Uint16Array(TOP + 1);
  for (let i = 0; i <= TOP; i++) { light[i] = decode(i / TOP); from[i] = i ? decode((i - 0.5) / TOP) : -1; near[i] = Math.max(0, Math.floor(encode((i / TOP) ** 2) * TOP) - 1); }
  from[TOP + 1] = Infinity;
  return { light, from, near };
}

export const sizesDiffer = (a, b) => (a.w === b.w && a.h === b.h ? '' : `A blend needs two pictures of the same size, but these are ${a.w} × ${a.h} and ${b.w} × ${b.h}. Crop or turn the picture in a job before both, or after the blend.`);

const ROWS = 256;
/**
 * `top` on `base`: { width, height, deep } with 16-bit RGB in the sRGB curve, as jobs hand on.
 * amount: 0 to 100, times the strength of the mask (see masks.js), if any. Resolves to
 * `out`: new pixels, or those of one of the two when nobody needs that one any more.
 * The page stays alive. y, of: when the two are only some rows, the first one and how many the whole has.
 */
export async function blend(base, top, { amount, mask }, out = new Uint16Array(base.deep.length), { y: first = 0, of = base.height } = {}) {
  const { width: w, height: h } = base, wrong = sizesDiffer({ w, h }, { w: top.width, h: top.height });
  if (wrong) throw new Error(wrong);
  const { light, from, near } = tables ??= makeTables(), a = base.deep, b = top.deep, side = Math.max(w, of), all = amount / 100;
  for (let y = 0; y < h; y++) {
    for (let x = 0, i = y * w * 3; x < w; x++, i += 3) {
      const k = mask ? all * strength(mask, (x + 0.5) / side, (first + y + 0.5) / side) : all;
      for (let c = i; c < i + 3; c++) {
        if (a[c] === b[c]) { out[c] = a[c]; continue; }
        const v = Math.min(1, light[a[c]] * (1 - k) + light[b[c]] * k);
        let n = near[Math.floor(Math.sqrt(v) * TOP)];
        while (v >= from[n + 1]) n++;
        out[c] = n;
      }
    }
    if (y % ROWS === ROWS - 1) await new Promise((r) => setTimeout(r));
  }
  return out;
}
