import { createRenderer } from './renderer.js';
import { isWarped, outputSize, scaleWith, partMap, readyGeo, smallerSize, sourceMap, wholePixels } from './geometry.js';
import { embedManifest, tiffXmp } from './embed.js';
import { buildExif, buildTiff, describe, embedExif } from './metadata.js';
import { colourProfile } from './icc.js';
import { letGo } from './pixels.js';
import { shrinker } from './shrink.js';

export const FORMATS = {
  jpeg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG', lossy: true },
  png: { mime: 'image/png', ext: 'png', label: 'PNG', lossy: false },
  webp: { mime: 'image/webp', ext: 'webp', label: 'WebP', lossy: true },
  tiff: { mime: 'image/tiff', ext: 'tif', label: 'TIFF', lossy: false, deep: true }, // 16 bits per colour
};

// Drawn in tiles: browsers quietly shrink a WebGL canvas that is too large.
const TILE = 4096;
export const NO_ROOM = 'This device ran out of graphics memory. Close other tabs and programs, then try again.';

export const fileSize = (size, scale, adj) => (adj.process === 2 ? smallerSize(size, scale) : { w: Math.max(1, Math.round(size.w * scale)), h: Math.max(1, Math.round(size.h * scale)) });
export const placed = (geo, w, h, adj) => { const g = readyGeo(geo, w, h); return adj.process === 2 ? wholePixels(g, w, h) : g; };
/** exact: every pixel of the file is one of the photo, so nothing has to be worked out between them. */
export const mapOf = (g, size) => ({ ...sourceMap(g, g.crop, size), exact: !g.angle && !isWarped(g) });
/**
 * The colours of a file: P3 when the photo has more than sRGB and is drawn with
 * process 2, unless sRGB is asked for.
 */
const coloursFor = (r, adj, colours) => (adj.process === 2 && r.space !== 'srgb' && colours !== 'srgb' && 'drawingBufferColorSpace' in r.gl ? 'p3' : 'srgb');

export const STRIP = 512; // rows

/** The next strip of a picture that comes in strips, for the renderer. The graphics card can be gone after the wait. */
async function next(r, from, y, n) {
  r.fill(await from.rows(y, n), y, n);
  if (r.gl.isContextLost()) throw new Error(NO_ROOM);
}
/** The n rows from y on of the picture at full size, as 16-bit RGBA into `rows`. sharp: see draw() of the renderer. */
export function drawStrip(r, { map, size, adj, colours, sharp }, y, n, rows) {
  for (let x = 0; x < size.w; x += TILE) {
    const w = Math.min(TILE, size.w - x), part = { x: x / size.w, y: y / size.h, w: w / size.w, h: n / size.h };
    const px = r.drawDeep(w, n, partMap(map, part), adj, { part, size, colours, sharp, again: true });
    if (r.gl.isContextLost()) throw new Error(NO_ROOM);
    for (let j = 0; j < n; j++) rows.set(px.subarray((n - 1 - j) * w * 4, (n - j) * w * 4), (j * size.w + x) * 4);
  }
}

/**
 * The finished picture in strips from the top: calls take(rows, y, count) with 16-bit
 * RGBA, which the next strip overwrites. With process 2 it is made at full size and then smaller, as Pandorabox does.
 * from: the picture it is drawn from, if that comes in strips, see exportPhoto().
 */
export async function strips(r, { map, size, adj, colours, from }, { w, h }, take) {
  const sharp = adj.process === 2 && !map.exact, full = adj.process === 2 ? size : { w, h };
  const smaller = full.w !== w || full.h !== h ? shrinker(full.w, full.h, w, h) : null;
  const all = new Uint16Array(full.w * Math.min(STRIP, full.h) * 4); // one for all strips: the browser is slow to give back large ones
  for (let y = 0, done = 0; y < full.h; y += STRIP) {
    const th = Math.min(STRIP, full.h - y), rows = all.subarray(0, full.w * th * 4);
    if (from?.rows) await next(r, from, y, th);
    drawStrip(r, { map, size: full, adj, colours, sharp }, y, th, rows);
    const out = smaller ? smaller(rows) : rows, n = out.length / (w * 4);
    if (n) take(out, done, n);
    done += n;
    await new Promise((res) => setTimeout(res)); // the page stays alive
  }
  letGo(all);
  if (r.full()) throw new Error(NO_ROOM);
}

