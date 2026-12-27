/** Count 8-bit RGBA pixels into 256 bins per channel, and the share that is clipped. */
export function countPixels(px) {
  const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256);
  let high = 0, low = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue; // nothing there
    n++;
    const x = px[i], y = px[i + 1], z = px[i + 2];
    r[x]++; g[y]++; b[z]++;
    // Same rule as the overlay in the shader.
    if (x >= 255 || y >= 255 || z >= 255) high++;
    else if (x <= 0 && y <= 0 && z <= 0) low++;
  }
  n ||= 1;
  return { r, g, b, high: high / n, low: low / n };
}

/** Bar height scale: ignore the end bins, which spike when a photo is clipped. */
export function peak({ r, g, b }) {
  let m = 1;
  for (let i = 2; i < 254; i++) m = Math.max(m, r[i], g[i], b[i]);
  return m;
}
