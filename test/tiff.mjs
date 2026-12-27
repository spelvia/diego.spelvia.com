/** Reads the 16-bit TIFFs the app writes, by the tags in them: { w, h, px, icc, strips }. */
export function readTiff(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), at = v.getUint32(4, true), n = v.getUint16(at, true), tags = new Map();
  if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'II*\0') throw new Error('not a TIFF');
  let last = 0;
  for (let i = 0; i < n; i++) {
    const e = at + 2 + i * 12, tag = v.getUint16(e, true), type = v.getUint16(e + 2, true), count = v.getUint32(e + 4, true), unit = { 3: 2, 4: 4 }[type] ?? 1;
    if (tag <= last) throw new Error('tags out of order');
    last = tag;
    const from = count * unit * (type === 5 ? 8 : 1) <= 4 ? e + 8 : v.getUint32(e + 8, true);
    tags.set(tag, type === 3 || type === 4 ? Array.from({ length: count }, (_, k) => (unit === 2 ? v.getUint16(from + k * 2, true) : v.getUint32(from + k * 4, true))) : b.slice(from, from + count));
  }
  const one = (t) => tags.get(t)[0], w = one(256), h = one(257), offsets = tags.get(273), sizes = tags.get(279), out = new Uint8Array(w * h * 6);
  if (`${tags.get(258)}|${one(259)}|${one(262)}|${one(277)}` !== '16,16,16|1|2|3') throw new Error('not plain 16-bit RGB');
  let to = 0;
  offsets.forEach((o, i) => { out.set(b.subarray(o, o + sizes[i]), to); to += sizes[i]; });
  if (to !== out.length || offsets.at(-1) + sizes.at(-1) !== b.length) throw new Error('strips do not fill the picture');
  return { w, h, px: new Uint16Array(out.buffer), icc: tags.get(34675), strips: offsets.length };
}
