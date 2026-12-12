import { previewTextureBudgetMb } from "../../src/core/rendering/frame-cache-policy";
import { PreviewFrameCache } from "../../src/core/rendering/preview-frame-cache";
import { presentCachedPreview } from "../../src/renderer/native-project/preview-cache";
import { NativePreviewCanvas } from "../../src/renderer/native-project/preview-canvas";
import { replay } from "./replay";

function stats(samples) {
  if (!samples.length) return null;
  const ordered = samples.toSorted((a, b) => a - b);
  const percentile = (fraction) => ordered[Math.ceil(fraction * ordered.length) - 1];
  return {
    count: samples.length,
    mean: samples.reduce((sum, x) => sum + x, 0) / samples.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
  };
}

// Drive a monotonic source clock, dropping overdue addresses instead of queuing a backlog.
async function playback(view, { rate, frames, seconds, id, ready, memoryMb }, mode, samples) {
  const cache = new PreviewFrameCache();
  const reserve =
    mode === "resident"
      ? previewTextureBudgetMb(ready.width, ready.height, memoryMb, cache.usage().budgetBytes)
      : 0;
  const total = Math.floor(rate * seconds);
  const start = performance.now();
  const period = 1000 / rate;
  const intervals = [],
    costs = [],
    hits = [],
    gpuHits = [],
    ramHits = [],
    misses = [],
    native = [],
    prepare = [],
    render = [],
    share = [];
  let last = -1;
  let completed;
  let late = 0;
  while (last + 1 < total) {
    const wait = start + (last + 1) * period - performance.now();
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, Math.ceil(wait)));
      continue;
    }
    const before = performance.now();
    const slot = Math.floor((before - start) / period);
    if (slot >= total) break;
    last = slot;
    const index = slot % frames;
    const address = { compositionId: id, scope: id, frame: index, frameTime: index / rate };
    const presented =
      mode === "uncached"
        ? { result: await view.present(address.frameTime, false, () => true) }
        : await presentCachedPreview(view, cache, address, ready, reserve, () => true, true);
    if (!presented || presented.result?.skipped) throw new Error("Incomplete presentation");
    const { hit, result } = presented;
    if (result) {
      if (mode === "cached" && result.pixels && samples.length < 12)
        samples.push({ frame: result.pixels, time: address.frameTime });
      native.push(result.render_and_share_ms);
      prepare.push(result.timings.prepare_ms);
      render.push(result.timings.render_ms);
      share.push(result.timings.share_ms);
    }
    const end = performance.now();
    costs.push(end - before);
    (hit ? hits : misses).push(end - before);
    if (hit) (hit === "gpu" ? gpuHits : ramHits).push(end - before);
    if (completed !== undefined) intervals.push(end - completed);
    if (end > start + (slot + 1) * period) late++;
    completed = end;
  }
  const remaining = start + seconds * 1000 - performance.now();
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, Math.ceil(remaining)));
  if (!costs.length) throw new Error("No presentation completed");
  const usage = cache.usage();
  cache.clear();
  if (usage.gpuBytes > reserve * 1048576 || usage.usedBytes > usage.budgetBytes)
    throw new Error("Preview exceeded budget");
  return {
    reserve,
    slots: total,
    completed: costs.length,
    late,
    elapsed: performance.now() - start,
    coverage: costs.length / total,
    intervals: stats(intervals),
    latency: stats(costs),
    cacheHits: stats(hits),
    misses: stats(misses),
    cacheBytes: usage.usedBytes,
    gpuBytes: usage.gpuBytes,
    gpuHits: stats(gpuHits),
    ramHits: stats(ramHits),
    native: stats(native),
    prepare: stats(prepare),
    render: stats(render),
    share: stats(share),
  };
}

export async function measure() {
  const api = window.asterDesktop.nativePreview;
  const view = await NativePreviewCanvas.create(document.querySelector("canvas"), api);
  try {
    const config = await api.open();
    view.bind(config.id, config.ready);
    const start = performance.now();
    for (let frame = 0; frame < 4; frame++)
      await view.present(frame / config.rate, false, () => true);
    const warmup = performance.now() - start;
    const results = { warmup };
    const samples = [];
    for (const mode of config.order) results[mode] = await playback(view, config, mode, samples);
    const { populate, bytes, ram, gpu } = await replay(view, samples, config.order[0] === "cached");
    results.replay = { populate, bytes, ram: stats(ram), gpu: stats(gpu) };
    return results;
  } finally {
    view.dispose();
  }
}
