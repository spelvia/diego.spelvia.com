// Reading a photo's pixels at a small size, for ImageBitmaps and decoded RAW alike.

/** Gives back the memory of an array that nobody reads any more. Browsers that cannot do it take their time. */
export const letGo = (px) => { if (px?.length) px.buffer.transfer?.(0); };

/** Average 10-bit RAW pixels down to w×h, in the same packed format. */
export function shrinkRaw({ width, height, data, base, space, develop }, w, h) {
  const out = new Uint32Array(w * h);
  // At most 8×8 samples per output pixel: plenty for a thumbnail.
  const sx = Math.max(1, Math.floor(width / w / 8)), sy = Math.max(1, Math.floor(height / h / 8));
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * height / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * height / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * width / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * width / w));
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = y0; j < y1; j += sy) for (let i = x0; i < x1; i += sx) {
        const p = data[j * width + i];
        r += p & 1023; g += (p >>> 10) & 1023; b += (p >>> 20) & 1023; n++;
      }
      out[y * w + x] = (Math.round(r / n) | (Math.round(g / n) << 10) | (Math.round(b / n) << 20) | (3 << 30)) >>> 0;
    }
  }
  return { width: w, height: h, data: out, base, space, develop, close() {} };
}

/** Pixels at w×h as Float32 RGB, 0..1 as stored (gamma-coded). space: 'srgb' or 'p3', the colours to give them in; RAW stays as it is. */
export function readPixels(bitmap, w, h, space = 'srgb') {
  const out = new Float32Array(w * h * 3);
  if (bitmap.data) {
    const { data } = bitmap.width === w && bitmap.height === h ? bitmap : shrinkRaw(bitmap, w, h);
    for (let i = 0; i < w * h; i++) {
      out[i * 3] = (data[i] & 1023) / 1023; out[i * 3 + 1] = ((data[i] >>> 10) & 1023) / 1023; out[i * 3 + 2] = ((data[i] >>> 20) & 1023) / 1023;
    }
    return out;
  }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true, colorSpace: space === 'p3' ? 'display-p3' : 'srgb' });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = px[i * 4 + k] / 255;
  c.width = c.height = 0;
  return out;
}

/** Shrink RGB floats from W×H to w×h, each new pixel the average of what it covers. */
export function shrinkRgb(src, W, H, w, h) {
  if (W === w && H === h) return src;
  // One direction at a time. at(line, i): index of a pixel's red.
  const along = (from, lines, n, m, read, write) => {
    const out = new Float32Array(lines * m * 3), k = n / m;
    for (let i = 0; i < m; i++) {
      const a = i * k, b = Math.min(n, (i + 1) * k);
      for (let j = Math.floor(a); j < b; j++) {
        const part = (Math.min(j + 1, b) - Math.max(j, a)) / k;
        if (part <= 0) continue;
        for (let l = 0; l < lines; l++) { const p = read(l, j), q = write(l, i); out[q] += from[p] * part; out[q + 1] += from[p + 1] * part; out[q + 2] += from[p + 2] * part; }
      }
    }
    return out;
  };
  const wide = along(src, H, W, w, (l, j) => (l * W + j) * 3, (l, i) => (l * w + i) * 3);
  return along(wide, w, H, h, (l, j) => (j * w + l) * 3, (l, i) => (i * w + l) * 3);
}
