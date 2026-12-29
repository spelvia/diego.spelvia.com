// EXIF: read from the original, rebuilt from an allow-list, written to the
// export. Nothing is copied blindly: maker notes, thumbnails and unknown tags
// are dropped, orientation is reset (the pixels are already upright) and the
// size is updated. All input is untrusted, so every read is bounds-checked.

const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8, 11: 4, 12: 8 };
const UNIT = { 3: 2, 4: 4, 5: 4, 9: 4, 10: 4, 11: 4, 12: 8 };
const MAX_VALUE = 4096;   // bytes per tag
const MAX_EXIF = 60_000;  // a JPEG segment holds just under 64 KB

const IFD0 = new Set([0x010e, 0x010f, 0x0110, 0x0112, 0x011a, 0x011b, 0x0128, 0x0131, 0x0132, 0x013b, 0x8298]);
const EXIF = new Set([
  0x829a, 0x829d, 0x8822, 0x8827, 0x8830, 0x8831, 0x8832, 0x9003, 0x9004, 0x9010, 0x9011, 0x9012,
  0x9201, 0x9202, 0x9203, 0x9204, 0x9205, 0x9206, 0x9207, 0x9208, 0x9209, 0x920a, 0x9286, 0x9290, 0x9291, 0x9292,
  0xa20e, 0xa20f, 0xa210, 0xa215, 0xa217, 0xa401, 0xa402, 0xa403, 0xa404, 0xa405, 0xa406, 0xa408, 0xa409, 0xa40a, 0xa40c,
  0xa430, 0xa431, 0xa432, 0xa433, 0xa434, 0xa435,
]);
const isGps = (t) => t <= 0x1f;

export const ascii = (b, at, s) => at >= 0 && at + s.length <= b.length && [...s].every((c, i) => b[at + i] === c.charCodeAt(0));
export const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

// ---- reading ----------------------------------------------------------------

/** Read allowed tags from a TIFF block. `as` treats its first IFD as that one (CR3). */
export function parseTiff(b, as = 'ifd0') {
  const le = b[0] === 0x49;
  if (b.length < 8 || b[0] !== b[1] || (!le && b[0] !== 0x4d)) return null;
  const v = view(b), out = { ifd0: new Map(), exif: new Map(), gps: new Map() };
  const allow = { ifd0: (t) => IFD0.has(t), exif: (t) => EXIF.has(t), gps: isGps };

  const read = (at, into) => {
    if (at < 8 || at + 2 > b.length) return;
    const n = Math.min(v.getUint16(at, le), 512);
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12;
      if (e + 12 > b.length) return;
      const tag = v.getUint16(e, le), type = v.getUint16(e + 2, le), count = v.getUint32(e + 4, le);
      if (into === 'ifd0' && (tag === 0x8769 || tag === 0x8825)) {
        read(v.getUint32(e + 8, le), tag === 0x8769 ? 'exif' : 'gps');
        continue;
      }
      const len = (SIZE[type] ?? 0) * count;
      if (!allow[into](tag) || !len || len > MAX_VALUE || out[into].has(tag)) continue;
      const from = len <= 4 ? e + 8 : v.getUint32(e + 8, le);
      if (from + len > b.length) continue;
      const data = b.slice(from, from + len), unit = UNIT[type];
      if (!le && unit) for (let k = 0; k < len; k += unit) data.subarray(k, k + unit).reverse();
      out[into].set(tag, { type, count, data }); // values kept little-endian
    }
  };
  read(v.getUint32(4, le), as);
  return out.ifd0.size + out.exif.size + out.gps.size ? out : null;
}

function fromJpeg(b) {
  const v = view(b);
  for (let at = 2; at + 4 <= b.length && b[at] === 0xff;) {
    if (b[at + 1] === 0xff) { at++; continue; }
    if (b[at + 1] === 0xda || b[at + 1] === 0xd9) break;
    const len = v.getUint16(at + 2);
    if (len < 2) break;
    if (b[at + 1] === 0xe1 && ascii(b, at + 4, 'Exif\0\0')) return parseTiff(b.subarray(at + 10, at + 2 + len));
    at += 2 + len;
  }
  return null;
}

