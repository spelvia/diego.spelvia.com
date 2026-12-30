// Pipelines (`kind: Pipeline`): one photo through several jobs, each on the finished
// picture of another, or on two of them put together. This draws them, small for the canvas
// and whole for files, and says where the boxes go. What a job does to a photo comes from the engine.
import { applyJob, readPipeline, toName, updatePipeline } from '../engine/index.js';
import { blend, sizesDiffer } from './blend.js';
import { toMask } from './code.js';
import { NO_ROOM, STRIP, drawStrip, exportPhoto, mapOf, placed, strips } from './exporter.js';
import { freshGeo, isWarped, outputSize, readyGeo, scaleOf, smallerSize, sourceMap, toGeo } from './geometry.js';
import { letGo } from './pixels.js';
import { cleanLook, NEUTRAL_LOOK } from './presets.js';
import { hasDetail, looksAround } from './process2.js';
import { createRenderer } from './renderer.js';

const loadFrom = (shelf) => (p) => (Object.hasOwn(shelf, p) ? shelf[p] : null);

export const readPipe = (text, file, shelf) => readPipeline(text, { file, load: loadFrom(shelf) });
/** The text with one job changed, or null: { from }, { off }, { use, values }, for a blend { with, amount, mask }, { add: { from, file } }, { add: { from, with, amount } }, { remove }, { output } or { removeOutput }. */
export const changeJob = (text, file, shelf, job, changes) => updatePipeline(text, job, changes, { file, load: loadFrom(shelf) });

/** What a job starts from: names of jobs, null for the photo. A blend has two, the one on top last. */
export const inputsOf = (job) => (job.blend ? [job.from, job.blend.with] : [job.from]);
/**
 * The jobs that this one needs, each after those it starts from, and itself last. Whole pictures
 * are large, so few should wait at a time: of two inputs, the one that needs more itself comes first.
 */
