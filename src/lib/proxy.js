// A small copy of the photo, for preset previews, the histogram and the white
// balance picker: drawing twenty looks from it
// is instant, and the full photo stays in one place on the GPU.
import { createRenderer } from './renderer.js';
import { mapPoint, orientedSize, sourceMap } from './geometry.js';
import { subCrop } from './view.js';
import { countPixels } from './histogram.js';
import { readPixels, shrinkRaw } from './pixels.js';
import { neutralise } from './white.js';
import { neutralise2 } from './process2.js';
import { THUMB, toJpeg } from './image.js';

export async function createProxy(bitmap) {
  const k = Math.min(1, THUMB / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * k)), h = Math.max(1, Math.round(bitmap.height * k));
  const small = bitmap.data ? shrinkRaw(bitmap, w, h)
    : await createImageBitmap(bitmap, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  small.space = bitmap.space;
  const px = {}; // colours -> pixels
  const gl = document.createElement('canvas');
  const renderer = createRenderer(gl);
  renderer.upload(small, bitmap.width / bitmap.height); // stays open: the renderer reads it again for the detail tools

  return {
    /** Draw the middle square of the edited photo onto a 2D canvas. */
    square(target, geo, look, side) {
      const o = orientedSize(geo, w, h), cw = o.w * geo.crop.w, ch = o.h * geo.crop.h, m = Math.min(cw, ch);
      const part = { x: (1 - m / cw) / 2, y: (1 - m / ch) / 2, w: m / cw, h: m / ch };
      renderer.draw(side, side, sourceMap(geo, subCrop(geo.crop, part), { w, h }), look, { part, size: { w: cw, h: ch }, colours: 'srgb' });
      target.width = target.height = side;
      target.getContext('2d').drawImage(gl, 0, 0);
    },
    /** The edited photo as a small JPEG, for the filmstrip. */
    thumb(geo, look) {
      const o = orientedSize(geo, w, h), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(o.w * geo.crop.w)); c.height = Math.max(1, Math.round(o.h * geo.crop.h));
      renderer.draw(c.width, c.height, sourceMap(geo, geo.crop, { w, h }), look, { colours: 'srgb' });
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; // empty edges, as in an exported JPEG
      x.fillRect(0, 0, c.width, c.height);
      x.drawImage(gl, 0, 0);
      return toJpeg(c);
    },
    histogram(geo, look) {
      const o = orientedSize(geo, w, h), cw = Math.max(1, Math.round(o.w * geo.crop.w)), ch = Math.max(1, Math.round(o.h * geo.crop.h));
      renderer.draw(cw, ch, sourceMap(geo, geo.crop, { w, h }), look);
      const px = new Uint8Array(cw * ch * 4), g = renderer.gl;
      g.readPixels(0, 0, cw, ch, g.RGBA, g.UNSIGNED_BYTE, px);
      return countPixels(px);
    },
    /** White balance that makes a point (0..1) of the edited photo grey: { temperature, tint, limited } or null. */
    white(geo, u, v, process) {
      const from = process === 2 ? small.space ?? 'srgb' : 'srgb', seen = (px[from] ??= readPixels(small, w, h, from));
      const m = sourceMap(geo, geo.crop, { w, h });
      const at = mapPoint(m, u, v), x = Math.floor(at[0] * w), y = Math.floor(at[1] * h);
      const sum = [0, 0, 0];
      let n = 0;
      for (let j = y - 1; j <= y + 1; j++) for (let i = x - 1; i <= x + 1; i++) {
        if (i < 0 || j < 0 || i >= w || j >= h) continue;
        for (let k = 0; k < 3; k++) sum[k] += seen[(j * w + i) * 3 + k];
        n++;
      }
      const rgb = sum.map((c) => c / Math.max(1, n));
      return process === 2 ? neutralise2(rgb, from, small.data ? small.develop : 0) : neutralise(rgb);
    },
    destroy() { renderer.destroy(); small.close(); },
  };
}
