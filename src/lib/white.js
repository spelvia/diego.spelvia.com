// White balance from a point that should be grey. Solves the renderer's own
// channel gains (temperature t, tint n, both -1..1) for R = G = B:
//   R(1 + 0.3t + 0.1n) = G(1 - 0.2n) = B(1 - 0.3t + 0.1n)      (linear light)

/** rgb: 0..1 as stored. Returns { temperature, tint, limited } or null. */
export function neutralise([r, g, b]) {
  const top = Math.max(r, g, b), low = Math.min(r, g, b);
  if (top > 0.985 || low < 0.02) return null; // clipped or black: its colour is lost
  const [R, G, B] = [r, g, b].map((v) => v ** 2.2);
  const a1 = 0.3 * R, b1 = 0.1 * R + 0.2 * G, c1 = G - R;
  const a2 = -0.3 * B, b2 = 0.1 * B + 0.2 * G, c2 = G - B;
  const det = a1 * b2 - a2 * b1;
  const t = ((c1 * b2 - c2 * b1) / det) * 100, n = ((a1 * c2 - a2 * c1) / det) * 100;
  const clamp = (v) => Math.round(Math.min(100, Math.max(-100, v)));
  return { temperature: clamp(t), tint: clamp(n), limited: Math.abs(t) > 100.5 || Math.abs(n) > 100.5 };
}
