// Making a finished picture smaller for a file, as Pandorabox does it (process2.rs):
// Lanczos, 3 wide, with light and not with the numbers of the file, or fine bright
// lines would get darker. The rows come in one after the other, so that a large
// photo is never in memory as a whole.

/** For each new pixel the first old one under it, and how much of each from there. */
export function shares(from, to) {
  const step = from / to, wave = (x) => { const a = x * Math.PI; return x === 0 ? 1 : Math.sin(a) * Math.sin(a / 3) * 3 / (a * a); };
  return Array.from({ length: to }, (_, i) => {
    const mid = (i + 0.5) * step, first = Math.max(0, Math.floor(mid - 3 * step)), last = Math.min(from, Math.ceil(mid + 3 * step)), all = [];
    for (let n = first; n < last; n++) { const x = (n + 0.5 - mid) / step; all.push(Math.abs(x) < 3 ? wave(x) : 0); }
    const sum = all.reduce((a, b) => a + b, 0);
    return { first, list: Float32Array.from(all, (v) => v / sum) };
  });
}

let light = null;
const encode = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/**
 * From w×h to nw×nh. Returns push(rows): takes the next rows, 16-bit RGBA, and
 * returns those of the smaller picture that are ready, in the same form.
 */
export function shrinker(w, h, nw, nh) {
  light ??= Float32Array.from({ length: 65536 }, (_, i) => { const v = i / 65535; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const across = shares(w, nw), down = shares(h, nh), open = new Map(), row = new Float32Array(nw * 4), linear = new Float32Array(w * 4);
  let y = 0, next = 0;
  return (px) => {
    const out = [];
    for (let at = 0; at < px.length; at += w * 4, y++) {
      for (let i = 0; i < w * 4; i += 4) { // what is see-through has no colour of its own
        const a = px[at + i + 3] / 65535;
        linear[i] = light[px[at + i]] * a; linear[i + 1] = light[px[at + i + 1]] * a; linear[i + 2] = light[px[at + i + 2]] * a; linear[i + 3] = a;
      }
      for (let x = 0; x < nw; x++) {
        const { first, list } = across[x];
        let r = 0, g = 0, b = 0, a = 0;
        for (let i = 0, p = first * 4; i < list.length; i++, p += 4) { const k = list[i]; r += linear[p] * k; g += linear[p + 1] * k; b += linear[p + 2] * k; a += linear[p + 3] * k; }
        row[x * 4] = r; row[x * 4 + 1] = g; row[x * 4 + 2] = b; row[x * 4 + 3] = a;
      }
      for (let o = next; o < nh && down[o].first <= y; o++) {
        const k = down[o].list[y - down[o].first];
        if (k === undefined) continue;
        if (!open.has(o)) open.set(o, new Float32Array(nw * 4));
        const sum = open.get(o);
        for (let i = 0; i < sum.length; i++) sum[i] += row[i] * k;
      }
      for (; next < nh && down[next].first + down[next].list.length <= y + 1; next++) {
        const sum = open.get(next), done = new Uint16Array(nw * 4);
        open.delete(next);
        for (let i = 0; i < sum.length; i += 4) {
          const a = Math.min(1, Math.max(0, sum[i + 3]));
          for (let c = 0; c < 3; c++) done[i + c] = a > 0 ? encode(Math.min(1, Math.max(0, sum[i + c] / a))) * 65535 + 0.5 : 0;
          done[i + 3] = a * 65535 + 0.5;
        }
        out.push(done);
      }
    }
    const all = new Uint16Array(out.length * nw * 4);
    out.forEach((r, i) => all.set(r, i * nw * 4));
    return all;
  };
}
