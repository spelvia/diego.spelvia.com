// Work on many photos: the same edits, and exporting them together.
import { FORMATS, exportPhoto } from './exporter.js';
import { factsOf, mixCode } from './code.js';
import { manifestFor } from './manifest.js';
import { NEUTRAL_LOOK } from './presets.js';
import { freshGeo, readyGeo } from './geometry.js';
import { inspect, loadImage, outputName, safeBaseName } from './image.js';
import { createProxy } from './proxy.js';
import { createZips } from './zip.js';

/** `to` with the chosen parts of `from`: what = { look, crop, lens, masks, spots }. How a RAW photo starts (develop) stays that of `to`. */
export const withParts = (to, from, what) => ({
  ...to,
  ...(what.look && { adj: from.adj, applied: from.applied }),
  code: mixCode(to, from, what),
  geo: { ...(what.crop ? from.geo : to.geo), lens: (what.lens ? from : to).geo.lens },
  ...(what.masks && { masks: from.masks }),
  ...(what.spots && { spots: from.spots }),
});

/** A small picture of a photo with edits, from its small unedited picture when there is one. */
export async function thumbWith(base, file, edits, maxTex) {
  const small = base ?? (await inspect(file)).thumb;
  const bitmap = small ? await createImageBitmap(small) : (await loadImage(file, maxTex, { process: edits.adj.process, develop: edits.develop })).bitmap;
  let proxy;
  try {
    proxy = await createProxy(bitmap);
    const look = { ...edits.adj, masks: edits.masks, spots: edits.spots };
    return { base: small ?? await proxy.thumb(freshGeo(), NEUTRAL_LOOK), thumb: await proxy.thumb(readyGeo(edits.geo, bitmap.width, bitmap.height), look) };
  } finally { proxy?.destroy(); bitmap.close(); }
}

/**
 * Export photos one after the other, so only one is in memory at full size.
 *   get(p): { file, edits }    keep(stem, ext, blob): called for each result
 * settings.store: also put each photo's manifest in its file.
 * onsmaller(): called when a photo did not fit this device at full size.
 * Returns the names that failed, each with the reason. Stops when stopped() is true.
 */
export async function exportEach(photos, { get, keep, settings, maxTex, onprogress, stopped, onsmaller = () => {} }) {
  const failed = [];
  for (const [i, p] of photos.entries()) {
    if (stopped()) break;
    onprogress(i);
    let loaded;
    try {
      const saved = await get(p);
      if (!saved) throw new Error('It is no longer in this browser\'s storage.');
      loaded = await loadImage(saved.file, maxTex, { deep: FORMATS[settings.format]?.deep, process: saved.edits.adj.process, develop: saved.edits.develop });
      if (stopped()) break;
      const stem = outputName(saved.edits.outName) || `${safeBaseName(p.name)}-pandora`;
      const manifest = settings.store ? (await manifestFor(saved.file, p.name, loaded, await factsOf(saved.file, { loaded }), saved.edits, settings, stem)).text : undefined;
      const { blob, ext } = await exportPhoto(loaded, saved.edits, { ...settings, manifest });
      await keep(stem, ext, blob);
      if (loaded.downscaled) onsmaller();
    } catch (e) { failed.push([p.name, e?.message || 'Export failed.']); } finally { loaded?.bitmap.close(); }
  }
  return failed;
}

/** The same into ZIP files, see zip.js. A stopped export leaves out the unfinished one. */
export async function exportZips(photos, { limit, onzip, ...rest }) {
  let count = 0;
  const zips = createZips(limit, (blob, n) => { count = n; onzip(blob, n); });
  const failed = await exportEach(photos, { ...rest, keep: zips.add });
  if (!rest.stopped()) zips.flush();
  return { failed, zips: count };
}
