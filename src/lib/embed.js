// A manifest stored inside a picture, as XMP: the place in JPEG, PNG, WebP and TIFF
// files that is meant for text by programs, and that other programs leave alone.
// Written after "XMP Specification Part 3" (Adobe, 2020). A JPEG has room for 64 KB in
// one piece, so more goes in several (ExtendedXMP, 1.1.3.1). Reading trusts nothing.
import { LIMITS } from '../engine/index.js';
import { ascii, be, concat, crc32, u32, utf8, view } from './metadata.js';

const NS = 'https://pandora.spelvia.com/ns/manifest/1.0/', NOTE = 'http://ns.adobe.com/xmp/note/';
const HEAD = 'http://ns.adobe.com/xap/1.0/\0', MORE = 'http://ns.adobe.com/xmp/extension/\0', KEY = 'XML:com.adobe.xmp\0\0\0\0\0'; // not compressed, no language
const ONE = 65502, PIECE = 65400; // bytes in a JPEG segment
const MOST = 2 * LIMITS.manifestSize; // of XMP: some letters take more room there

const escape = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (all, hex, dec, name) => {
  if (name) return NAMED[name.toLowerCase()];
  const n = hex ? parseInt(hex, 16) : +dec;
  return n <= 0x10ffff ? String.fromCodePoint(n) : all;
});

const tree = (ns, name, value) => `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:${ns[0]}="${ns[1]}"><${ns[0]}:${name}>${value}</${ns[0]}:${name}></rdf:Description></rdf:RDF></x:xmpmeta>`;
const packet = (s) => utf8(`<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>${s}<?xpacket end="r"?>`);

