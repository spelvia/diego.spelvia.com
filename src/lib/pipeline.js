// Pipelines (`kind: Pipeline`): one photo through several jobs, each on the finished
// picture of another. This draws them, small for the canvas and whole for files, and
// says where the boxes go. What a job does to a photo comes from the engine.
import { applyJob, readPipeline, toName, updatePipeline } from '../engine/index.js';
import { toMask } from './code.js';
import { exportPhoto, mapOf, placed, strips } from './exporter.js';
import { freshGeo, outputSize, readyGeo, scaleOf, smallerSize, sourceMap, toGeo } from './geometry.js';
import { cleanLook, NEUTRAL_LOOK } from './presets.js';
import { createRenderer } from './renderer.js';

const loadFrom = (shelf) => (p) => (Object.hasOwn(shelf, p) ? shelf[p] : null);

export const readPipe = (text, file, shelf) => readPipeline(text, { file, load: loadFrom(shelf) });
/** The text with one job changed, or null: { from }, { off }, { use, values }, { add: { from, file } }, { remove }, { output } or { removeOutput }. */
export const changeJob = (text, file, shelf, job, changes) => updatePipeline(text, job, changes, { file, load: loadFrom(shelf) });

/** The jobs from the photo to this one, itself included. */
export function chainOf(jobs, name) {
  const out = [];
  for (let j = jobs.find((o) => o.name === name); j && out.length <= jobs.length; j = jobs.find((o) => o.name === j.from)) out.unshift(j);
  return out;
}
/** A file as the pipeline in `file` names it: from its own folder. */
export function pathFrom(file, path) {
  const here = file.split('/').slice(0, -1), there = path.split('/');
  while (here.length && there.length > 1 && here[0] === there[0]) { here.shift(); there.shift(); }
  return [...here.map(() => '..'), ...there].join('/');
}
/** A name nobody has yet, like the file: "mono", "mono-2". */
export function freeName(taken, like) {
  const base = toName(like.split('/').at(-1).replace(/\.ya?ml$/i, '')).slice(0, 40).replace(/-+$/, '') || 'job';
  for (let i = 1; ; i++) { const n = i > 1 ? `${base}-${i}` : base; if (!taken.some((o) => o.name === n)) return n; }
}
/** Whether `name` could build on `from` without a circle. */
export const canFollow = (jobs, name, from) => from === null || !chainOf(jobs, from).some((j) => j.name === name);

const NOTHING = () => ({ adj: { ...NEUTRAL_LOOK, process: 2 }, geo: freshGeo(), masks: [], longSide: 0 });
/** Why no pipeline can be drawn on this photo, or ''. A RAW file has other colours for each process. */
export const whyNot = (bitmap) => (bitmap.data && bitmap.space !== 'wide' ? 'This RAW photo is still drawn with the old processing. Press "Use the new processing" at the bottom of Edit in Manual, then come back.' : '');
/**
 * What a job does to a picture of w×h, as if the photo had not been made smaller to open it: { runs, errors, edits: { adj, geo, masks, longSide } }.
 * edits is null when it is off or has mistakes.
 */
export function jobOn(text, file, shelf, job, facts, { w, h }) {
  const photo = { ...facts, width: w, height: h }, r = applyJob(text, job.name, { file, photo, load: loadFrom(shelf) });
  if (!r.look || !r.runs) return { runs: r.runs, errors: r.errors, edits: null };
  return { runs: true, errors: [], edits: {
    adj: { ...cleanLook(r.look), process: 2 }, geo: toGeo(r.look.geometry ?? {}), longSide: r.look.geometry?.longSide ?? 0,
    masks: r.masks.map((m, i) => ({ ...toMask({ ...m, look: { ...m.look, process: 2 } }, job.use[m.file].file, photo), id: `job-${i}` })),
  } };
}
/** The size of the picture that a job makes of one of w×h. */
export function sizeAfter({ geo, longSide }, { w, h }) {
  const full = outputSize(readyGeo(geo, w, h), w, h);
  return smallerSize(full, scaleOf(geo, longSide, w, h));
}

// ---- small pictures for the canvas ----------------------------------------------

const LONG = 900;
/** A picture of a job, to draw on again: RGB, with the sRGB curve in the colours of Rec. 2020. */
const finished = (deep, width, height) => ({ width, height, deep, space: 'wide', finished: true, close() {} });
/** The same from 16-bit RGBA with the bottom row first. */
function picture(px, w, h) {
  const deep = new Uint16Array(w * h * 3);
  for (let y = 0, to = 0; y < h; y++) for (let x = 0, from = (h - 1 - y) * w * 4; x < w; x++, from += 4, to += 3) { deep[to] = px[from]; deep[to + 1] = px[from + 1]; deep[to + 2] = px[from + 2]; }
  return finished(deep, w, h);
}

