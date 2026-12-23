import { createRenderer } from './renderer.js';

export const FORMATS = {
  jpeg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG', lossy: true },
  png: { mime: 'image/png', ext: 'png', label: 'PNG', lossy: false },
  webp: { mime: 'image/webp', ext: 'webp', label: 'WebP', lossy: true },
};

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
    r.draw(w, h, map, adj);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (f.mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(glCanvas, 0, 0);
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
