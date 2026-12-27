// The sRGB colour profile, for files whose reader would otherwise guess.

/** An ICC v2 display profile: sRGB's primaries (adapted to D50) and its tone curve. */
export function srgbProfile() {
  const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
  const u32 = (...v) => v.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  const u16 = (n) => [n >> 8, n & 255], fixed = (...v) => u32(...v.map((x) => Math.round(x * 65536)));
  const xyz = (...v) => [...ascii('XYZ '), ...u32(0), ...fixed(...v)];
  const name = 'sRGB', words = 'No copyright, use freely';
  const curve = [...ascii('curv'), ...u32(0, 1024)];
  for (let i = 0; i < 1024; i++) { const x = i / 1023; curve.push(...u16(Math.round((x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4) * 65535))); }
  const tags = [
    ['desc', [...ascii('desc'), ...u32(0, name.length + 1), ...ascii(name), 0, ...u32(0, 0), ...Array(70).fill(0)]],
    ['cprt', [...ascii('text'), ...u32(0), ...ascii(words), 0]],
    ['wtpt', xyz(0.9642, 1, 0.8249)],
    ['rXYZ', xyz(0.43607, 0.22249, 0.01392)], ['gXYZ', xyz(0.38515, 0.71687, 0.09708)], ['bXYZ', xyz(0.14307, 0.06061, 0.7141)],
    ['rTRC', curve], ['gTRC', curve], ['bTRC', curve],
  ];
  const body = [], index = [], placed = new Map(), start = 128 + 4 + tags.length * 12;
  for (const [tag, data] of tags) {
    if (!placed.has(data)) { placed.set(data, start + body.length); for (const b of data) body.push(b); while (body.length % 4) body.push(0); }
    index.push(...ascii(tag), ...u32(placed.get(data), data.length));
  }
  const head = [
    ...u32(start + body.length, 0, 0x02100000), ...ascii('mntrRGB XYZ '), ...[2026, 1, 1, 0, 0, 0].flatMap(u16), ...ascii('acsp'),
    ...Array(28).fill(0), ...fixed(0.9642, 1, 0.8249), ...Array(48).fill(0),
  ];
  return new Uint8Array([...head, ...u32(tags.length), ...index, ...body]);
}
