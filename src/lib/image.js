// Loading untrusted image files safely, entirely in the browser.
// Files are sniffed by their first bytes (not by name or claimed MIME type),
// size-limited, and decoded by the browser's own image decoder into an
// ImageBitmap. Nothing is sent anywhere; the page's CSP forbids network access.

import { manifestIn } from './embed.js';
import { orientation, readMetadata, takenAt } from './metadata.js';
import { findPreview } from './preview.js';
import { coloursOf } from './profile.js';

export const MAX_FILE_BYTES = 200 * 1024 * 1024; // 200 MB
// Phones and tablets have little memory, and iOS Safari caps canvases at ~16.7 MP.
// Computers open photos at full size; past 64 MP, memory gets tight there too.
export const SMALL_PIXELS = 16_777_216, FULL_PIXELS = 64_000_000;
let small = false;
/** From now on, until a reload: this device could not hold a full-size photo. */
export const staySmall = () => { small = true; };
export function pixelLimit() {
  // Brave reports a made-up amount of memory, to make visitors harder to tell apart.
  const little = !navigator.brave && navigator.deviceMemory < 8;
  return small || little || matchMedia('(pointer: coarse)').matches ? SMALL_PIXELS : FULL_PIXELS;
}

// Extensions for the file picker; the bytes decide what a file really is.
export const RAW_EXTENSIONS = ['dng', 'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'sr2', 'srf', 'raf', 'orf', 'rw2', 'raw', 'pef', 'srw', 'x3f', 'iiq', '3fr', 'fff', 'erf', 'rwl', 'mos', 'kdc', 'dcr', 'mef', 'gpr'];

const startsWith = (b, sig, at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

/** Identify an image format from its magic bytes, or return null. */
export function sniff(bytes) {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') return 'gif';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'webp';
  if (startsWith(bytes, [0x42, 0x4d])) return 'bmp';
  if (ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (brand === 'crx ') return 'raw'; // Canon CR3
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  // Camera RAW. Most are TIFF inside; LibRaw decides whether it can read them.
  if (ascii(bytes, 0, 8) === 'FUJIFILM') return 'raw';
  if (ascii(bytes, 0, 4) === 'FOVb') return 'raw';
  if (['II*\0', 'MM\0*', 'IIU\0', 'IIRO', 'IIRS', 'MMOR'].includes(ascii(bytes, 0, 4))) return 'raw';
  if (ascii(bytes, 6, 14) === 'HEAPCCDR') return 'raw';
  return null;
}

export class ImageError extends Error {}

/** Check a user-supplied file and return its format; throws an ImageError to show. */
export async function identify(file) {
  if (!(file instanceof Blob)) throw new ImageError('That is not a file.');
  if (file.size === 0) throw new ImageError('That file is empty.');
  if (file.size > MAX_FILE_BYTES) throw new ImageError('That file is over 200 MB.');
  const format = sniff(new Uint8Array(await file.slice(0, 32).arrayBuffer()));
  if (!format) throw new ImageError('Not a supported image. Use JPEG, PNG, WebP, AVIF, GIF, BMP, HEIC (Safari) or camera RAW.');
  return format;
}

const undecodable = (format) => new ImageError(format === 'heic'
  ? 'This browser cannot decode HEIC. Try Safari, or convert to JPEG first.'
  : 'The image could not be decoded. It may be damaged.');

/** The JPEG preview inside a RAW file and the clockwise turn that makes it upright, or null. */
function previewOf(bytes, meta) {
  const preview = findPreview(bytes);
  if (!preview) return null;
  // Many cameras note only in the RAW file itself that it was held sideways.
  const turn = orientation(readMetadata(preview, 'jpeg')) ? 0 : { 3: 180, 6: 90, 8: 270 }[orientation(meta)] ?? 0;
  return { preview, turn };
}

/** Draw a bitmap at w×h, turned clockwise, onto a new canvas. */
function drawTurned(b, w, h, turn, space) {
  const c = document.createElement('canvas'), side = turn % 180 !== 0;
  c.width = side ? h : w; c.height = side ? w : h;
  const x = c.getContext('2d', { colorSpace: space === 'p3' ? 'display-p3' : 'srgb' });
  x.imageSmoothingQuality = 'high';
  x.translate(c.width / 2, c.height / 2); x.rotate(turn * Math.PI / 180);
  x.drawImage(b, -w / 2, -h / 2, w, h);
  return c;
}

/** Longest side of the pictures in the filmstrip. */
export const THUMB = 320;

/**
 * What the filmstrip needs of a file, without opening it fully: { thumb, taken }.
 * RAW files use the preview inside them; thumb is null when there is none.
 */
export async function inspect(file) {
  const format = await identify(file), all = new Uint8Array(await file.arrayBuffer()), meta = readMetadata(all, format);
  return { thumb: await makeThumb(file, format, all, meta), taken: takenAt(meta) };
}
/** Only the date, for photos added before dates were noted. */
export async function dateOf(file) {
  try { return takenAt(readMetadata(new Uint8Array(await file.arrayBuffer()), await identify(file))); } catch { return 0; }
}

async function makeThumb(file, format, all, meta) {
  let source = file, turn = 0;
  if (format === 'raw') {
    const found = previewOf(all, meta);
    if (!found) return null;
    ({ turn } = found);
    source = new Blob([found.preview]);
  }
  let b;
  try { b = await createImageBitmap(source, { imageOrientation: 'from-image' }); } catch {
    if (format === 'raw') return null;
    throw undecodable(format);
  }
  const k = Math.min(1, THUMB / Math.max(b.width, b.height)), w = Math.max(1, Math.round(b.width * k)), h = Math.max(1, Math.round(b.height * k));
  const c = drawTurned(b, w, h, turn);
  b.close();
  return toJpeg(c);
}
export const toJpeg = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));

/**
 * Decode a user-supplied File into an ImageBitmap no larger than the limits.
 * Returns { bitmap, name, format, meta, downscaled, original: {w, h}, note }.
 * For RAW files `bitmap` is decoded 10-bit data that the renderer also takes, or
 * all 16 bits when `deep`: twice the memory, so only for the length of an export.
 * process: the one it will be drawn with. For 2, RAW keeps every colour the camera
 * saw; bitmap.space says which colours a photo has: 'srgb', 'p3' or 'wide'.
 * develop: how RAW starts in process 2, see light.js. bitmap.develop says it too.
 * manifest: the text of the one stored in it, or null; nothing is done with it here.
 * deepen(): the same RAW photo again, that way.
 */
export async function loadImage(file, maxTexture, { deep = false, process = 1, develop = 1 } = {}) {
  const format = await identify(file);
  const all = new Uint8Array(await file.arrayBuffer()), meta = readMetadata(all, format);
  if (format === 'raw') return { ...await loadRaw(file, maxTexture, meta, { deep, process, develop }), manifest: manifestIn(all) };

  let bitmap;
  try {
    // EXIF orientation is applied; the metadata itself is never kept.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw undecodable(format);
  }

  const original = { w: bitmap.width, h: bitmap.height };
  const scale = Math.min(1, maxTexture / original.w, maxTexture / original.h,
    Math.sqrt(pixelLimit() / (original.w * original.h)));
  if (scale < 1) {
    const w = Math.max(1, Math.floor(original.w * scale));
    const h = Math.max(1, Math.floor(original.h * scale));
    const smaller = await createImageBitmap(bitmap, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
    bitmap.close();
    bitmap = smaller;
  }
  bitmap.space = await coloursOf(all, format);

  return { bitmap, name: safeBaseName(file.name), format, meta, manifest: manifestIn(all), downscaled: scale < 1, original };
}

/** A filename stem that is safe to offer as a download name. */
export function safeBaseName(name) {
  const stem = String(name || 'image').replace(/\.[^.]*$/, '');
  const clean = stem.normalize('NFKC').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-');
  return clean.slice(0, 80) || 'image';
}

/**
 * Clean a typed file name, without its extension. Letters of any script,
 * spaces and dots are fine; path separators, control and invisible characters
 * are not. Returns '' when nothing usable is left.
 */
export function outputName(name) {
  return String(name ?? '').normalize('NFC')
    .replace(/[\p{C}\\/:*?"<>|]/gu, '')
    .trim()
    .replace(/\.(jpe?g|png|webp|tiff?)$/i, '')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 120);
}

const RAW_TIMEOUT = 120_000;

/** Run the RAW worker once. It is terminated afterwards, which frees its memory. */
function decodeRaw(buffer, maxTexture, deep, wide, develop) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(__RAW_WORKER__, { type: 'module' });
    const timer = setTimeout(() => finish(reject, new ImageError('Decoding this RAW file took too long.')), RAW_TIMEOUT);
    const finish = (fn, value) => { clearTimeout(timer); worker.terminate(); fn(value); };
    worker.onerror = (e) => { e.preventDefault(); finish(reject, new ImageError('The RAW decoder could not start. Reload the page and try again.')); };
    worker.onmessage = ({ data }) => {
      if (data.ready) worker.postMessage({ buffer, maxTexture, maxPixels: pixelLimit(), deep, wide, develop }, [buffer]);
      else if (data.out) finish(resolve, data.out);
      else finish(reject, new ImageError('This RAW file could not be decoded. It may be damaged, or from a camera that is not supported.'));
    };
  });
}

