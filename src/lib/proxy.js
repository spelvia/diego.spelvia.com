// A small copy of the photo, for preset previews: drawing twenty looks from it
// is instant, and the full photo stays in one place on the GPU.
import { createRenderer } from './renderer.js';
import { orientedSize, sourceMap } from './geometry.js';
import { subCrop } from './view.js';

const SIDE = 320;

/** Average 10-bit RAW pixels down to w×h, in the same packed format. */
export function shrinkRaw({ width, height, data, base }, w, h) {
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
  return { width: w, height: h, data: out, base, close() {} };
}

export async function createProxy(bitmap) {
  const k = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * k)), h = Math.max(1, Math.round(bitmap.height * k));
  const small = bitmap.data ? shrinkRaw(bitmap, w, h)
    : await createImageBitmap(bitmap, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  const gl = document.createElement('canvas');
  const renderer = createRenderer(gl);
  renderer.upload(small);
  small.close();

  return {
    /** Draw the middle square of the edited photo onto a 2D canvas. */
    square(target, geo, look, side) {
      const o = orientedSize(geo, w, h), cw = o.w * geo.crop.w, ch = o.h * geo.crop.h, m = Math.min(cw, ch);
      const part = { x: (1 - m / cw) / 2, y: (1 - m / ch) / 2, w: m / cw, h: m / ch };
      renderer.draw(side, side, sourceMap(geo, subCrop(geo.crop, part)), look, { part, size: { w: cw, h: ch } });
      target.width = target.height = side;
      target.getContext('2d').drawImage(gl, 0, 0);
    },
    destroy: () => renderer.destroy(),
  };
}
