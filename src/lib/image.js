// Loading untrusted image files safely, entirely in the browser.
// Files are sniffed by their first bytes (not by name or claimed MIME type),
// size-limited, and decoded by the browser's own image decoder into an
// ImageBitmap. Nothing is sent anywhere; the page's CSP forbids network access.

export const MAX_FILE_BYTES = 200 * 1024 * 1024; // 200 MB
// iOS Safari caps canvases at ~16.7 MP; keep every canvas under that.
export const MAX_PIXELS = 16_777_216;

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
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  return null;
}

export class ImageError extends Error {}

/**
 * Decode a user-supplied File into an ImageBitmap no larger than the limits.
 * Returns { bitmap, name, format, downscaled, original: {w, h} }.
 */
export async function loadImage(file, maxTexture) {
  if (!(file instanceof Blob)) throw new ImageError('That is not a file.');
  if (file.size === 0) throw new ImageError('That file is empty.');
  if (file.size > MAX_FILE_BYTES) throw new ImageError('That file is over 200 MB.');

  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const format = sniff(head);
  if (!format) throw new ImageError('Not a supported image. Use JPEG, PNG, WebP, AVIF, GIF, BMP or HEIC (Safari).');

  let bitmap;
  try {
    // EXIF orientation is applied; the metadata itself is never kept.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ImageError(format === 'heic'
      ? 'This browser cannot decode HEIC. Try Safari, or convert to JPEG first.'
      : 'The image could not be decoded. It may be damaged.');
  }

  const original = { w: bitmap.width, h: bitmap.height };
  const scale = Math.min(1, maxTexture / original.w, maxTexture / original.h,
    Math.sqrt(MAX_PIXELS / (original.w * original.h)));
  if (scale < 1) {
    const w = Math.max(1, Math.floor(original.w * scale));
    const h = Math.max(1, Math.floor(original.h * scale));
    const smaller = await createImageBitmap(bitmap, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
    bitmap.close();
    bitmap = smaller;
  }

  return { bitmap, name: safeBaseName(file.name), format, downscaled: scale < 1, original };
}

/** A filename stem that is safe to offer as a download name. */
export function safeBaseName(name) {
  const stem = String(name || 'image').replace(/\.[^.]*$/, '');
  const clean = stem.normalize('NFKC').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-');
  return clean.slice(0, 80) || 'image';
}