/**
 * Draws the jobs of a pipeline on a photo, small. Only what changed is drawn again.
 * original: the size of the photo in its file. colours: 'p3' on a screen that has them, for a
 * photo that has them.
 */
export function createPipe({ bitmap, original }, facts, colours = 'srgb') {
  const problem = whyNot(bitmap);
  if (problem) throw new Error(problem);
  const gl = document.createElement('canvas'), renderer = createRenderer(gl);
  if (!renderer.deep) { renderer.destroy(); throw new Error('This browser cannot draw 16 bits per colour, which pipelines need.'); }
  const first = { key: 'photo', size: original ?? { w: bitmap.width, h: bitmap.height }, source: bitmap };
  let last = new Map(), kept = last, loaded = null, gone = false; // last: from the last time all was drawn

  /** The picture that `edits` make of `from`: { key, size, source, canvas }. */
  function draw(from, edits, key) {
    const { w: W, h: H } = from.size, size = sizeAfter(edits, from.size), k = Math.min(1, LONG / Math.max(size.w, size.h));
    const w = Math.max(1, Math.round(size.w * k)), h = Math.max(1, Math.round(size.h * k)), g = readyGeo(edits.geo, W, H);
    const adj = { ...edits.adj, masks: edits.masks, spots: [] }, map = sourceMap(g, g.crop, { w: W, h: H });
    if (loaded !== from.key) { renderer.upload(from.source, W / H, 2); loaded = from.key; }
    const px = renderer.drawDeep(w, h, map, adj, { colours: 'wide' }), seen = renderer.drawDeep(w, h, map, adj, { colours });
    if (gl.width === 0 || renderer.gl.isContextLost()) throw new Error('This device ran out of graphics memory.');
    const canvas = document.createElement('canvas'), options = { colorSpace: colours === 'p3' ? 'display-p3' : 'srgb' };
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', options), img = ctx.createImageData(w, h, options);
    for (let y = 0; y < h; y++) for (let i = 0, a = y * w * 4, b = (h - 1 - y) * w * 4; i < w * 4; i++) img.data[a + i] = seen[b + i] / 257;
    ctx.putImageData(img, 0, 0);
    return { key, size, source: picture(px, w, h), canvas };
  }

  return {
    /**
     * Every job: calls show(name, { size, canvas, runs, errors }) as each is ready; null is the
     * photo itself. Stops when over() says there is something newer, and resolves to false then.
     * One call at a time.
     */
    async run(text, file, shelf, jobs, show, over = () => false) {
      const done = new Map(), next = new Map();
      const get = (from, edits, key) => { const p = kept.get(key) ?? next.get(key) ?? draw(from, edits, key); next.set(key, p); return p; };
      const start = { ...get(first, NOTHING(), 'start'), size: first.size };
      show(null, { ...start, runs: true, errors: [] });
      const waiting = [...jobs];
      while (waiting.length) {
        const i = waiting.findIndex((j) => j.from === null || done.has(j.from));
        if (i < 0) break;
        const [job] = waiting.splice(i, 1), from = job.from === null ? null : done.get(job.from), size = (from ?? first).size;
        const { runs, errors, edits } = jobOn(text, file, shelf, job, facts, size);
        // Jobs on the photo itself start from all of it, not from the small copy.
        const p = edits ? get(from ?? first, edits, `${from?.key ?? 'photo'}>${JSON.stringify(edits)}`) : from;
        done.set(job.name, p);
        show(job.name, { ...(p ?? start), runs, errors });
        await new Promise((r) => setTimeout(r)); // the page stays alive
        if (gone) return false;
        if (over()) { kept = new Map([...last, ...next]); return false; }
      }
      kept = last = next; // what nobody needs any more goes
      return true;
    },
    destroy() { gone = true; kept = last = new Map(); renderer.destroy(); gl.width = gl.height = 0; },
  };
}

// ---- files ----------------------------------------------------------------------

/** One job at full size, as a picture for the next one. */
async function whole(bitmap, edits) {
  const from = { w: bitmap.width, h: bitmap.height }, g = placed(edits.geo, from.w, from.h, edits.adj), end = sizeAfter(edits, from);
  const canvas = document.createElement('canvas'), r = createRenderer(canvas);
  try {
    r.upload(bitmap, undefined, 2);
    const deep = new Uint16Array(end.w * end.h * 3);
    await strips(r, { map: mapOf(g, from), size: outputSize(g, from.w, from.h), adj: { ...edits.adj, masks: edits.masks, spots: [] }, colours: 'wide' }, end, (rows, y) => {
      for (let i = 0, to = y * end.w * 3; i < rows.length; i += 4, to += 3) { deep[to] = rows[i]; deep[to + 1] = rows[i + 1]; deep[to + 2] = rows[i + 2]; }
    });
    return finished(deep, end.w, end.h);
  } finally { r.destroy(); canvas.width = canvas.height = 0; }
}