export function chainOf(jobs, name) {
  const out = new Set(), seen = new Set(), known = new Map();
  /** How many pictures there are at a time to make this one. */
  const needs = (n) => {
    if (n === null) return 0;
    if (!known.has(n)) { known.set(n, 1); const j = jobs.find((o) => o.name === n); if (j) known.set(n, Math.max(1, ...inputsOf(j).map(needs).sort((a, b) => b - a).map((v, i) => v && v + i))); }
    return known.get(n);
  };
  const visit = (n) => { const j = jobs.find((o) => o.name === n); if (!j || seen.has(j)) return; seen.add(j); inputsOf(j).sort((a, b) => needs(b) - needs(a)).forEach(visit); out.add(j); };
  visit(name);
  return [...out];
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
/** Why no pipeline can be drawn on this photo, or ''. A RAW file has other colours for each process, and other light for older edits. The app opens it anew for a pipeline. */
export const whyNot = (bitmap) => (bitmap.data && !(bitmap.space === 'wide' && bitmap.develop === 2) ? 'This RAW photo is open for the old processing, which a pipeline does not use. Open the photo again.' : '');
/**
 * What a job does to a picture of w×h, as if the photo had not been made smaller to open it: { runs, errors, edits: { adj, geo, masks, longSide } }.
 * edits is null when it is off or has mistakes. A blend has `mix` in place of edits: { amount, mask }.
 */
export function jobOn(text, file, shelf, job, facts, { w, h }) {
  const photo = { ...facts, width: w, height: h }, r = applyJob(text, job.name, { file, photo, load: loadFrom(shelf) });
  if (!r.look || !r.runs) return { runs: r.runs, errors: r.errors, edits: null };
  const masks = r.masks.map((m, i) => ({ ...toMask({ ...m, look: { ...m.look, process: 2 } }, (job.blend ? job.blend.mask : job.use[m.file]).file, photo), id: `job-${i}` }));
  if (job.blend) return { runs: true, errors: [], edits: null, mix: { amount: job.blend.amount, mask: masks[0] ?? null } };
  return { runs: true, errors: [], edits: {
    adj: { ...cleanLook(r.look), process: 2 }, geo: toGeo(r.look.geometry ?? {}), longSide: r.look.geometry?.longSide ?? 0, masks,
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

  /** Two of those pictures as one. */
  async function mixed(a, b, mix, key) {
    const { width, height } = a.source, both = { key, size: a.size, source: finished(await blend(a.source, b.source, mix), width, height) };
    return { ...draw(both, NOTHING(), key), source: both.source };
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
        const i = waiting.findIndex((j) => inputsOf(j).every((n) => n === null || done.has(n)));
        if (i < 0) break;
        const [job] = waiting.splice(i, 1), from = job.from === null ? null : done.get(job.from), size = (from ?? first).size;
        let { runs, errors, edits, mix } = jobOn(text, file, shelf, job, facts, size);
        // Jobs on the photo itself start from all of it, not from the small copy.
        let p = edits ? get(from ?? first, edits, `${from?.key ?? 'photo'}>${JSON.stringify(edits)}`) : from;
        if (mix) {
          const a = from ?? start, b = job.blend.with === null ? start : done.get(job.blend.with) ?? start, wrong = sizesDiffer(a.size, b.size);
          if (wrong) errors = [{ message: wrong }];
          else { const key = `${a.key}+${b.key}>${JSON.stringify(mix)}`; p = kept.get(key) ?? next.get(key) ?? await mixed(a, b, mix, key); next.set(key, p); }
          if (gone) return false;
        }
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

// A whole picture takes 6 bytes per pixel. So where it can, this works in strips: the first strip
// of every picture, then the second one, and none of them is ever there as a whole.

const looksOf = ({ adj, masks }) => [adj, ...masks.map((m) => m.adj)];
/** Whether each pixel of a picture with `edits` comes from the one at the same place, and from nothing around it. */
export function inPlace(edits) {
  const { rot, fh, fv, angle, crop, lens } = edits.geo;
  return !rot && !fh && !fv && !angle && !isWarped(edits.geo) && !lens.purple && !lens.green && !crop.x && !crop.y && crop.w === 1 && crop.h === 1
    && !looksOf(edits).some((a) => hasDetail(a) || looksAround(a));
}

/**
 * In which order to make pictures and files, so that few pictures are there as a whole, and not for long.
 * all: [{ needs, strips, file }], each after those it needs. strips: strips of those are enough to make it.
 * Returns steps: [{ make, parts, reads, free }]. make: a file, or a picture that is needed as a whole. parts: what
 * is made along with it, in strips. reads: the whole pictures it takes. free: those of them that nobody needs after it.
 */
export function planOf(all) {
  const goal = new Map(); // what each one is made for: itself, or the one step that uses it
  for (const p of [...all].reverse()) {
    const users = all.filter((u) => goal.has(u) && u.needs.includes(p)), goals = new Set(users.map((u) => goal.get(u)));
    if (p.file || users.length) goal.set(p, p.file || !p.strips || goals.size > 1 || users.some((u) => !u.strips) ? p : goal.get(users[0]));
  }
  const left = all.filter((p) => goal.get(p) === p).map((make) => {
    const parts = all.filter((p) => p !== make && goal.get(p) === make);
    return { make, parts, reads: [...new Set([...parts, make].flatMap((p) => p.needs))].filter((p) => goal.get(p) === p) };
  });
  const steps = [], done = new Set(), ready = (s) => s.reads.every((p) => done.has(p));
  while (left.length) {
    const file = left.findIndex((s) => s.make.file && ready(s)), [s] = left.splice(file < 0 ? left.findIndex(ready) : file, 1);
    done.add(s.make);
    steps.push({ ...s, free: s.reads.filter((p) => !left.some((o) => o.reads.includes(p))) });
  }
  return steps;
}

/** 16-bit RGBA without its last number. */
function toRgb(rgba, out) {
  for (let i = 0, to = 0; i < rgba.length; i += 4, to += 3) { out[to] = rgba[i]; out[to + 1] = rgba[i + 1]; out[to + 2] = rgba[i + 2]; }
}

const KEEP = { nothing: 'strip', 'no-location': 'noloc', all: 'all' };
/**
 * The files of a pipeline: calls take(output, { blob, ext, kept }) for each of `outputs`, as they are ready.
 * photo: { bitmap, meta, original }, see loadImage(). Each job is drawn once. What has a mistake is told after the rest.
 */
export async function exportPipe({ bitmap, meta, original }, { text, file, shelf, facts, pipeline, outputs = pipeline.outputs }, take) {
  const problem = whyNot(bitmap);
  if (problem) throw new Error(problem);
  const own = (bitmap.space ?? 'srgb') === 'srgb' ? 'srgb' : 'p3';

  /** A picture to draw, from another one, or from the photo when that is null. It gets `deep`, all its pixels, or `rows`, those of one strip. */
  function drawn(edits, from) {
    const at = from ?? { w: bitmap.width, h: bitmap.height }, { w, h } = sizeAfter(edits, at), geo = placed(edits.geo, at.w, at.h, edits.adj), size = outputSize(geo, at.w, at.h), map = mapOf(geo, at);
    const bakes = !map.exact && (geo.lens.purple || geo.lens.green || looksOf(edits).some(hasDetail)); // see the renderer: it needs a picture of its own
    return { from, w, h, how: { map, size, adj: { ...edits.adj, masks: edits.masks, spots: [] }, colours: 'wide', sharp: !map.exact },
      needs: from ? [from] : [], strips: w === size.w && h === size.h && (from ? inPlace(edits) : !bakes) }; // the photo is there as a whole
  }
  const photo = { ...drawn(NOTHING(), null), size: original ?? { w: bitmap.width, h: bitmap.height } }; // with the colours that jobs have
  const made = new Map([[null, photo]]); // by the name of the job; one that is off is the same picture as the one before it
  for (const job of new Set(outputs.flatMap((o) => chainOf(pipeline.jobs, o.from)))) {
    const from = made.get(job.from), top = job.blend && made.get(job.blend.with);
    if (from.error) { made.set(job.name, from); continue; }
    const { runs, errors, edits, mix } = jobOn(text, file, shelf, job, facts, from.size), wrong = errors[0]?.message ?? (mix && !top.error && (sizesDiffer(from.size, top.size) || sizesDiffer(from, top)));
    if (wrong) made.set(job.name, { error: `${job.name}: ${wrong}` });
    else if (!runs) made.set(job.name, from);
    else if (mix) made.set(job.name, top.error ? top : { mix, w: from.w, h: from.h, size: from.size, needs: [from, top], strips: true });
    else made.set(job.name, { ...drawn(edits, from === photo ? null : from), edits, size: sizeAfter(edits, from.size) });
  }
  // A file is drawn from what its job starts from, or from a blend.
  const files = outputs.map((o) => {
    const p = made.get(o.from), edits = p.edits ?? NOTHING(), from = p === photo ? null : p.edits ? p.from : p;
    return { file: o, error: p.error, edits, from, needs: from ? [from] : [], strips: inPlace(edits) };
  });

  /** The n rows from y on of a picture, of which at least that strip is there. */
  const rowsOf = (p, y, n) => (p.deep ? p.deep.subarray(y * p.w * 3, (y + n) * p.w * 3) : p.rows.subarray(0, n * p.w * 3));
  const drop = (p, next) => { if (p.deep !== next) letGo(p.deep); p.deep = null; };
  /** A picture from all of the one before it. last: nobody else needs that one. */
  async function whole(p, last) {
    const canvas = document.createElement('canvas'), r = createRenderer(canvas);
    try {
      r.upload(p.from ? finished(p.from.deep, p.from.w, p.from.h) : bitmap, undefined, 2);
      if (last && p.from.w * p.from.h === p.w * p.h) p.deep = p.from.deep; // that is on the graphics card now
      if (last) drop(p.from, p.deep);
      p.deep ??= new Uint16Array(p.w * p.h * 3);
      await strips(r, p.how, p, (rows, y) => toRgb(rows, p.deep.subarray(y * p.w * 3)));
    } finally { r.destroy(); canvas.width = canvas.height = 0; }
  }

  /** Calls work(strip, end): strip(y, n) makes the n rows from y on of all `parts`, and is for the first strip, then the next. end() is for after the last. */
  async function inStrips(parts, work) {
    const open = new Map(), spare = []; // a renderer for the photo and one for strips; memory for strips
    const rendererOf = ({ from }) => {
      if (!open.has(!from)) {
        const canvas = document.createElement('canvas');
        open.set(!from, { canvas, r: createRenderer(canvas) });
        open.get(!from).r.upload(from ? { ...finished(null, from.w, from.h), rows: true } : bitmap, undefined, 2);
      }
      return open.get(!from).r;
    };
    let rgba = null;
    const end = () => {
      const full = [...open.values()].some(({ r }) => r.full());
      for (const { r, canvas } of open.values()) { r.destroy(); canvas.width = canvas.height = 0; }
      for (const p of parts) { letGo(p.rows); p.rows = null; }
      [rgba, ...spare.splice(0)].forEach(letGo);
      open.clear();
      if (full) throw new Error(NO_ROOM);
    };
    try {
      await work(async (y, n) => {
        const users = parts.flatMap((p) => p.needs);
        for (const p of parts) {
          if (!p.deep) p.rows ??= spare.pop() ?? new Uint16Array(p.w * STRIP * 3);
          if (p.mix) {
            const [base, top] = p.needs.map((o) => ({ width: o.w, height: n, deep: rowsOf(o, y, n) }));
            await blend(base, top, p.mix, rowsOf(p, y, n), { y, of: p.h });
          } else {
            const r = rendererOf(p), all = (rgba ??= new Uint16Array(p.w * STRIP * 4)).subarray(0, n * p.w * 4);
            if (p.from) r.fill(rowsOf(p.from, y, n), y, n);
            drawStrip(r, p.how, y, n, all);
            toRgb(all, rowsOf(p, y, n));
            await new Promise((res) => setTimeout(res)); // the page stays alive
          }
          for (const o of p.needs) { users.splice(users.indexOf(o), 1); if (o.rows && !users.includes(o)) { spare.push(o.rows); o.rows = null; } }
        }
      }, end);
    } finally { end(); }
  }

  for (const { make: p, parts, free } of planOf([...new Set(made.values()), ...files].filter((o) => !o.error))) {
    const { file: o, from, edits } = p;
    if (o) {
      const limits = [edits.longSide, o.longSide].filter((n) => n > 0), code = { geometry: limits.length ? { longSide: Math.min(...limits) } : {} };
      const save = async (picture) => take(o, await exportPhoto({ bitmap: picture, meta }, { ...edits, spots: [], code }, { format: o.format, quality: o.quality / 100, scale: 1, metaMode: KEEP[o.keep], colours: o.colours ?? own }));
      if (!from) await save(bitmap);
      else if (p.strips) await inStrips(parts, (strip, end) => save({ ...finished(null, from.w, from.h), rows: async (y, n) => { await strip(y, n); return rowsOf(from, y, n); }, close: end }));
      else {
        const all = finished(from.deep, from.w, from.h);
        if (free.length) { from.deep = null; all.close = () => drop(all); }
        await save(all);
      }
    } else if (!p.strips) await whole(p, free.length > 0);
    else {
      p.deep = free[0]?.deep ?? new Uint16Array(p.w * p.h * 3); // each strip goes where it was read
      await inStrips([...parts, p], async (strip) => { for (let y = 0; y < p.h; y += STRIP) await strip(y, Math.min(STRIP, p.h - y)); });
    }
    for (const f of free) drop(f, p.deep);
  }
  const wrong = files.find((f) => f.error);
  if (wrong) throw new Error(wrong.error);
}

// ---- where the boxes go ----------------------------------------------------------

export const BOX = { w: 148, job: 146, out: 52, gapX: 52, gapY: 22 };
/**
 * Boxes from left to right: [{ id, kind: 'photo' | 'job' | 'out', name, from, top, depth, x, y, w, h }].
 * from: the id of the box before it. top: of the box that a blend puts on that one. moved: { id: [x, y] }, where someone dragged them.
 */
export function arrange({ jobs, outputs }, moved = {}) {
  const idOf = (name) => (name === null ? 'photo' : `job-${name}`);
  const boxes = [{ id: 'photo', kind: 'photo', name: 'Photo', from: null }, ...jobs.map((j) => ({ id: `job-${j.name}`, kind: 'job', name: j.name, from: idOf(j.from), ...(j.blend && { top: idOf(j.blend.with) }), job: j })),
    ...outputs.map((o) => ({ id: `out-${o.name}`, kind: 'out', name: o.name, from: `job-${o.from}`, output: o }))];
  const list = [], far = new Map(); // how many boxes come before one, the longest way
  const depthOf = (b) => { if (!far.has(b.id)) far.set(b.id, Math.max(-1, ...[b.from, b.top].filter(Boolean).map((id) => depthOf(boxes.find((o) => o.id === id)))) + 1); return far.get(b.id); };
  /** Puts a box and what follows it below y; returns where the next one can start. */
  const put = (box, y) => {
    const depth = depthOf(box);
    const h = box.kind === 'out' ? BOX.out : BOX.job, after = boxes.filter((b) => b.from === box.id), me = { ...box, depth, w: BOX.w, h };
    list.push(me);
    let next = y;
    const mids = after.map((b) => { const at = list.length; next = put(b, next); return list[at].y + list[at].h / 2; });
    const mid = mids.length ? (mids[0] + mids.at(-1)) / 2 : y + h / 2;
    me.x = 16 + depth * (BOX.w + BOX.gapX);
    me.y = Math.max(y, Math.round(mid - h / 2));
    return Math.max(next, me.y + h + BOX.gapY);
  };
  put(boxes[0], 16);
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