async function loadRaw(file, maxTexture, meta, { deep = false, process = 1, develop = 1 } = {}) {
  const wide = process === 2, out = await decodeRaw(await file.arrayBuffer(), maxTexture, deep, wide, develop).catch(async (error) => {
    // Many cameras' newest formats fail before LibRaw gets to their preview.
    const found = previewOf(new Uint8Array(await file.arrayBuffer()), meta);
    if (!found) throw error;
    return found;
  });
  if (out.preview) {
    // The sensor data cannot be read; use the camera's JPEG.
    const loaded = await loadImage(new File([out.preview], file.name), maxTexture);
    if (out.turn) {
      const b = loaded.bitmap;
      loaded.bitmap = await createImageBitmap(drawTurned(b, b.width, b.height, out.turn, b.space));
      loaded.bitmap.space = b.space;
      b.close();
      if (out.turn !== 180) loaded.original = { w: loaded.original.h, h: loaded.original.w };
    }
    return { ...loaded, meta: meta ?? loaded.meta, note: 'This RAW file could not be decoded, so the preview JPEG inside it was opened instead.' };
  }
  const { width, height, base, original } = out;
  return {
    bitmap: { width, height, data: out.data, deep: out.deep, base, space: wide ? 'wide' : 'srgb', develop: wide ? develop : 1, close() { this.deep = null; } },
    deepen: () => loadRaw(file, maxTexture, meta, { deep: true, process, develop }),
    name: safeBaseName(file.name), format: 'raw', ext: file.name.match(/\.(\w{2,4})$/)?.[1].toLowerCase(), meta, original,
    downscaled: width * height < original.w * original.h * 0.98,
  };
}
