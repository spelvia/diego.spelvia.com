// Finds the preview a camera stores inside a RAW file, without understanding the
// RAW format. For files the decoder cannot open at all.

/** Read one JPEG at `at`: { end, pixels }, or null if it is not an ordinary one. */
function readJpeg(b, at) {
  let p = at + 2, pixels = 0;
  while (p + 2 <= b.length) {
    if (b[p] !== 0xff) return null;
    const m = b[p + 1];
    if (m === 0xff) { p++; continue; } // padding
    if (m === 0xd9) return pixels ? { end: p + 2, pixels } : null;
    if (p + 4 > b.length) return null;
    const len = b[p + 2] * 256 + b[p + 3];
    if (len < 2 || p + 2 + len > b.length) return null;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      // Pictures are 8-bit baseline or progressive. Lossless JPEG (0xc3) is
      // sensor data, which browsers cannot show.
      if (m > 0xc2 || b[p + 4] !== 8) return null;
      pixels = (b[p + 5] * 256 + b[p + 6]) * (b[p + 7] * 256 + b[p + 8]);
    }
    p += 2 + len;
    if (m !== 0xda) continue;
    // Compressed data runs to the next marker that is not a restart or escaped 0xff.
    for (;;) {
      p = b.indexOf(0xff, p);
      if (p < 0 || p + 1 >= b.length) return null;
      const n = b[p + 1];
      if (n === 0 || (n >= 0xd0 && n <= 0xd7)) p += 2;
      else break;
    }
  }
  return null;
}

/** The largest complete JPEG inside a file, or null. */
export function findPreview(b) {
  let best = null;
  for (let at = b.indexOf(0xff); at >= 0 && at + 3 < b.length;) {
    let next = at + 1;
    if (b[at + 1] === 0xd8 && b[at + 2] === 0xff) {
      const j = readJpeg(b, at);
      if (j) {
        next = j.end;
        if (!best || j.pixels > best.pixels) best = { at, ...j };
      }
    }
    at = b.indexOf(0xff, next);
  }
  return best && b.slice(best.at, best.end);
}
