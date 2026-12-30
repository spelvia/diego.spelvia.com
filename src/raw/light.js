// The numbers of a RAW photo for process 2. An edit says how the photo starts, in
// `develop`. 1: as before version 0.11, from light with the curve of video still on it,
// kept with gamma 2.2; edits from then keep their look, so nothing of it may change.
// 2, for new edits, is all that follows. The decoder gives plain light: twice the
// number is twice the light, and 1 is where the sensor is full. The worker keeps it with
// a curve, because 10 bits are too few for light itself, and the shader takes the curve
// off again. The curve is that of video (BT.709), then gamma 2.2: as process 1 has it, so
// the detail tools, which work on the stored numbers, see noise as they always did.
// Pandorabox has the same.
const A = 1.09929682680944, TOE = 0.018053968510807;

/** Light 0..1 -> the number that is kept, 0..1. */
export const keep = (light) => (light < TOE ? light * 4.5 : A * light ** 0.45 - (A - 1)) ** (1 / 2.2);
/** And back. */
export function lightOf(kept, develop = 2) {
  const v = kept ** 2.2;
  if (develop !== 2) return v;
  return v < TOE * 4.5 ? v / 4.5 : ((v + A - 1) / A) ** (1 / 0.45);
}
/** The same in the shader, for develop 2. */
export const LIGHT_OF = `float lightOf(float kept) { float v = pow(kept, 2.2); return v < ${(TOE * 4.5).toFixed(9)} ? v / 4.5 : pow((v + ${(A - 1).toFixed(9)}) / ${A.toFixed(9)}, ${(1 / 0.45).toFixed(9)}); }`;

/**
 * How much brighter a photo starts. bright: the light that 1% of it is above. A photo
 * that is exposed low gets more, but not all of the difference, as cameras do.
 */
export const startOf = (bright) => Math.min(12, 1.25 * bright ** -0.65);