const KEEP = { nothing: 'strip', 'no-location': 'noloc', all: 'all' };
/**
 * The files of a pipeline: calls take(output, { blob, ext, kept }) for each of `outputs`.
 * photo: { bitmap, meta, original }, see loadImage(). Each job is drawn once, and its
 * picture (6 bytes per pixel) is dropped as soon as nothing is left to draw on it.
 */
export async function exportPipe({ bitmap, meta, original }, { text, file, shelf, facts, pipeline, outputs = pipeline.outputs }, take) {
  const problem = whyNot(bitmap);
  if (problem) throw new Error(problem);
  const own = (bitmap.space ?? 'srgb') === 'srgb' ? 'srgb' : 'p3', needed = new Set(outputs.flatMap((o) => chainOf(pipeline.jobs, o.from)));
  /** One job (null: the photo) on `at.from`, then all that comes after it. size: as in jobOn(). */
  async function walk(at) {
    const names = [at.name], after = []; // a job that is off is the same picture as the one before it
    for (const name of names) for (const job of needed) if (job.from === name) {
      const { runs, errors, edits } = jobOn(text, file, shelf, job, facts, at.size);
      if (errors.length) throw new Error(`${job.name}: ${errors[0].message}`);
      if (runs) after.push({ name: job.name, edits, size: sizeAfter(edits, at.size) }); else names.push(job.name);
    }
    const { adj, geo, masks, longSide } = at.edits;
    for (const o of outputs) if (names.includes(o.from)) {
      const limits = [longSide, o.longSide].filter((n) => n > 0), code = { geometry: limits.length ? { longSide: Math.min(...limits) } : {} };
      take(o, await exportPhoto({ bitmap: at.from, meta }, { adj, geo, masks, spots: [], code }, { format: o.format, quality: o.quality / 100, scale: 1, metaMode: KEEP[o.keep], colours: o.colours ?? own }));
    }
    if (!after.length) return;
    let made = at.name === null ? at.from : await whole(at.from, at.edits);
    at.from = null;
    while (after.length) {
      const next = { ...after.shift(), from: made };
      if (!after.length) made = null;
      await walk(next);
    }
  }
  await walk({ name: null, from: bitmap, edits: NOTHING(), size: original ?? { w: bitmap.width, h: bitmap.height } });
}

// ---- where the boxes go ----------------------------------------------------------

export const BOX = { w: 148, job: 146, out: 52, gapX: 52, gapY: 22 };
/**
 * Boxes from left to right: [{ id, kind: 'photo' | 'job' | 'out', name, from, depth, x, y, w, h }].
 * from: the id of the box before it. moved: { id: [x, y] }, where someone dragged them.
 */
export function arrange({ jobs, outputs }, moved = {}) {
  const boxes = [{ id: 'photo', kind: 'photo', name: 'Photo', from: null }, ...jobs.map((j) => ({ id: `job-${j.name}`, kind: 'job', name: j.name, from: j.from === null ? 'photo' : `job-${j.from}`, job: j })),
    ...outputs.map((o) => ({ id: `out-${o.name}`, kind: 'out', name: o.name, from: `job-${o.from}`, output: o }))];
  const list = [];
  /** Puts a box and what follows it below y; returns where the next one can start. */
  const put = (box, depth, y) => {
    const h = box.kind === 'out' ? BOX.out : BOX.job, after = boxes.filter((b) => b.from === box.id), me = { ...box, depth, w: BOX.w, h };
    list.push(me);
    let next = y;
    const mids = after.map((b) => { const at = list.length; next = put(b, depth + 1, next); return list[at].y + list[at].h / 2; });
    const mid = mids.length ? (mids[0] + mids.at(-1)) / 2 : y + h / 2;
    me.x = 16 + depth * (BOX.w + BOX.gapX);
    me.y = Math.max(y, Math.round(mid - h / 2));
    return Math.max(next, me.y + h + BOX.gapY);
  };
  put(boxes[0], 0, 16);
  return list.map((b) => { const m = moved[b.id]; return Array.isArray(m) && m.every((n) => Number.isFinite(n) && n >= 0 && n < 1e4) ? { ...b, x: m[0], y: m[1] } : b; });
}

const KEY = 'pandora.canvas';
/** Where boxes were dragged to, by file. Only to look at: it is not in the file. */
export function loadPlaces(storage, file) {
  try { const v = JSON.parse(storage.getItem(KEY)); return v && Object.hasOwn(v, file) && v[file] && typeof v[file] === 'object' ? v[file] : {}; } catch { return {}; }
}
export function storePlaces(storage, file, places) {
  try {
    const { [file]: _, ...rest } = JSON.parse(storage.getItem(KEY)) ?? {}, all = Object.entries({ ...rest, ...(Object.keys(places).length && { [file]: places }) }).slice(-30);
    storage.setItem(KEY, JSON.stringify(Object.fromEntries(all)));
  } catch { /* storage blocked: they go back next time */ }
}