function fromPng(b) {
  const v = view(b);
  for (let at = 8; at + 12 <= b.length;) {
    const len = v.getUint32(at);
    if (ascii(b, at + 4, 'eXIf')) return parseTiff(b.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  return null;
}

function fromWebp(b) {
  const v = view(b);
  for (let at = 12; at + 8 <= b.length;) {
    const len = v.getUint32(at + 4, true);
    if (ascii(b, at, 'EXIF')) {
      const skip = ascii(b, at + 8, 'Exif\0\0') ? 6 : 0;
      return parseTiff(b.subarray(at + 8 + skip, at + 8 + len));
    }
    at += 8 + len + (len & 1);
  }
  return null;
}

/** Child boxes of an ISO media file: [{ type, start, end }] of their contents. */
function boxes(b, start, end) {
  const v = view(b), out = [];
  for (let at = start; at + 8 <= end && out.length < 1000;) {
    let size = v.getUint32(at), head = 8;
    if (size === 1 && at + 16 <= end) { size = Number(v.getBigUint64(at + 8)); head = 16; }
    if (size === 0) size = end - at;
    if (size < head || at + size > end) break;
    out.push({ type: String.fromCharCode(...b.subarray(at + 4, at + 8)), start: at + head, end: at + size });
    at += size;
  }
  return out;
}

// HEIC and AVIF keep EXIF as an "item", located through the meta box.
function fromHeif(b) {
  const v = view(b);
  const meta = boxes(b, 0, b.length).find((x) => x.type === 'meta');
  if (!meta) return null;
  const inner = boxes(b, meta.start + 4, meta.end);
  const iinf = inner.find((x) => x.type === 'iinf'), iloc = inner.find((x) => x.type === 'iloc');
  if (!iinf || !iloc) return null;
  let id = null;
  for (const e of boxes(b, iinf.start + (b[iinf.start] === 0 ? 6 : 8), iinf.end)) {
    const ver = b[e.start], wide = ver === 3 ? 2 : 0;
    if (e.type === 'infe' && ver >= 2 && ascii(b, e.start + 8 + wide, 'Exif')) {
      id = wide ? v.getUint32(e.start + 4) : v.getUint16(e.start + 4);
      break;
    }
  }
  if (id === null) return null;

  let at = iloc.start;
  const ver = b[at], num = (n) => { let x = 0; while (n--) x = x * 256 + v.getUint8(at++); return x; };
  at += 4;
  const sizes = num(1), more = num(1);
  const offSize = sizes >> 4, lenSize = sizes & 15, baseSize = more >> 4, idxSize = ver ? more & 15 : 0;
  for (let n = num(ver < 2 ? 2 : 4); n > 0 && at < iloc.end; n--) {
    const item = num(ver < 2 ? 2 : 4), method = ver ? num(2) & 15 : 0;
    num(2);
    const base = num(baseSize);
    const extents = num(2);
    // Others are skipped in one step: a crafted file can claim 65535 empty
    // extents for each of millions of items.
    if (item !== id) { at += extents * (idxSize + offSize + lenSize); continue; }
    if (method !== 0 || !extents) return null;
    num(idxSize);
    const from = base + num(offSize), len = num(lenSize);
    if (len < 12 || from + len > b.length) return null;
    const skip = v.getUint32(from); // offset to the TIFF header
    return skip < len ? parseTiff(b.subarray(from + 4 + skip, from + len)) : null;
  }
  return null;
}

function fromCr3(b) {
  const moov = boxes(b, 0, b.length).find((x) => x.type === 'moov');
  const uuid = moov && boxes(b, moov.start, moov.end).find((x) => x.type === 'uuid');
  if (!uuid) return null;
  const out = { ifd0: new Map(), exif: new Map(), gps: new Map() };
  for (const x of boxes(b, uuid.start + 16, uuid.end)) {
    const as = { CMT1: 'ifd0', CMT2: 'exif', CMT4: 'gps' }[x.type];
    const t = as && parseTiff(b.subarray(x.start, x.end), as);
    if (t) out[as] = t[as];
  }
  return out.ifd0.size + out.exif.size + out.gps.size ? out : null;
}

function fromRaw(b) {
  if (ascii(b, 0, 'FUJIFILM')) {
    const v = view(b), at = v.getUint32(84), len = v.getUint32(88);
    return fromJpeg(b.subarray(at, at + len));
  }
  return ascii(b, 4, 'ftyp') ? fromCr3(b) : parseTiff(b);
}

const READERS = { jpeg: fromJpeg, png: fromPng, webp: fromWebp, heic: fromHeif, avif: fromHeif, raw: fromRaw };

/** Metadata of an image file as { ifd0, exif, gps } maps, or null. Never throws. */
export function readMetadata(bytes, format) {
  try { return READERS[format]?.(bytes) ?? null; } catch { return null; }
}

/** How the camera was held, as an EXIF number (1 is upright), or 0 when the file does not say. */
export const orientation = (meta) => { const e = meta?.ifd0.get(0x0112); return e?.type === 3 ? e.data[0] : 0; };

/** When a photo was taken, in milliseconds by the camera's own clock, or 0. */
export function takenAt(meta) {
  const e = meta?.exif.get(0x9003) ?? meta?.exif.get(0x9004);
  const m = e?.type === 2 && /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(String.fromCharCode(...e.data.subarray(0, 19)));
  if (!m || m[1] < 1900) return 0;
  const t = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
  return Number.isFinite(t) ? Math.max(1, t) : 0;
}

/** Short facts for display. */
export function describe(meta) {
  const text = (e) => e?.type === 2 ? new TextDecoder().decode(e.data).replace(/\0[\s\S]*$/, '').trim() : '';
  const make = text(meta?.ifd0.get(0x010f)), model = text(meta?.ifd0.get(0x0110));
  return {
    camera: model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]) ? model : `${make} ${model}`.trim(),
    date: text(meta?.exif.get(0x9003)).replace(/^(\d+):(\d+):(\d+)/, '$1-$2-$3').slice(0, 16),
    location: !!(meta?.gps.has(2) && meta?.gps.has(4)),
  };
}

