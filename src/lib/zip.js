// A ZIP file of images, stored as they are (they are compressed already).
const TABLE = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
export function crc32(bytes) {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

/** Collects files; finish() gives the ZIP. Its dates are the time of the export. */
export function createZip(now = new Date()) {
  const parts = [], index = [], names = new Set();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), day = (Math.max(0, now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let size = 0;
  const fields = (list) => { const v = new DataView(new ArrayBuffer(list.reduce((s, [n]) => s + n, 0))); let at = 0; for (const [n, x] of list) { n === 2 ? v.setUint16(at, x, true) : v.setUint32(at, x, true); at += n; } return v.buffer; };
  // Version 2.0, names in UTF-8, stored.
  const common = (crc, n, name) => [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, day], [4, crc], [4, n], [4, n], [2, name.length], [2, 0]];
  return {
    get size() { return size; },
    get count() { return names.size; },
    async add(stem, ext, blob) {
      let name = `${stem}.${ext}`;
      for (let i = 2; names.has(name.toLowerCase()); i++) name = `${stem}-${i}.${ext}`;
      names.add(name.toLowerCase());
      const n = new TextEncoder().encode(name), crc = crc32(new Uint8Array(await blob.arrayBuffer())), at = size;
      parts.push(fields([[4, 0x04034b50], ...common(crc, blob.size, n)]), n, blob);
      index.push(fields([[4, 0x02014b50], [2, 20], ...common(crc, blob.size, n), [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), n);
      size += 30 + n.length + blob.size;
    },
    finish() {
      const length = index.reduce((s, p) => s + p.byteLength, 0), count = names.size;
      return new Blob([...parts, ...index, fields([[4, 0x06054b50], [2, 0], [2, 0], [2, count], [2, count], [4, length], [4, size], [2, 0]])], { type: 'application/zip' });
    },
  };
}

/** ZIP files of at most about `limit` bytes each; every full one goes to onzip(blob, number). */
export function createZips(limit, onzip) {
  let zip = createZip(), number = 0;
  const flush = () => { if (zip.count) { onzip(zip.finish(), ++number); zip = createZip(); } return number; };
  return { flush, async add(stem, ext, blob) { if (zip.count && zip.size + blob.size > limit) flush(); await zip.add(stem, ext, blob); } };
}
