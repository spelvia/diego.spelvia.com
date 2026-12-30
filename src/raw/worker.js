// Decodes one RAW file, then the page terminates this worker. It runs under its
// own CSP (see /raw/* in public/_headers): wasm is allowed here and only here.
import createLibRaw from './libraw.js';
import { keep, lightOf, startOf } from './light.js';

const HALF_ABOVE = 40e6; // sensor pixels; above this, decode at half size where photos are kept small

// 16-bit RGB, camera white balance, no auto-brightening: 65535 is where the sensor
// clips, so highlight headroom survives.
const SETTINGS = { outputBps: 16, noAutoBright: true, useCameraWb: true, userQual: 3 };
// The colours of process 2 are those of Rec. 2020 (8), which hold all a camera sees; those of 1 are sRGB's.
const WIDE = { outputColor: 8 }, SRGB = { outputColor: 1 };
// Plain light, for process 2 with develop 2. Everything else gets LibRaw's own curve, that of
// video (BT.709). It was meant to be light too, but what those edits do was fitted to this.
const LIGHT = { gamm: [1, 1, 0, 0, 0, 0] }; // all six, or LibRaw ignores it

/** Area-averaged downscale of LibRaw's numbers: with develop 2 that is light. Returns Uint16 RGB. */
function shrink(src, w, h, dw, dh) {
  const out = new Uint16Array(dw * dh * 3);
  const sx = w / dw, sy = h / dh;
  const row = new Float64Array(dw * 3);
  for (let y = 0; y < dh; y++) {
    row.fill(0);
    const y0 = y * sy, y1 = Math.min(h, (y + 1) * sy);
    for (let j = Math.floor(y0); j < y1; j++) {
      const wy = Math.min(j + 1, y1) - Math.max(j, y0);
      if (wy <= 0) continue;
      for (let x = 0; x < dw; x++) {
        const x0 = x * sx, x1 = Math.min(w, (x + 1) * sx);
        for (let i = Math.floor(x0); i < x1; i++) {
          const k = (Math.min(i + 1, x1) - Math.max(i, x0)) * wy, p = (j * w + i) * 3;
          if (k <= 0) continue;
          row[x * 3] += src[p] * k; row[x * 3 + 1] += src[p + 1] * k; row[x * 3 + 2] += src[p + 2] * k;
        }
      }
    }
    const area = sx * sy, o = y * dw * 3;
    for (let i = 0; i < row.length; i++) out[o + i] = Math.min(65535, row[i] / area + 0.5);
  }
  return out;
}

/** The default exposure. Without plain light it brightens until 1% of the pixels reach white. */
function gain(hist, n, light) {
  let v = 1023;
  for (let left = n * 0.01; v > 1 && left > 0; v--) left -= hist[v];
  if (light) return startOf(lightOf(v / 1023));
  return Math.min(8, Math.max(1, (1023 / v) ** 2.2));
}

/** What is kept of a 16-bit number, 0..1. */
const kept = (light) => (light ? (i) => keep(i / 65535) : (i) => (i / 65535) ** (1 / 2.2));

/** Pack to 10 bits per channel. */
function pack(rgb, n, light) {
  const lut = new Uint16Array(65536), curve = kept(light);
  for (let i = 0; i < 65536; i++) lut[i] = Math.round(curve(i) * 1023);
  const out = new Uint32Array(n), hist = new Uint32Array(1024);
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const r = lut[rgb[p]], g = lut[rgb[p + 1]], b = lut[rgb[p + 2]];
    hist[Math.max(r, g, b)]++;
    out[i] = (3 << 30 | b << 20 | g << 10 | r) >>> 0;
  }
  return { data: out, base: gain(hist, n, light) };
}

/** All 16 bits per channel, changed in place. The gain is the one pack() finds, so both look alike. */
function deepen(rgb, n, light) {
  const lut = new Uint16Array(65536), step = new Uint16Array(65536), hist = new Uint32Array(1024), curve = kept(light);
  for (let i = 0; i < 65536; i++) { const v = curve(i); lut[i] = Math.round(v * 65535); step[i] = Math.round(v * 1023); }
  for (let i = 0; i < n * 3; i += 3) {
    const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
    hist[step[Math.max(r, g, b)]]++;
    rgb[i] = lut[r]; rgb[i + 1] = lut[g]; rgb[i + 2] = lut[b];
  }
  // Only a buffer of its own can be handed over.
  return { deep: rgb.byteLength === rgb.buffer.byteLength && rgb.length === n * 3 ? rgb : rgb.slice(0, n * 3), base: gain(hist, n, light) };
}

async function decode({ buffer, maxPixels, maxTexture, deep, wide, develop }, small = maxPixels < HALF_ABOVE) {
  const lib = await createLibRaw({ print() {}, printErr() {} });
  const raw = new lib.LibRaw();
  const bytes = new Uint8Array(buffer);
  let preview = null, large = false;
  try {
    const light = wide && develop === 2, settings = { ...SETTINGS, ...(wide ? WIDE : SRGB), ...(light && LIGHT) };
    raw.open(bytes, settings);
    const meta = raw.metadata(true); // the full set includes the sensor pattern
    const original = { w: meta.width, h: meta.height };
    large = meta.width * meta.height > HALF_ABOVE;
    const halfSize = large && small;
    // Fuji X-Trans (pattern 9): one pass instead of three, over twice as fast.
    const xtrans = /"filters":9\b/.test(JSON.stringify(meta));
    if (halfSize || xtrans) raw.open(bytes, { ...settings, halfSize, userQual: xtrans ? 2 : SETTINGS.userQual });
    try {
      const t = raw.thumbnailData();
      if (t?.data && t.data[0] === 0xff && t.data[1] === 0xd8) preview = t.data.slice().buffer;
    } catch { /* no preview */ }

    const img = raw.imageData();
    if (!img?.data || img.bits !== 16 || !(img.width > 0 && img.height > 0)) throw new Error('no image');
    let { width: w, height: h } = img, rgb = img.data;
    if (!(rgb instanceof Uint16Array)) rgb = new Uint16Array(rgb.slice().buffer);
    if (img.colors === 1) {
      const g = rgb; rgb = new Uint16Array(w * h * 3);
      for (let i = 0; i < w * h; i++) rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = g[i];
    } else if (img.colors !== 3) throw new Error('unsupported colour layout');
    if (rgb.length < w * h * 3) throw new Error('short image');

    // LibRaw has turned the picture upright; match the reported size to it.
    if ((w > h) !== (original.w > original.h)) [original.w, original.h] = [original.h, original.w];
    const s = Math.min(1, maxTexture / w, maxTexture / h, Math.sqrt(maxPixels / (w * h)));
    if (s < 1) {
      const dw = Math.max(1, Math.floor(w * s)), dh = Math.max(1, Math.floor(h * s));
      rgb = shrink(rgb, w, h, dw, dh); w = dw; h = dh;
    }
    return { width: w, height: h, ...(deep ? deepen : pack)(rgb, w * h, light), original };
  } catch (err) {
    if (large && !small) return decode({ buffer, maxPixels, maxTexture, deep, wide, develop }, true); // out of memory, most likely
    if (preview) return { preview };
    throw err;
  }
}

self.onmessage = async ({ data }) => {
  try {
    const out = await decode(data);
    self.postMessage({ out }, [(out.data ?? out.deep)?.buffer ?? out.preview]);
  } catch (err) {
    self.postMessage({ error: String(err?.message ?? err) });
  }
};
// Tells the page the script and its CSP loaded.
self.postMessage({ ready: true });
