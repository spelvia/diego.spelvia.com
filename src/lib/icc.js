// Colour profiles, for files whose reader would otherwise guess.

const COLOURS = { // red, green and blue, adapted to D50
  srgb: ['sRGB', [0.43607, 0.22249, 0.01392], [0.38515, 0.71687, 0.09708], [0.14307, 0.06061, 0.7141]],
  p3: ['Display P3', [0.51512, 0.2412, -0.00105], [0.29198, 0.69225, 0.04189], [0.1571, 0.06657, 0.78407]],
};

/** An ICC v2 display profile: 'srgb' or 'p3', both with the tone curve of sRGB. */
export function colourProfile(space = 'srgb') {
  const [name, red, green, blue] = COLOURS[space];
  const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
  const u32 = (...v) => v.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  const u16 = (n) => [n >> 8, n & 255], fixed = (...v) => u32(...v.map((x) => Math.round(x * 65536)));
  const xyz = (...v) => [...ascii('XYZ '), ...u32(0), ...fixed(...v)];
  const words = 'No copyright, use freely';
  const curve = [...ascii('curv'), ...u32(0, 1024)];
  for (let i = 0; i < 1024; i++) { const x = i / 1023; curve.push(...u16(Math.round((x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4) * 65535))); }
  const tags = [
    ['desc', [...ascii('desc'), ...u32(0, name.length + 1), ...ascii(name), 0, ...u32(0, 0), ...Array(70).fill(0)]],
    ['cprt', [...ascii('text'), ...u32(0), ...ascii(words), 0]],
    ['wtpt', xyz(0.9642, 1, 0.8249)],
    ['rXYZ', xyz(...red)], ['gXYZ', xyz(...green)], ['bXYZ', xyz(...blue)],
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
