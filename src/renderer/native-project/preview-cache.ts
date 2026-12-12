import type { PreviewFrameCache } from "../../core/rendering/preview-frame-cache";
import type { NativePreviewCanvas } from "./preview-canvas";

interface FrameAddress {
  compositionId: string;
  scope: string;
  frame: number;
  frameTime: number;
}

export async function presentCachedPreview(
  canvas: NativePreviewCanvas,
  cache: PreviewFrameCache,
  address: FrameAddress,
  target: { width: number; height: number },
  gpuBudgetMb: number,
  current: () => boolean,
  display: boolean,
) {
  const { compositionId, scope, frame, frameTime } = address;
  const cached = cache.lookup(compositionId, scope, frame);
  if (cached && (!("texture" in cached) || cached.device === canvas.device)) {
    if (display) await canvas.presentCached(cached);
    return { hit: "texture" in cached ? "gpu" : "ram", result: undefined } as const;
  }

  const { device } = canvas;
  const { width, height } = target;
  const bytes = width * height * 4;
  const { gpuBytes, budgetBytes } = cache.usage();
  let texture: GPUTexture | undefined;
  try {
    // Keep admitted addresses resident. A long forward scan spills to RAM instead of
    // evicting every texture before the next loop reaches it.
    if (!canvas.loss && bytes <= budgetBytes && gpuBytes + bytes <= gpuBudgetMb * 1048576) {
      device.pushErrorScope("out-of-memory");
      try {
        texture = device.createTexture({
          label: "Resident preview frame",
          size: [width, height],
          format: canvas.format,
          usage:
            GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
        });
      } finally {
        if (await device.popErrorScope()) {
          texture?.destroy();
          texture = undefined;
        }
      }
    }
    if (!current()) return;
    const result = await canvas.present(
      frameTime,
      texture ?? bytes <= budgetBytes,
      current,
      display,
    );
    if (result.skipped || !current() || canvas.loss) return;
    if (texture) {
      if (cache.store(compositionId, scope, frame, { device, texture })) texture = undefined;
    } else if (result.pixels) cache.store(compositionId, scope, frame, result.pixels);
    return { hit: undefined, result } as const;
  } finally {
    texture?.destroy();
  }
}
