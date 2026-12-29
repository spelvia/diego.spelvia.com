// Draws looks with process 2 in the browser, for process2.spec.mjs to hold next to the command's.
import { createRenderer } from '/src/lib/renderer.js';
import { exportPhoto } from '/src/lib/exporter.js';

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
window.compareFile = async (photo, wanted, space, edits, scale) => {
  const read = (b, w, h) => { const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { colorSpace: space === 'p3' ? 'display-p3' : 'srgb' }); x.drawImage(b, 0, 0); return x.getImageData(0, 0, w, h).data; };
  const { blob } = await exportPhoto({ bitmap: await open(photo, space) }, edits, { format: 'png', scale, metaMode: 'strip' });
  const own = await createImageBitmap(blob), want = await createImageBitmap(await (await fetch(wanted)).blob());
  if (own.width !== want.width || own.height !== want.height) return { size: `${own.width}x${own.height}, not ${want.width}x${want.height}` };
  const a = read(own, own.width, own.height), b = read(want, own.width, own.height), all = Array.from(a, (v, i) => Math.abs(v - b[i])).sort((x, y) => x - y);
  return { mean: +(all.reduce((s, v) => s + v, 0) / all.length).toFixed(3), p99: all[Math.floor(all.length * 0.99)], most: all.at(-1) };
};
document.getElementById('result').textContent = 'ready';
