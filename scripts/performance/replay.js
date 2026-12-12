import { PreviewFrameCache } from "../../src/core/rendering/preview-frame-cache";
import { presentCachedPreview } from "../../src/renderer/native-project/preview-cache";

// Capture the same native addresses again and verify both visible and idle GPU fills.
export async function replay(view, frames, gpuFirst) {
  if (!frames.length) throw new Error("No cache samples");
  const { device, context } = view;
  const { width, height } = frames[0].frame;
  const size = [width, height];
  const resident = [];
  const cache = new PreviewFrameCache();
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
    for (const [index, { time }] of frames.entries()) {
      await presentCachedPreview(
        view,
        cache,
        { compositionId: "verify", scope: "verify", frame: index, frameTime: time },
        { width, height },
        128,
        () => true,
        index % 2 === 0,
      );
      const cached = cache.lookup("verify", "verify", index);
      if (!cached || !("texture" in cached)) throw new Error("Missing resident frame");
      resident.push(cached);
    }
    await device.queue.onSubmittedWorkDone();
    populate = performance.now() - start;
    for (const [index, { frame }] of frames.entries()) {
      // Record readback before yielding the swapchain to the compositor.
      const pending = view.presentCached(resident[index]);
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer(
        { texture: context.getCurrentTexture() },
        { buffer: readback, bytesPerRow: stride },
        size,
      );
      device.queue.submit([encoder.finish()]);
      await pending;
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
        for (const [index, { frame }] of frames.entries()) {
          const before = performance.now();
          await view.presentCached(mode === "gpu" ? resident[index] : frame);
          costs[mode].push(performance.now() - before);
        }
      }
    }
    cache.setBudgetMb(Math.ceil((width * height * 4) / 1048576));
    if (cache.usage().frameCount !== 1) throw new Error("Resident eviction failed");
    cache.releaseDevice(device);
    if (cache.usage().usedBytes || cache.usage().gpuBytes)
      throw new Error("Device still holds frames");
    cache.activate("verify", "edited");
    if (cache.store("verify", "verify", 0, frames[0].frame))
      throw new Error("Stale capture admitted");
  } finally {
    readback.destroy();
    cache.clear();
    error = await device.popErrorScope();
  }
  if (error) throw error;
  return { populate, bytes: width * height * 4 * resident.length, ...costs };
}
