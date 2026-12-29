import { createRenderer } from './renderer.js';
import { outputSize, partMap, readyGeo, sourceMap } from './geometry.js';
import { buildExif, buildTiff, describe, embedExif } from './metadata.js';
import { colourProfile } from './icc.js';

export const FORMATS = {
  jpeg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG', lossy: true },
  png: { mime: 'image/png', ext: 'png', label: 'PNG', lossy: false },
  webp: { mime: 'image/webp', ext: 'webp', label: 'WebP', lossy: true },
  tiff: { mime: 'image/tiff', ext: 'tif', label: 'TIFF', lossy: false, deep: true }, // 16 bits per colour
};

// Drawn in tiles: browsers quietly shrink a WebGL canvas that is too large.
const TILE = 4096;
const NO_ROOM = 'This device ran out of graphics memory. Close other tabs and programs, then try again.';

/**
 * The colours of a file: P3 when the photo has more than sRGB and is drawn with
 * process 2, unless sRGB is asked for.
 */
const coloursFor = (r, adj, colours) => (adj.process === 2 && r.space !== 'srgb' && colours !== 'srgb' && 'drawingBufferColorSpace' in r.gl ? 'p3' : 'srgb');

/**
 * Render the edit at full (or scaled) resolution and encode it.
 * Re-encoding through a canvas drops all metadata (EXIF, GPS, camera serials).
 */
export async function exportImage({ bitmap, map, size, adj, format, quality, scale, colours }) {
  const f = FORMATS[format] ?? FORMATS.jpeg;
  const w = Math.max(1, Math.round(size.w * scale));
  const h = Math.max(1, Math.round(size.h * scale));

  const glCanvas = document.createElement('canvas');
  const r = createRenderer(glCanvas, { preserve: true });
  try {
    r.upload(bitmap, undefined, adj.process);
    if (r.full()) throw new Error(NO_ROOM);
    const to = coloursFor(r, adj, colours), out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d', { colorSpace: to === 'p3' ? 'display-p3' : 'srgb' }); // the browser writes its profile
    if (f.mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    for (let y = 0; y < h; y += TILE) for (let x = 0; x < w; x += TILE) {
      const tw = Math.min(TILE, w - x), th = Math.min(TILE, h - y), part = { x: x / w, y: y / h, w: tw / w, h: th / h };
      r.draw(tw, th, partMap(map, part), adj, { part, size: { w, h }, colours: to });
      if (r.gl.drawingBufferWidth !== tw || r.gl.drawingBufferHeight !== th || r.gl.isContextLost()) throw new Error(NO_ROOM);
      ctx.drawImage(glCanvas, x, y);
    }
    const blob = await new Promise((res) => out.toBlob(res, f.mime, f.lossy ? quality : undefined));
    out.width = out.height = 0;
    if (!blob) throw new Error('This browser could not encode the image.');
    if (blob.type !== f.mime) throw new Error(`This browser cannot save ${f.label}. Pick another format.`);
    return { blob, ext: f.ext, w, h };
  } finally {
    r.destroy();
    glCanvas.width = glCanvas.height = 0;
  }
}

const STRIP = 512; // rows

/** The same as 16-bit TIFF, uncompressed: { blob, ext, kept }. Empty and see-through areas become white. */
async function exportTiff({ bitmap, map, size, adj, scale, meta, location, colours }) {
  const w = Math.max(1, Math.round(size.w * scale)), h = Math.max(1, Math.round(size.h * scale));
  const glCanvas = document.createElement('canvas');
  const r = createRenderer(glCanvas);
  try {
    r.upload(bitmap, undefined, adj.process);
    const to = coloursFor(r, adj, colours);
    if (bitmap.deep) bitmap.close(); // on the GPU now
    if (r.full()) throw new Error(NO_ROOM);
    const known = buildExif(meta, { location, w, h }) ? meta : null; // not when it is too large
    const parts = [buildTiff(known, { location, w, h, rows: STRIP, icc: colourProfile(to) })];
    for (let y = 0; y < h; y += STRIP) {
      const th = Math.min(STRIP, h - y), out = new Uint16Array(w * th * 3);
      for (let x = 0; x < w; x += TILE) {
        const tw = Math.min(TILE, w - x), part = { x: x / w, y: y / h, w: tw / w, h: th / h };
        const px = r.drawDeep(tw, th, partMap(map, part), adj, { part, size: { w, h }, colours: to });
        if (r.gl.isContextLost()) throw new Error(NO_ROOM);
        for (let j = 0; j < th; j++) for (let i = 0, from = (th - 1 - j) * tw * 4, to = (j * w + x) * 3; i < tw; i++, from += 4, to += 3) {
          const a = px[from + 3];
          if (a === 65535) { out[to] = px[from]; out[to + 1] = px[from + 1]; out[to + 2] = px[from + 2]; }
          else for (let c = 0; c < 3; c++) out[to + c] = Math.round(65535 - a + px[from + c] * a / 65535);
        }
      }
      parts.push(new Blob([out])); // the browser may keep it on disk
    }
    if (r.full()) throw new Error(NO_ROOM);
    return { blob: new Blob(parts, { type: FORMATS.tiff.mime }), ext: FORMATS.tiff.ext, known };
  } finally {
    r.destroy();
    glCanvas.width = glCanvas.height = 0;
  }
}

/**
 * A decoded photo (see loadImage) with its edits as a finished file:
 * { blob, ext, kept }. metaMode 'strip' | 'noloc' | 'all'; kept: 'none' if there
 * was no metadata to keep, 'location' if the file says where it was taken.
 * smaller: it had to be decoded at a smaller size than the photo given.
 */
export async function exportPhoto({ bitmap, meta, deepen }, edits, settings) {
  if (!FORMATS[settings.format]?.deep) return exportNormal({ bitmap, meta }, edits, settings);
  // RAW holds more than the 10 bits it is edited in, so it is decoded again.
  const again = bitmap.deep ? null : (await deepen?.())?.bitmap, full = again ?? bitmap;
  try {
    const { adj, geo, masks, spots } = edits, { scale, metaMode, colours } = settings, size = { w: full.width, h: full.height }, g = readyGeo(geo, size.w, size.h);
    const { blob, ext, known } = await exportTiff({
      bitmap: full, scale, colours, adj: { ...adj, masks, spots }, map: sourceMap(g, g.crop, size), size: outputSize(g, size.w, size.h),
      meta: metaMode === 'strip' ? null : meta, location: metaMode === 'all',
    });
    const kept = metaMode === 'strip' ? '' : !known ? 'none' : metaMode === 'all' && describe(meta).location ? 'location' : '';
    return { blob, ext, kept, smaller: size.w < bitmap.width };
  } finally { again?.close(); }
}

async function exportNormal({ bitmap, meta }, { adj, geo, masks, spots }, { format, quality, scale, metaMode, colours }) {
  const g = readyGeo(geo, bitmap.width, bitmap.height);
  const { blob, ext, w, h } = await exportImage({
    bitmap, format, quality, scale, colours, adj: { ...adj, masks, spots },
    map: sourceMap(g, g.crop, { w: bitmap.width, h: bitmap.height }), size: outputSize(g, bitmap.width, bitmap.height),
  });
  if (metaMode === 'strip') return { blob, ext, kept: '' };
  const exif = buildExif(meta, { location: metaMode === 'all', w, h });
  if (!exif) return { blob, ext, kept: 'none' };
  const full = new Blob([embedExif(new Uint8Array(await blob.arrayBuffer()), ext, exif, w, h)], { type: blob.type });
  return { blob: full, ext, kept: metaMode === 'all' && describe(meta).location ? 'location' : '' };
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
