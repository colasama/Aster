import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { antiAliasingScale } from "../src/core/rendering/anti-aliasing.js";
import {
  MAX_RENDER_SNAPSHOT_BYTES,
  type RenderJobManifest,
} from "../src/core/rendering/render-queue.js";
import {
  EMPTY_RENDER_MEDIA_SNAPSHOT,
  parseRenderMediaManifest,
} from "../src/render-queue/render-media-codec.js";
import { freezeBundleMedia } from "./native-bundle.js";
import { freezePreviewPlugins, type ResolvePreviewPlugins } from "./native-preview-plugins.js";
import { NativeQueueAssetStore } from "./native-queue-assets.js";
import { materializeNativeQueueMedia, selectNativeQueueDocument } from "./native-queue-media.js";

/** Snapshot strings have separate receipts; hash only the small immutable job configuration here. */
export function nativeQueueConfigurationIdentity(manifest: RenderJobManifest): string {
  const { projectSnapshot: _project, renderMediaSnapshot: _media, ...configuration } = manifest;
  return createHash("sha256").update(JSON.stringify(configuration)).digest("hex");
}

/** Publish a new private project only after every captured media/plugin input has been prepared. */
export async function prepareNativeQueueProject(options: {
  directory: string;
  manifest: RenderJobManifest;
  authorizedPaths: readonly string[];
  resolvePlugins?: ResolvePreviewPlugins;
  bundle?: string;
}) {
  const directory = resolve(options.directory);
  // The caller owns the new directory after this exclusive creation; never remove an existing path.
  await mkdir(directory);
  try {
    const { manifest } = options;
    if (Buffer.byteLength(manifest.projectSnapshot) > MAX_RENDER_SNAPSHOT_BYTES)
      throw new Error("Native queue project exceeds input budget");
    const authored = JSON.parse(manifest.projectSnapshot);
    const imports = authored?.mediaImports;
    const document = selectNativeQueueDocument(authored, manifest.compositionId);
    const composition = document.compositions.find((c) => c.id === manifest.compositionId);
    if (
      !composition ||
      composition.width !== manifest.width ||
      composition.height !== manifest.height ||
      composition.frameRate?.numerator !== manifest.frameRate.numerator ||
      composition.frameRate?.denominator !== manifest.frameRate.denominator ||
      !Number.isSafeInteger(manifest.startFrame) ||
      manifest.startFrame < 0 ||
      !Number.isSafeInteger(manifest.endFrameExclusive) ||
      manifest.endFrameExclusive <= manifest.startFrame ||
      !Number.isFinite(composition.duration) ||
      manifest.endFrameExclusive >
        Math.ceil(
          (composition.duration * manifest.frameRate.numerator) / manifest.frameRate.denominator,
        )
    )
      throw new Error(
        "Queue dimensions, clock or frame range differ from the immutable composition",
      );
    const media = parseRenderMediaManifest(
      manifest.renderMediaSnapshot ?? EMPTY_RENDER_MEDIA_SNAPSHOT,
    );
    if (options.bundle) {
      if (media.entries.length || media.payloads.length)
        throw new Error("Cannot mix bundle assets and queue media");
      await freezeBundleMedia(directory, options.bundle, document, imports);
    } else
      await materializeNativeQueueMedia(
        document,
        media,
        new NativeQueueAssetStore(directory, options.authorizedPaths),
      );
    const plugins = await freezePreviewPlugins(directory, document, options.resolvePlugins);
    const digest = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
    const project = join(directory, "project.json"),
      request = join(directory, "export.json");
    const projectBytes = JSON.stringify(document);
    if (Buffer.byteLength(projectBytes) > MAX_RENDER_SNAPSHOT_BYTES)
      throw new Error("Prepared queue project exceeds input budget");
    const requestBytes = JSON.stringify({
      settings: {
        resources: {
          visualization: "beauty",
          locale: "en-US",
          layouts: {},
          surface: {
            revision: 1,
            maxTextureDimension: 16384,
            memoryBudgetMb: 512,
            renderScale: antiAliasingScale(manifest.antiAliasing ?? "off"),
          },
          maximumRasterDimension: 8192,
          maximumRasterPixels: 67108864,
        },
        selectedLayerId: null,
        shadowMapSize: 1024,
      },
      plugins: plugins.plugins,
      unavailableGenerators: plugins.unavailableGenerators,
    });
    await writeFile(request, requestBytes, { flag: "wx" });
    await writeFile(project, projectBytes, { flag: "wx" });
    return {
      directory,
      project,
      request,
      projectSha256: digest(projectBytes),
      requestSha256: digest(requestBytes),
      configurationSha256: nativeQueueConfigurationIdentity(manifest),
      authoredSnapshotSha256: digest(manifest.projectSnapshot),
      mediaSnapshotSha256: digest(manifest.renderMediaSnapshot ?? EMPTY_RENDER_MEDIA_SNAPSHOT),
      runtimeArguments: [
        "--render-project-input-bytes",
        String(MAX_RENDER_SNAPSHOT_BYTES),
        "--media-catalog-input-bytes",
        String(MAX_RENDER_SNAPSHOT_BYTES),
        "--media-sequence-frames",
        "100000",
        "--project-media-files",
        "100000",
      ],
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
