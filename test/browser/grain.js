// Exports a synthetic gradient through the real renderer and exporter with
// grain off and on, decodes the saved file, and measures pixel noise.
import { exportImage } from '../../src/lib/exporter.js';
import { sourceMap } from '../../src/lib/geometry.js';
import { NEUTRAL } from '../../src/lib/renderer.js';

const W = 4032, H = 3024;
const geo = { rot: 0, fh: false, fv: false, crop: { x: 0, y: 0, w: 1, h: 1 } };

async function gradient() {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#203040'); g.addColorStop(1, '#d0b090');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  return createImageBitmap(c);
}

// Mean absolute difference from the 9x9 box mean (grains are ~4 px wide at full size), on luma, over a centre patch.
// Measured on the decoded file, optionally after scaling it to a phone width.
async function noise(blob, viewWidth) {
  const bmp = await createImageBitmap(blob);
  const w = viewWidth ?? bmp.width, h = Math.round(bmp.height * w / bmp.width);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  const n = 200, x0 = (w - n) >> 1, y0 = (h - n) >> 1;
  const d = ctx.getImageData(x0, y0, n, n).data;
  const L = (x, y) => { const i = (y * n + x) * 4; return 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; };
  let sum = 0, count = 0;
  for (let y = 4; y < n - 4; y++) for (let x = 4; x < n - 4; x++) {
    let m = 0;
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) m += L(x + i, y + j);
    sum += Math.abs(L(x, y) - m / 81); count++;
  }
  return +(sum / count).toFixed(3);
}

async function run() {
  const bitmap = await gradient();
  const out = { size: `${W}x${H}`, renderer: null, precision: null, results: [] };
  const gl = document.createElement('canvas').getContext('webgl2');
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  out.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const p = (t) => { const f = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl[t]); return `${f.rangeMin}/${f.rangeMax}/${f.precision}`; };
  out.precision = { MEDIUM_INT: p('MEDIUM_INT'), HIGH_INT: p('HIGH_INT') };

  for (const format of ['jpeg', 'png']) {
    for (const grain of [0, 30, 100]) {
      const { blob } = await exportImage({
        bitmap, map: sourceMap(geo), size: { w: W, h: H },
        adj: { ...NEUTRAL, grain }, format, quality: 0.9, scale: 1,
      });
      out.results.push({ format, grain, full: await noise(blob), phone1170: await noise(blob, 1170) });
    }
  }
  return out;
}

run()
  .then((r) => { document.getElementById('result').textContent = 'RESULT ' + JSON.stringify(r); })
  .catch((e) => { document.getElementById('result').textContent = 'ERROR ' + (e?.stack || e); });
