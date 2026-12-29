// Which colours the numbers in a photo stand for: 'p3' when its colour profile
// reaches further than sRGB, as those of phones do. The browser reads the profile
// itself; this only tells whether it is worth asking it for more than sRGB.

/** Some byte arrays as one. */
function joined(list) {
  const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of list) { out.set(p, at); at += p.length; }
  return out;
}

const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const MAX = 4 << 20;

/** Whether an ICC profile has a red or green outside sRGB's. */
function isWide(b) {
  if (b.length < 132 || text(b, 36, 4) !== 'acsp' || text(b, 16, 4) !== 'RGB ') return false;
  const n = Math.min(u32(b, 128), 100), xyz = {};
  for (let i = 0; i < n && 144 + i * 12 <= b.length; i++) {
    const at = 132 + i * 12, name = text(b, at, 4), from = u32(b, at + 4);
    if (/^[rg]XYZ$/.test(name) && from + 20 <= b.length) xyz[name[0]] = [8, 12, 16].map((k) => (u32(b, from + k) | 0) / 65536);
  }
  // Adapted to D50: sRGB has 0.436 for red and 0.717 of 1.199 for green.
  const x = (v) => v[0] / (v[0] + v[1] + v[2]);
  return !!xyz.r && !!xyz.g && (x(xyz.r) > 0.66 || x(xyz.g) < 0.29);
}
/** The numbers for colours that video files use: 9 is Rec. 2020, 11 and 12 are P3. */
const wideCode = (n) => n === 9 || n === 11 || n === 12;

function jpeg(b) {
  const parts = [];
  for (let at = 2; at + 4 <= b.length && b[at] === 0xff;) {
    if (b[at + 1] === 0xff) { at++; continue; }
    if (b[at + 1] === 0xda || b[at + 1] === 0xd9) break;
    const len = (b[at + 2] << 8) | b[at + 3];
    if (len < 2) break;
    if (b[at + 1] === 0xe2 && len > 16 && text(b, at + 4, 12) === 'ICC_PROFILE\0') parts.push([b[at + 16], b.subarray(at + 18, at + 2 + len)]);
    at += 2 + len;
  }
  return parts.length ? isWide(joined(parts.sort((x, y) => x[0] - y[0]).map(([, p]) => p))) : false;
}

async function png(b) {
  for (let at = 8; at + 12 <= b.length;) {
    const len = u32(b, at), kind = text(b, at + 4, 4), data = b.subarray(at + 8, at + 8 + len);
    if (kind === 'IDAT') break;
    if (kind === 'cICP') return wideCode(data[0]);
    if (kind === 'iCCP') {
      const from = data.indexOf(0) + 2; // the name, a zero, the method
      return from > 1 && isWide(await unpack(data.subarray(from)));
    }
    at += 12 + len;
  }
  return false;
}
async function unpack(data) {
  const out = [], reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  for (let size = 0; size < MAX;) {
    const { done, value } = await reader.read();
    if (done) return joined(out);
    out.push(value);
    size += value.length;
  }
  await reader.cancel();
  return new Uint8Array(0);
}

function webp(b) {
  for (let at = 12; at + 8 <= b.length;) {
    const len = b[at + 4] | (b[at + 5] << 8) | (b[at + 6] << 16) | (b[at + 7] << 24);
    if (len < 0) break;
    if (text(b, at, 4) === 'ICCP') return isWide(b.subarray(at + 8, at + 8 + len));
    at += 8 + len + (len & 1);
  }
  return false;
}

/** HEIC and AVIF: the box is called colr, and is near the start. */
function heif(b) {
  const end = Math.min(b.length - 20, 1 << 20);
  for (let at = 4; at < end; at++) {
    if (b[at] !== 0x63 || text(b, at, 4) !== 'colr') continue;
    const kind = text(b, at + 4, 4);
    if (kind === 'nclx' && wideCode((b[at + 8] << 8) | b[at + 9])) return true;
    if ((kind === 'prof' || kind === 'rICC') && isWide(b.subarray(at + 8, at - 4 + u32(b, at - 4)))) return true;
  }
  return false;
}

/** 'srgb' or 'p3'. A profile that cannot be read counts as sRGB. */
export async function coloursOf(bytes, format) {
  const read = { jpeg, png, webp, heic: heif, avif: heif }[format];
  try { return read && await read(bytes) ? 'p3' : 'srgb'; } catch { return 'srgb'; }
}
