// Small files made in code, so the repo needs no binary samples.
const enc = (s) => new TextEncoder().encode(s);
const u32be = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16be = (n) => [n >> 8, n & 255];

// TIFF values: [type, count, bytes]
const bytes = (T, ...n) => new Uint8Array(new T(n).buffer);
const S = (...n) => [3, n.length, bytes(Uint16Array, ...n)], L = (...n) => [4, n.length, bytes(Uint32Array, ...n)];
const A = (s) => [2, s.length + 1, enc(s + '\0')], B = (...n) => [1, n.length, new Uint8Array(n)];
const ratios = (type, ...n) => [type, n.length, bytes(Int32Array, ...n.flatMap((v) => [Math.round(v * 10000), 10000]))];

/** One TIFF directory at an offset, its long values after it. tags: [[tag, value], ...] */
function directory(at, tags) {
  const size = 2 + tags.length * 12 + 4, out = [], v = new DataView(new ArrayBuffer(size));
  let next = at + size;
  v.setUint16(0, tags.length, true);
  tags.sort((a, b) => a[0] - b[0]).forEach(([tag, [type, count, data]], i) => {
    const p = 2 + i * 12;
    v.setUint16(p, tag, true); v.setUint16(p + 2, type, true); v.setUint32(p + 4, count, true);
    if (data.length <= 4) data.forEach((d, k) => v.setUint8(p + 8 + k, d));
    else { v.setUint32(p + 8, next, true); out.push(...data, ...(data.length & 1 ? [0] : [])); next += data.length + (data.length & 1); }
  });
  return new Uint8Array([...new Uint8Array(v.buffer), ...out]);
}

const HEADER = [...enc('II*\0'), 8, 0, 0, 0];
const camera = (model, turned = 1) => [[271, A('Testcam')], [272, A(model)], [274, S(turned)], [50706, B(1, 4, 0, 0)], [50708, A(model)],
  [50721, ratios(10, 3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057)], // sRGB sensor
  [50728, ratios(5, 1, 1, 1)], [50778, S(21)]];
const sensor = (w, h, compression, from, length) => [[254, L(0)], [256, L(w)], [257, L(h)], [258, S(16)], [259, S(compression)], [262, S(32803)],
  [273, L(from)], [277, S(1)], [278, L(h)], [279, L(length)], [33421, S(2, 2)], [33422, B(0, 1, 1, 2)], [50717, L(65535)]];

/**
 * A real, uncompressed RAW file (DNG, RGGB sensor). colour(x, y) gives linear
 * [r, g, b] in 0..1 at a pixel.
 */
export function makeDng(w, h, colour, model = 'Testcam R-1') {
  const px = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = Math.round(colour(x, y)[(y & 1) + (x & 1)] * 65535);
  const make = (from) => [...HEADER, ...directory(8, [...sensor(w, h, 1, from, w * h * 2), ...camera(model)])];
  const from = make(0).length;
  const out = new Uint8Array(from + w * h * 2);
  out.set(make(from)); out.set(new Uint8Array(px.buffer), from);
  return out;
}

/** A DNG whose sensor data uses a compression nobody knows, with a JPEG preview. */
export function makeUnknownDng(w, h, jpeg, pw, ph, turned = 1) {
  const make = (sub, thumb, data) => {
    const first = directory(8, [[254, L(1)], [256, L(pw)], [257, L(ph)], [258, S(8, 8, 8)], [259, S(7)], [262, S(6)], [273, L(thumb)], [277, S(3)], [278, L(ph)], [279, L(jpeg.length)], [330, L(sub)], ...camera('Testcam X-9', turned)]);
    const second = directory(8 + first.length, sensor(w, h, 60000, data, 64));
    return { head: [...HEADER, ...first, ...second], sub: 8 + first.length };
  };
  const { head, sub } = make(0, 0, 0), thumb = head.length, data = thumb + jpeg.length + (jpeg.length & 1);
  const out = new Uint8Array(data + 64);
  out.set(make(sub, thumb, data).head); out.set(jpeg, thumb);
  return out;
}

const box = (type, ...parts) => { const d = parts.flatMap((p) => [...p]); return [...u32be(d.length + 8), ...enc(type), ...d]; };

/** The parts of a HEIC/AVIF file that hold EXIF; there is no picture in it. */
export function makeHeif(exif, brand = 'heic') {
  const ftyp = box('ftyp', enc(brand), [0, 0, 0, 0]);
  const infe = box('infe', [2, 0, 0, 0], u16be(7), [0, 0], enc('Exif\0'));
  const iinf = box('iinf', [0, 0, 0, 0], u16be(1), infe);
  const iloc = (from) => box('iloc', [0, 0, 0, 0], [0x44, 0], u16be(1), u16be(7), u16be(0), u16be(1), u32be(from), u32be(exif.length + 4));
  const meta = (from) => box('meta', [0, 0, 0, 0], iinf, iloc(from));
  const from = ftyp.length + meta(0).length + 8;
  return new Uint8Array([...ftyp, ...meta(from), ...box('mdat', [0, 0, 0, 0], exif)]);
}

/** A Canon CR3 skeleton: separate TIFF blocks for the camera, exposure and place. */
export function makeCr3({ ifd0, exif, gps }) {
  return new Uint8Array([...box('ftyp', enc('crx '), [0, 0, 0, 1]), ...box('moov', box('uuid', new Uint8Array(16), box('CMT1', ifd0), box('CMT2', exif), box('CMT4', gps)))]);
}

/** A 24-bit BMP of one colour. */
/** colour: [r, g, b], or (x, y) => [r, g, b]. */
export function makeBmp(w, h, colour) {
  const at = typeof colour === 'function' ? colour : () => colour;
  const row = (w * 3 + 3) & ~3, out = new Uint8Array(54 + row * h), v = new DataView(out.buffer);
  out.set(enc('BM')); v.setUint32(2, out.length, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true);
  v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(at(x, h - 1 - y).toReversed(), 54 + y * row + x * 3);
  return out;
}

/** The smallest GIF: one pixel. */
export const GIF = new Uint8Array(Buffer.from('R0lGODlhAQABAIAAAP8AAP///ywAAAAAAQABAAACAkQBADs=', 'base64'));