/** A manifest as XMP: { all } in one piece, and for a JPEG { main, more } when that is too long. */
function xmpOf(text) {
  // XML has no way to write these. The engine never does.
  if (/[^\t\n\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(text)) throw new Error('This manifest has letters that a photo cannot store.');
  const inner = tree(['pandora', NS], 'Manifest', escape(text)), all = packet(inner);
  if (all.length > MOST) throw new Error('This manifest is too large to store in a photo.');
  return { all, inner };
}

/** The value for tag 700 of a TIFF file, see buildTiff(). */
export const tiffXmp = (text) => xmpOf(text).all;

/** The same picture with a manifest in it: encoded JPEG, PNG or WebP bytes, with their EXIF. */
export function embedManifest(file, ext, text, w, h) {
  const { all, inner } = xmpOf(text), v = view(file);
  if (ext === 'jpg') {
    // After the JFIF and EXIF headers.
    let at = 2;
    while (at + 4 <= file.length && file[at] === 0xff && (file[at + 1] === 0xe0 || (file[at + 1] === 0xe1 && ascii(file, at + 4, 'Exif\0\0')))) at += 2 + v.getUint16(at + 2);
    const segment = (...parts) => { const body = concat(...parts); return concat(new Uint8Array([0xff, 0xe1]), be(body.length + 2, 2), body); };
    const list = [];
    if (all.length <= ONE) list.push(segment(utf8(HEAD), all));
    else {
      const more = utf8(inner), id = md5(more);
      list.push(segment(utf8(HEAD), packet(tree(['xmpNote', NOTE], 'HasExtendedXMP', id))));
      for (let from = 0; from < more.length; from += PIECE) list.push(segment(utf8(MORE), utf8(id), be(more.length, 4), be(from, 4), more.subarray(from, from + PIECE)));
    }
    return concat(file.subarray(0, at), ...list, file.subarray(at));
  }
  if (ext === 'png') {
    const at = 8 + 12 + v.getUint32(8), body = concat(utf8(`iTXt${KEY}`), all); // right after IHDR
    return concat(file.subarray(0, at), be(body.length - 4, 4), body, be(crc32(body), 4), file.subarray(at));
  }
  if (ext === 'webp') {
    let head = file.subarray(12, 30), rest = file.subarray(30);
    if (ascii(file, 12, 'VP8X')) head = head.slice();
    else { // as in embedExif()
      head = concat(utf8('VP8X'), u32(10), new Uint8Array([ascii(file, 12, 'VP8L') ? file[24] & 0x10 : 0, 0, 0, 0]), u32(w - 1).slice(0, 3), u32(h - 1).slice(0, 3));
      rest = file.subarray(12);
    }
    head[8] |= 0x04; // "has XMP"
    const body = concat(utf8('WEBP'), head, rest, utf8('XMP '), u32(all.length), all, new Uint8Array(all.length & 1));
    return concat(utf8('RIFF'), u32(body.length), body);
  }
  throw new Error('This kind of file cannot hold a manifest.');
}

// ---- reading ----------------------------------------------------------------

const some = (b, from, len) => (from >= 0 && len > 0 && len <= MOST && from + len <= b.length ? b.subarray(from, from + len) : null);

function fromJpeg(b) {
  const v = view(b), found = [], pieces = [];
  for (let at = 2; at + 4 <= b.length && b[at] === 0xff;) {
    if (b[at + 1] === 0xff) { at++; continue; }
    if (b[at + 1] === 0xda || b[at + 1] === 0xd9) break;
    const len = v.getUint16(at + 2), from = at + 4, end = at + 2 + len;
    if (len < 2 || end > b.length) break;
    if (b[at + 1] === 0xe1) {
      if (ascii(b, from, HEAD) && !found.length) found.push(b.subarray(from + HEAD.length, end));
      else if (ascii(b, from, MORE) && len >= 77) pieces.push({ id: String.fromCharCode(...b.subarray(from + 35, from + 67)), full: v.getUint32(from + 67), at: v.getUint32(from + 71), data: b.subarray(from + 75, end) });
    }
    at = end;
  }
  const id = found.length && read(found[0], NOTE, 'HasExtendedXMP');
  if (!id) return found;
  // Nothing is made room for before all of it is there.
  const mine = pieces.filter((p) => p.id === id).sort((x, y) => x.at - y.at);
  let next = 0;
  for (const p of mine) { if (p.at !== next || p.full !== mine[0].full) return found; next += p.data.length; }
  if (!next || next !== mine[0].full || next > MOST) return found;
  const whole = concat(...mine.map((p) => p.data));
  return md5(whole) === id ? [...found, whole] : found;
}
function fromPng(b) {
  const v = view(b);
  for (let at = 8; at + 12 <= b.length;) {
    const len = v.getUint32(at);
    if (ascii(b, at + 4, `iTXt${KEY}`)) return [some(b, at + 8 + KEY.length, len - KEY.length)];
    if (ascii(b, at + 4, 'IEND')) break;
    at += 12 + len;
  }
  return [];
}
function fromWebp(b) {
  const v = view(b);
  for (let at = 12; at + 8 <= b.length;) {
    const len = v.getUint32(at + 4, true);
    if (ascii(b, at, 'XMP ')) return [some(b, at + 8, len)];
    at += 8 + len + (len & 1);
  }
  return [];
}
function fromTiff(b) {
  const v = view(b), le = b[0] === 0x49, at = v.getUint32(4, le);
  for (let i = 0, n = v.getUint16(at, le); i < n; i++) {
    const e = at + 2 + i * 12;
    if (v.getUint16(e, le) === 700 && [1, 7].includes(v.getUint16(e + 2, le))) return [some(b, v.getUint32(e + 8, le), v.getUint32(e + 4, le))];
  }
  return [];
}

/** A property of some XMP as text, or null. Other programs may have written it in another way. */
function read(bytes, ns, name) {
  const s = new TextDecoder().decode(bytes), n = s.indexOf(ns);
  const p = n < 0 ? null : /xmlns:([\w.-]{1,40})\s{0,9}=\s{0,9}["']$/.exec(s.slice(Math.max(0, n - 80), n))?.[1];
  if (!p) return null;
  const open = `<${p}:${name}>`, a = s.indexOf(open), z = a < 0 ? -1 : s.indexOf(`</${p}:${name}>`, a);
  if (z >= 0) return plain(s.slice(a + open.length, z));
  for (const q of ['"', "'"]) {
    const start = `${p}:${name}=${q}`, from = s.indexOf(start), to = from < 0 ? -1 : s.indexOf(q, from + start.length);
    if (to >= 0) return plain(s.slice(from + start.length, to));
  }
  return null;
}

/** The text of the manifest in a photo, or null. Never throws. It is as untrusted as any file. */
export function manifestIn(bytes) {
  try {
    const list = bytes[0] === 0xff && bytes[1] === 0xd8 ? fromJpeg(bytes) : ascii(bytes, 1, 'PNG') ? fromPng(bytes) : ascii(bytes, 8, 'WEBP') ? fromWebp(bytes)
      : ascii(bytes, 0, 'II*\0') || ascii(bytes, 0, 'MM\0*') ? fromTiff(bytes) : [];
    for (const x of list) {
      const text = x && read(x, NS, 'Manifest');
      if (text && text.length <= LIMITS.manifestSize) return text;
    }
  } catch { /* cut off, or not what it says */ }
  return null;
}

// ---- MD5 ----------------------------------------------------------------------
// Only a name for the pieces of a JPEG, which the format asks for. It guards nothing.

const TURN = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21], SINE = Uint32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));
export function md5(b) {
  const size = ((b.length + 8) >> 6) + 1, all = new Uint8Array(size * 64), v = view(all), s = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]), m = new Uint32Array(16);
  all.set(b); all[b.length] = 0x80;
  v.setUint32(all.length - 8, b.length * 8, true); v.setUint32(all.length - 4, Math.floor(b.length / 2 ** 29), true);
  for (let at = 0; at < all.length; at += 64) {
    for (let i = 0; i < 16; i++) m[i] = v.getUint32(at + i * 4, true);
    let [p, q, r, t] = s;
    for (let i = 0; i < 64; i++) {
      const k = i >> 4, f = k === 0 ? (q & r) | (~q & t) : k === 1 ? (t & q) | (~t & r) : k === 2 ? q ^ r ^ t : r ^ (q | ~t);
      const n = (p + f + SINE[i] + m[[i, 5 * i + 1, 3 * i + 5, 7 * i][k] & 15]) | 0, c = TURN[k * 4 + (i & 3)];
      p = t; t = r; r = q; q = (q + ((n << c) | (n >>> (32 - c)))) | 0;
    }
    s[0] += p; s[1] += q; s[2] += r; s[3] += t;
  }
  return [...new Uint8Array(s.buffer)].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}
