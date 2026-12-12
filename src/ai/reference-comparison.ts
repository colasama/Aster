/** Compare display RGB over black. The overlay uses source-over composition
 * at half opacity, including any alpha already present in either image. */
export function compareRgba(reference: Uint8Array, rendered: Uint8Array, width: number) {
  const stride = width * 4;
  if (!reference.length || reference.length !== rendered.length || reference.length % stride)
    throw new Error("Comparison requires equal nonempty RGBA images");
  const difference = new Uint8ClampedArray(reference.length);
  const overlay = new Uint8ClampedArray(reference.length);
  const pair = new Uint8Array(reference.length * 2);
  let total = 0;
  for (let row = 0; row < reference.length; row += stride) {
    pair.set(reference.subarray(row, row + stride), 2 * row);
    pair.set(rendered.subarray(row, row + stride), 2 * row + stride);
    for (let i = row; i < row + stride; i += 4) {
      const left = reference[i + 3] / 255;
      const right = rendered[i + 3] / 255;
      const alpha = right / 2 + left * (1 - right / 2);
      for (let channel = i; channel < i + 3; channel++) {
        const a = reference[channel] * left;
        const b = rendered[channel] * right;
        const delta = Math.abs(a - b);
        difference[channel] = delta;
        total += delta;
        overlay[channel] = alpha ? (b / 2 + a * (1 - right / 2)) / alpha : 0;
      }
      difference[i + 3] = 255;
      overlay[i + 3] = alpha * 255;
    }
  }
  return {
    pair,
    overlay,
    difference,
    meanAbsoluteRgbError: total / ((reference.length / 4) * 3 * 255),
  };
}