// ---- writing ----------------------------------------------------------------

const u16 = (n) => new Uint8Array([n & 255, n >> 8]);
export const u32 = (n) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24]);
const short = (n) => ({ type: 3, count: 1, data: u16(n) });
const long = (n) => ({ type: 4, count: 1, data: u32(n) });

/** Build a fresh little-endian EXIF (TIFF) block for an image of w x h. */
export function buildExif(meta, { location, w, h }) {
  if (!meta) return null;
  const ifd0 = new Map(meta.ifd0), exif = new Map(meta.exif), gps = location ? new Map(meta.gps) : new Map();
  ifd0.set(0x0112, short(1));
  exif.set(0x9000, { type: 7, count: 4, data: new TextEncoder().encode('0232') });
  exif.set(0xa001, short(1)); // sRGB
  exif.set(0xa002, long(w));
  exif.set(0xa003, long(h));

  const out = block(ifd0, exif, gps);
  return out.length > MAX_EXIF ? null : out;
}

/**
 * The start of a TIFF file: 16-bit RGB in strips of `rows` lines, stored as they
 * are; the strips follow it directly. meta: as for buildExif, or null; xmp: bytes, if any.
 */
export function buildTiff(meta, { location, w, h, rows, icc, xmp }) {
  const n = Math.ceil(h / rows), list = (values) => ({ type: 4, count: values.length, data: new Uint8Array(new Uint32Array(values).buffer) });
  const shorts = (...v) => ({ type: 3, count: v.length, data: new Uint8Array(new Uint16Array(v).buffer) }), dpi = { type: 5, count: 1, data: new Uint8Array(new Uint32Array([300, 1]).buffer) };
  const ifd0 = new Map([[0x011a, dpi], [0x011b, dpi], [0x0128, short(2)], ...(meta?.ifd0 ?? [])]);
  const sizes = Array.from({ length: n }, (_, i) => Math.min(rows, h - i * rows) * w * 6);
  for (const [tag, value] of [
    [0x0100, long(w)], [0x0101, long(h)], [0x0102, shorts(16, 16, 16)], [0x0103, short(1)], [0x0106, short(2)], [0x0112, short(1)],
    [0x0115, short(3)], [0x0116, long(rows)], [0x0117, list(sizes)], [0x011c, short(1)], [0x0153, shorts(1, 1, 1)],
    [0x8773, { type: 7, count: icc.length, data: icc }], ...(xmp ? [[0x02bc, { type: 1, count: xmp.length, data: xmp }]] : []),
  ]) ifd0.set(tag, value);
  const exif = new Map(meta?.exif);
  if (meta) for (const [tag, value] of [[0x9000, { type: 7, count: 4, data: text('0232') }], [0xa001, short(1)], [0xa002, long(w)], [0xa003, long(h)]]) exif.set(tag, value);
  const at = (start) => { let p = start; return list(sizes.map((s) => (p += s) - s)); };
  const write = (start) => block(new Map(ifd0).set(0x0111, at(start)), exif, location ? new Map(meta?.gps) : new Map());
  return write(write(0).length); // the length does not depend on the positions in it
}

