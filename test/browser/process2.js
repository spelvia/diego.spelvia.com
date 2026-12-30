// Draws looks with process 2 in the browser, for process2.spec.mjs to hold next to the command's.
import { createRenderer } from '/src/lib/renderer.js';
import { exportPhoto } from '/src/lib/exporter.js';
import { loadImage } from '/src/lib/image.js';
import { exportPipe, readPipe } from '/src/lib/pipeline.js';

const straight = { origin: [0, 0], ax: [1, 0], ay: [0, 1], w: [1, 0, 0], bend: 0, side: [1, 1], edges: false };
/** What a texture made from a picture holds: the file's own numbers. */
async function open(url, space) {
  const bitmap = await createImageBitmap(await (await fetch(url)).blob());
  bitmap.space = space;
  return bitmap;
}
function draw(bitmap, look) {
  const r = createRenderer(document.createElement('canvas'), { preserve: true }), { width: w, height: h } = bitmap, out = new Uint8Array(w * h * 4);
  r.upload(bitmap, w / h, 2);
  r.draw(w, h, straight, { ...look, process: 2 });
  r.gl.readPixels(0, 0, w, h, r.gl.RGBA, r.gl.UNSIGNED_BYTE, out);
  const error = r.gl.getError();
  r.destroy();
  return { out, error };
}
/** How far the picture of `photo` with a look is from the one in `wanted`, in levels. */
window.compare = async (photo, wanted, space, look) => {
  const { out, error } = draw(await open(photo, space), look), { out: want } = draw(await open(wanted, space), {}), all = [];
  for (let i = 0; i < out.length; i++) if (i % 4 < 3) all.push(Math.abs(out[i] - want[i]));
  all.sort((a, b) => a - b);
  return { error, mean: +(all.reduce((s, v) => s + v, 0) / all.length).toFixed(3), p99: all[Math.floor(all.length * 0.99)], most: all.at(-1) };
};
/** The same for a whole file, with its geometry, as the app exports it. */
const compareBlob = async (blob, wanted, space) => {
  const read = (b, w, h) => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { colorSpace: space === 'p3' ? 'display-p3' : 'srgb' }); x.drawImage(b, 0, 0); return x.getImageData(0, 0, w, h).data; };
  const own = await createImageBitmap(blob), want = await createImageBitmap(await (await fetch(wanted)).blob());
  if (own.width !== want.width || own.height !== want.height) return { size: `${own.width}x${own.height}, not ${want.width}x${want.height}` };
  const a = read(own, own.width, own.height), b = read(want, own.width, own.height), all = Array.from(a, (v, i) => Math.abs(v - b[i])).sort((x, y) => x - y);
  return { mean: +(all.reduce((s, v) => s + v, 0) / all.length).toFixed(3), p99: all[Math.floor(all.length * 0.99)], most: all.at(-1) };
};
window.compareFile = async (photo, wanted, space, edits, scale) =>
  compareBlob((await exportPhoto({ bitmap: await open(photo, space) }, edits, { format: 'png', scale, metaMode: 'strip' })).blob, wanted, space);
/** A pipeline on a photo opened as the app does: { output: how far it is }. data: the photo, in base64. */
window.comparePipe = async (name, data, file, shelf, develop = 2) => {
  const photo = await loadImage(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name), 4096, { process: 2, develop }), { pipeline, errors } = readPipe(shelf[file], file, shelf), out = {};
  if (errors.length) throw new Error(errors[0].message);
  const made = [];
  await exportPipe(photo, { text: shelf[file], file, shelf, facts: {}, pipeline }, (o, { blob }) => made.push([o.name, blob]));
  for (const [o, blob] of made) out[o] = await compareBlob(blob, `process2/${name.split('.')[0]}-${file.replace('.yaml', '')}-${o}.png`, 'p3');
  return out;
};
/** A pipeline of which all files are made at once, and each one alone: other pictures are then there as a whole, or go over each other. { output: whether it is the same }. */
window.compareAlone = async (file, shelf) => {
  const w = 300, h = 1300, bitmap = new ImageData(w, h), { pipeline, errors } = readPipe(shelf[file], file, shelf), all = {}, out = {}; // more than two strips
  if (errors.length) throw new Error(errors[0].message);
  for (let i = 0; i < w * h; i++) bitmap.data.set([(i * 7) % 256, i / w / h * 255, (i % w) / w * 255, 255], i * 4);
  const photo = { bitmap: await createImageBitmap(bitmap), meta: null }, pixels = async (blob) => new Uint8Array(await blob.arrayBuffer());
  const run = (outputs, take) => exportPipe(photo, { text: shelf[file], file, shelf, facts: {}, pipeline, outputs }, take), blobs = [];
  // As TIFF, which has all 16 bits.
  const deep = pipeline.outputs.map((o) => ({ ...o, format: 'tiff' }));
  await run(deep, (o, { blob }) => { all[o.name] = blob; });
  for (const o of deep) await run([o], (_, { blob }) => blobs.push([o.name, blob]));
  for (const [name, blob] of blobs) { const a = await pixels(all[name]), b = await pixels(blob); out[name] = a.length > w * h * 6 && a.length === b.length && a.every((v, i) => v === b[i]); }
  return out;
};
document.getElementById('result').textContent = 'ready';