/**
 * Render the edit at full (or scaled) resolution and encode it.
 * Re-encoding through a canvas drops all metadata (EXIF, GPS, camera serials).
 */
export async function exportImage({ bitmap, map, size, adj, format, quality, scale, colours }) {
  const f = FORMATS[format] ?? FORMATS.jpeg;
  const { w, h } = fileSize(size, scale, adj);

  const glCanvas = document.createElement('canvas');
  const r = createRenderer(glCanvas, { preserve: true });
  const close = () => { r.destroy(); glCanvas.width = glCanvas.height = 0; };
  try {
    r.upload(bitmap, undefined, adj.process);
    if (bitmap.deep) bitmap.close(); // on the GPU now
    if (r.full()) throw new Error(NO_ROOM);
    const to = coloursFor(r, adj, colours), out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d', { colorSpace: to === 'p3' ? 'display-p3' : 'srgb' }); // the browser writes its profile
    if (f.mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    const smaller = adj.process === 2 && (w !== size.w || h !== size.h);
    if (smaller && r.deep) {
      const piece = document.createElement('canvas'), at = piece.getContext('2d', { colorSpace: to === 'p3' ? 'display-p3' : 'srgb' });
      await strips(r, { map, size, adj, colours: to, from: bitmap }, { w, h }, (rows, y, n) => {
        piece.width = w;
        piece.height = n;
        const img = at.createImageData(w, n);
        for (let i = 0; i < rows.length; i++) img.data[i] = rows[i] / 257; // it rounds
        at.putImageData(img, 0, 0);
        ctx.drawImage(piece, 0, y);
      });
      piece.width = piece.height = 0;
    } else for (let y = 0; y < h; y += TILE) {
      // Strips are drawn as rows of the same tiles: a tile of another height would round a little differently.
      const th = Math.min(TILE, h - y), step = bitmap.rows ? STRIP : th;
      if (bitmap.rows) { glCanvas.width = Math.min(TILE, w); glCanvas.height = th; }
      for (let top = 0; top < th; top += step) {
        const n = Math.min(step, th - top);
        if (bitmap.rows) await next(r, bitmap, y + top, n);
        for (let x = 0; x < w; x += TILE) {
          const tw = Math.min(TILE, w - x), part = { x: x / w, y: y / h, w: tw / w, h: th / h };
          r.draw(tw, th, partMap(map, part), adj, { part, size: { w, h }, colours: to, sharp: adj.process === 2 && !map.exact && !smaller, only: bitmap.rows ? [top, n] : null });
          if (r.gl.drawingBufferWidth !== glCanvas.width || r.gl.drawingBufferHeight !== th || r.gl.isContextLost()) throw new Error(NO_ROOM);
          ctx.drawImage(glCanvas, 0, top, tw, n, x, y + top, tw, n);
        }
      }
    }
    if (bitmap.rows && r.full()) throw new Error(NO_ROOM);
    if (bitmap.rows) bitmap.close();
    close(); // the browser needs a lot of memory for the file
    const blob = await new Promise((res) => out.toBlob(res, f.mime, f.lossy ? quality : undefined));
    out.width = out.height = 0;
    if (!blob) throw new Error('This browser could not encode the image.');
    if (blob.type !== f.mime) throw new Error(`This browser cannot save ${f.label}. Pick another format.`);
    return { blob, ext: f.ext, w, h };
  } finally { close(); }
}

/** The same as 16-bit TIFF, uncompressed: { blob, ext, kept }. Empty and see-through areas become white. */
async function exportTiff({ bitmap, map, size, adj, scale, meta, location, colours, manifest }) {
  const { w, h } = fileSize(size, scale, adj);
  const glCanvas = document.createElement('canvas');
  const r = createRenderer(glCanvas);
  try {
    r.upload(bitmap, undefined, adj.process);
    const to = coloursFor(r, adj, colours);
    if (bitmap.deep) bitmap.close(); // on the GPU now
    if (r.full()) throw new Error(NO_ROOM);
    const known = buildExif(meta, { location, w, h }) ? meta : null; // not when it is too large
    const parts = [buildTiff(known, { location, w, h, rows: STRIP, icc: colourProfile(to), xmp: manifest && tiffXmp(manifest) })];
    await strips(r, { map, size, adj, colours: to, from: bitmap }, { w, h }, (px, _, n) => {
      const out = new Uint16Array(w * n * 3);
      for (let from = 0, to = 0; from < px.length; from += 4, to += 3) {
        const a = px[from + 3];
        if (a === 65535) { out[to] = px[from]; out[to + 1] = px[from + 1]; out[to + 2] = px[from + 2]; }
        else for (let c = 0; c < 3; c++) out[to + c] = Math.round(65535 - a + px[from + c] * a / 65535);
      }
      parts.push(new Blob([out])); // the browser may keep it on disk
    });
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
 * settings.manifest: the text of one to store in the file, if any.
 * smaller: it had to be decoded at a smaller size than the photo given.
 * A finished picture can have rows(y, n) in place of its pixels, for edits that it allows, see fill() of
 * the renderer: it is asked once for each strip, from the top, and resolves to 16-bit RGB. close() says that all of them were drawn.
 */
export async function exportPhoto({ bitmap, meta, deepen }, edits, settings) {
  if (!FORMATS[settings.format]?.deep) return exportNormal({ bitmap, meta }, edits, settings);
  // RAW holds more than the 10 bits it is edited in, so it is decoded again.
  const again = bitmap.deep ? null : (await deepen?.())?.bitmap, full = again ?? bitmap;
  try {
    const { adj, geo, masks, spots } = edits, { metaMode, colours } = settings, size = { w: full.width, h: full.height }, scale = scaleWith(edits, settings.scale, size.w, size.h), g = placed(geo, size.w, size.h, adj);
    const { blob, ext, known } = await exportTiff({
      bitmap: full, scale, colours, manifest: settings.manifest, adj: { ...adj, masks, spots }, map: mapOf(g, size), size: outputSize(g, size.w, size.h),
      meta: metaMode === 'strip' ? null : meta, location: metaMode === 'all',
    });
    const kept = metaMode === 'strip' ? '' : !known ? 'none' : metaMode === 'all' && describe(meta).location ? 'location' : '';
    return { blob, ext, kept, smaller: size.w < bitmap.width };
  } finally { again?.close(); }
}

async function exportNormal({ bitmap, meta }, { adj, geo, masks, spots, code }, { format, quality, scale: most, metaMode, colours, manifest }) {
  const scale = scaleWith({ geo, code }, most, bitmap.width, bitmap.height);
  const g = placed(geo, bitmap.width, bitmap.height, adj);
  const { blob, ext, w, h } = await exportImage({
    bitmap, format, quality, scale, colours, adj: { ...adj, masks, spots },
    map: mapOf(g, { w: bitmap.width, h: bitmap.height }), size: outputSize(g, bitmap.width, bitmap.height),
  });
  const strip = metaMode === 'strip', exif = strip ? null : buildExif(meta, { location: metaMode === 'all', w, h });
  const kept = strip ? '' : !exif ? 'none' : metaMode === 'all' && describe(meta).location ? 'location' : '';
  if (!exif && !manifest) return { blob, ext, kept };
  let full = new Uint8Array(await blob.arrayBuffer());
  if (exif) full = embedExif(full, ext, exif, w, h);
  if (manifest) full = embedManifest(full, ext, manifest, w, h);
  return { blob: new Blob([full], { type: blob.type }), ext, kept };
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
