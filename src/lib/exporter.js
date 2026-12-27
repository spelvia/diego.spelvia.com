import { createRenderer } from './renderer.js';
import { outputSize, partMap, readyGeo, sourceMap } from './geometry.js';
import { buildExif, describe, embedExif } from './metadata.js';

export const FORMATS = {
  jpeg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG', lossy: true },
  png: { mime: 'image/png', ext: 'png', label: 'PNG', lossy: false },
  webp: { mime: 'image/webp', ext: 'webp', label: 'WebP', lossy: true },
};

// Drawn in tiles: browsers quietly shrink a WebGL canvas that is too large.
const TILE = 4096;
const NO_ROOM = 'This device ran out of graphics memory. Close other tabs and programs, then try again.';

/**
 * Render the edit at full (or scaled) resolution and encode it.
 * Re-encoding through a canvas drops all metadata (EXIF, GPS, camera serials).
 */
export async function exportImage({ bitmap, map, size, adj, format, quality, scale }) {
  const f = FORMATS[format] ?? FORMATS.jpeg;
  const w = Math.max(1, Math.round(size.w * scale));
  const h = Math.max(1, Math.round(size.h * scale));

  const glCanvas = document.createElement('canvas');
  const r = createRenderer(glCanvas, { preserve: true });
  try {
    r.upload(bitmap);
    if (r.full()) throw new Error(NO_ROOM);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (f.mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    for (let y = 0; y < h; y += TILE) for (let x = 0; x < w; x += TILE) {
      const tw = Math.min(TILE, w - x), th = Math.min(TILE, h - y), part = { x: x / w, y: y / h, w: tw / w, h: th / h };
      r.draw(tw, th, partMap(map, part), adj, { part, size: { w, h } });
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

/**
 * A decoded photo (see loadImage) with its edits as a finished file:
 * { blob, ext, kept }. metaMode 'strip' | 'noloc' | 'all'; kept: 'none' if there
 * was no metadata to keep, 'location' if the file says where it was taken.
 */
export async function exportPhoto({ bitmap, meta }, { adj, geo, masks, spots }, { format, quality, scale, metaMode }) {
  const g = readyGeo(geo, bitmap.width, bitmap.height);
  const { blob, ext, w, h } = await exportImage({
    bitmap, format, quality, scale, adj: { ...adj, masks, spots },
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
