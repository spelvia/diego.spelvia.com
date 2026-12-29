// What surrounds each pixel, for texture, clarity and dehaze. Computed once per
// photo at a small size; the shader combines it with the full-size photo.
//
// The surroundings come from a guided filter (He et al.): a local linear model
// "a × brightness + b" that is smooth inside areas but follows edges, so strong
// settings do not draw halos. a and b vary slowly, so small maps are enough.

const FINE = 1024, COARSE = 512; // long side of the maps
const LUMA = [0.2126, 0.7152, 0.0722];

/** Mean over a (2r+1)² square, with the square cut off at the borders. */
export function boxMean(src, w, h, r) {
  const mid = new Float32Array(w * h), out = new Float32Array(w * h);
  const line = (from, to, at, step, n) => {
    let sum = 0, count = 0;
    for (let i = 0; i < Math.min(r, n); i++) { sum += from[at + i * step]; count++; }
    for (let i = 0; i < n; i++) {
      if (i + r < n) { sum += from[at + (i + r) * step]; count++; }
      if (i - r > 0) { sum -= from[at + (i - r - 1) * step]; count--; }
      to[at + i * step] = sum / count;
    }
  };
  for (let y = 0; y < h; y++) line(src, mid, y * w, 1, w);
  for (let x = 0; x < w; x++) line(mid, out, x, w, h);
  return out;
}

/** Smooth `p` along the edges of `guide`: returns the model's a and b. */
export function guided(guide, p, w, h, r, eps) {
  const n = w * h, gp = new Float32Array(n), gg = new Float32Array(n);
  for (let i = 0; i < n; i++) { gp[i] = guide[i] * p[i]; gg[i] = guide[i] * guide[i]; }
  const mg = boxMean(guide, w, h, r), mp = p === guide ? mg : boxMean(p, w, h, r), mgp = boxMean(gp, w, h, r), mgg = boxMean(gg, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { a[i] = (mgp[i] - mg[i] * mp[i]) / (mgg[i] - mg[i] * mg[i] + eps); b[i] = mp[i] - a[i] * mg[i]; }
  return { a: boxMean(a, w, h, r), b: boxMean(b, w, h, r) };
}

/** Smallest value over a (2r+1)² square. */
export function boxMin(src, w, h, r) {
  const mid = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = Infinity;
    for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) m = Math.min(m, src[y * w + i]);
    mid[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = Infinity;
    for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++) m = Math.min(m, mid[j * w + x]);
    out[y * w + x] = m;
  }
  return out;
}

const luma = (rgb) => { const out = new Float32Array(rgb.length / 3); for (let i = 0; i < out.length; i++) out[i] = rgb[i * 3] * LUMA[0] + rgb[i * 3 + 1] * LUMA[1] + rgb[i * 3 + 2] * LUMA[2]; return out; };

/** Texture: fine surroundings. RGBA floats, a and b in the first two. */
export function fineMap(rgb, w, h) {
  const I = luma(rgb), { a, b } = guided(I, I, w, h, Math.max(1, Math.round(Math.max(w, h) * 0.0025)), 0.004);
  const out = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { out[i * 4] = a[i]; out[i * 4 + 1] = b[i]; }
  return out;
}

/**
 * Clarity (a, b) and haze (a, b), plus the colour of the haze itself. Haze lifts
 * the darkest channel everywhere, so where that is high, there is haze.
 */
export function coarseMap(rgb, w, h) {
  const n = w * h, I = luma(rgb), long = Math.max(w, h);
  const wide = guided(I, I, w, h, Math.max(1, Math.round(long * 0.025)), 0.02);
  const dark = new Float32Array(n);
  for (let i = 0; i < n; i++) dark[i] = Math.min(1, rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
  const low = boxMin(dark, w, h, Math.max(1, Math.round(long * 0.012)));
  // Airlight: the average colour of the haziest half percent.
  const order = Float32Array.from(low).sort(), cut = order[Math.max(0, Math.floor(n * 0.995) - 1)];
  const air = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < n; i++) if (low[i] >= cut) { for (let k = 0; k < 3; k++) air[k] += rgb[i * 3 + k]; count++; }
  // Mostly neutral: a yellow sky must not turn everything else blue.
  const grey = (air[0] + air[1] + air[2]) / 3;
  for (let k = 0; k < 3; k++) air[k] = Math.min(1, Math.max(0.6, (grey + (air[k] - grey) * 0.4) / count));
  const top = Math.min(...air);
  for (let i = 0; i < n; i++) low[i] = Math.min(1, low[i] / top);
  const haze = guided(I, low, w, h, Math.max(1, Math.round(long * 0.04)), 0.001);
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { out[i * 4] = wide.a[i]; out[i * 4 + 1] = wide.b[i]; out[i * 4 + 2] = haze.a[i]; out[i * 4 + 3] = haze.b[i]; }
  return { data: out, air };
}

const made = new WeakMap(); // the preview and the export share one set
/**
 * read(w, h): the photo's pixels at that size as RGB floats, with its spots healed.
 * spots: new maps are made when these change; live: not yet, one is being dragged.
 */
export function localMaps(bitmap, read, spots, live = false) {
  let maps = made.get(bitmap);
  if (!maps || (maps.spots !== spots && !live)) {
    const at = (side) => { const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height)); return [Math.max(1, Math.round(bitmap.width * k)), Math.max(1, Math.round(bitmap.height * k))]; };
    const gain = (bitmap.base ?? 1) ** (1 / 2.2); // RAW is stored darker, to keep its highlights
    const scaled = (w, h) => { const px = read(w, h); if (gain !== 1) for (let i = 0; i < px.length; i++) px[i] *= gain; return px; };
    const [fw, fh] = at(FINE), [cw, ch] = at(COARSE), { data, air } = coarseMap(scaled(cw, ch), cw, ch);
    maps = { fine: { w: fw, h: fh, data: fineMap(scaled(fw, fh), fw, fh) }, coarse: { w: cw, h: ch, data }, air, gain, spots };
    made.set(bitmap, maps);
  }
  return maps;
}