/** A little-endian TIFF block of these tags. */
function block(ifd0, exif, gps) {
  const length = (m) => 6 + m.size * 12 + [...m.values()].reduce((s, e) => s + (e.data.length > 4 ? e.data.length + (e.data.length & 1) : 0), 0);
  if (exif.size) ifd0.set(0x8769, long(0));
  if (gps.size) ifd0.set(0x8825, long(0));
  const at0 = 8, at1 = at0 + length(ifd0), at2 = at1 + (exif.size ? length(exif) : 0), total = at2 + (gps.size ? length(gps) : 0);
  if (exif.size) ifd0.set(0x8769, long(at1));
  if (gps.size) ifd0.set(0x8825, long(at2));

  const out = new Uint8Array(total);
  out.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  const write = (m, at) => {
    let data = at + 6 + m.size * 12;
    out.set(u16(m.size), at);
    [...m].sort((a, b) => a[0] - b[0]).forEach(([tag, e], i) => {
      const p = at + 2 + i * 12;
      out.set(u16(tag), p); out.set(u16(e.type), p + 2); out.set(u32(e.count), p + 4);
      if (e.data.length <= 4) return out.set(e.data, p + 8);
      out.set(u32(data), p + 8); out.set(e.data, data);
      data += e.data.length + (e.data.length & 1);
    });
  };
  write(ifd0, at0);
  if (exif.size) write(exif, at1);
  if (gps.size) write(gps, at2);
  return out;
}

export function crc32(b) {
  let c = ~0;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
  return ~c >>> 0;
}

export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export const utf8 = (s) => new TextEncoder().encode(s), text = utf8;
export const be = (n, len) => u32(n).reverse().slice(4 - len);

/** Insert an EXIF block into encoded JPEG, PNG or WebP bytes. */
export function embedExif(file, ext, exif, w, h) {
  const v = view(file);
  if (ext === 'jpg') {
    // After SOI, and after the JFIF header when there is one.
    const at = file[2] === 0xff && file[3] === 0xe0 ? 4 + v.getUint16(4) : 2;
    const body = concat(text('Exif\0\0'), exif);
    return concat(file.subarray(0, at), new Uint8Array([0xff, 0xe1]), be(body.length + 2, 2), body, file.subarray(at));
  }
  if (ext === 'png') {
    const at = 8 + 12 + v.getUint32(8); // right after IHDR
    const body = concat(text('eXIf'), exif);
    return concat(file.subarray(0, at), be(exif.length, 4), body, be(crc32(body), 4), file.subarray(at));
  }
  if (ext === 'webp') {
    let head = file.subarray(12, 30), rest = file.subarray(30), alpha = 0;
    if (ascii(file, 12, 'VP8X')) head = head.slice();
    else {
      // A simple file: VP8L (lossless) says in its header whether it has alpha.
      if (ascii(file, 12, 'VP8L')) alpha = file[24] & 0x10;
      head = concat(text('VP8X'), u32(10), new Uint8Array([alpha, 0, 0, 0]), u32(w - 1).slice(0, 3), u32(h - 1).slice(0, 3));
      rest = file.subarray(12);
    }
    head[8] |= 0x08; // "has EXIF"
    const pad = new Uint8Array(exif.length & 1);
    const body = concat(text('WEBP'), head, rest, text('EXIF'), u32(exif.length), exif, pad);
    return concat(text('RIFF'), u32(body.length), body);
  }
  return file;
}
