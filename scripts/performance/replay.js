// Benchmark-only hot set. Compare the production RAM upload with an equal-size GPU copy.
export async function replay(view, frames, gpuFirst) {
  if (!frames.length) throw new Error("No cache samples");
  const { device, format, context } = view;
  const { width, height } = frames[0];
  const size = [width, height];
  const textures = [];
  const costs = { gpu: [], ram: [] };
  const stride = Math.ceil((width * 4) / 256) * 256;
  const readback = device.createBuffer({
    size: stride * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  let error, populate;
  device.pushErrorScope("validation");
  try {
    const start = performance.now();
    for (const frame of frames) {
      const texture = device.createTexture({
        size,
        format,
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
      });
      textures.push(texture);
      device.queue.writeTexture({ texture }, frame.pixels, { bytesPerRow: width * 4 }, size);
    }
    await device.queue.onSubmittedWorkDone();
    populate = performance.now() - start;
    async function copy(index, verify) {
      const encoder = device.createCommandEncoder();
      const target = { texture: context.getCurrentTexture() };
      encoder.copyTextureToTexture({ texture: textures[index] }, target, size);
      if (verify)
        encoder.copyTextureToBuffer(target, { buffer: readback, bytesPerRow: stride }, size);
      device.queue.submit([encoder.finish()]);
      await device.queue.onSubmittedWorkDone();
    }
    for (const [index, frame] of frames.entries()) {
      await copy(index, true);
      await readback.mapAsync(GPUMapMode.READ);
      const words = new Uint32Array(readback.getMappedRange());
      const source = new Uint32Array(frame.pixels);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          if (words[(y * stride) / 4 + x] !== source[y * width + x])
            throw new Error("GPU replay pixels differ");
      readback.unmap();
      await view.presentCached(frame);
    }
    for (let round = 0; round < 10; round++) {
      for (const mode of (round % 2 === 0) === gpuFirst ? ["gpu", "ram"] : ["ram", "gpu"]) {
        for (const [index, frame] of frames.entries()) {
          const before = performance.now();
          if (mode === "gpu") await copy(index, false);
          else await view.presentCached(frame);
          costs[mode].push(performance.now() - before);
        }
      }
    }
  } finally {
    readback.destroy();
    for (const texture of textures) texture.destroy();
    error = await device.popErrorScope();
  }
  if (error) throw error;
  return { populate, bytes: width * height * 4 * textures.length, ...costs };
}
