import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { authorRuntime } from "../../electron/author-runtime";
import { bundleAsset } from "../../electron/native-bundle";
import { authorizeProjectMediaExternalPaths } from "../../electron/project-media-authorization";
import { mediaMimeType, runMediaProcess } from "../../electron/reference-media";
import { renderPathKey } from "../../electron/render-queue-paths";
import { importAutomationAsset, relinkAutomationSource } from "../ai/automation-import";
import { createMediaLayerForSource } from "../core/media/assets";
import { DEFAULT_SOURCE_INTERPRETATION } from "../core/media/footage-source";
import { createId, type FootageSource, type Project } from "../core/types";
import { createSvgImport } from "../importers/advanced-import";
import {
  hydratePersistedMediaImports,
  validatePersistedMediaImports,
} from "../importers/media-import-persistence";
import { projectDocumentWithMediaImports } from "../importers/media-import-persistence-capture";
import { mediaImportRuntime } from "../importers/media-import-runtime";
import { parseSvgSource } from "../importers/svg";
import { createRenderMediaSnapshot } from "../render-queue/render-media-manifest";

const assetUrl = (path: string) => `aster-asset://local/${encodeURIComponent(path)}`;

function parseSvg(source: string) {
  if (/<!DOCTYPE/i.test(source)) throw new Error("SVG document types are unsupported");
  return parseSvgSource(source, {
    parser: new DOMParser({
      errorHandler() {
        throw new Error("Malformed SVG document");
      },
    }),
    serializer: new XMLSerializer(),
  });
}

async function readBytes(path: string, limit: number, signal?: AbortSignal) {
  const info = await lstat(path);
  if (!info.isFile() || info.size < 1 || info.size > limit || (await realpath(path)) !== path)
    throw new Error("Expected an authorized regular media file within the import budget");
  return readFile(path, { signal });
}

interface Stream {
  codec_type: string;
  width: number;
  height: number;
  channels: number;
  sample_rate: string;
  duration?: string;
}

type ImportHost = NonNullable<Parameters<typeof importAutomationAsset>[3]>;

export class HeadlessMedia {
  #paths = new Set<string>();
  constructor(private readonly ffprobe = authorRuntime().ffprobe) {}

  async open(
    project: Project,
    bundle: string,
    imports: unknown,
    beforeCommit: () => void,
    loaded: () => void,
  ) {
    const paths = new Set<string>();
    const root = await realpath(bundle);
    const admit = async (relative: string) => {
      const path = await bundleAsset(root, relative);
      paths.add(path);
      return path;
    };
    const media = imports === undefined ? undefined : validatePersistedMediaImports(imports);
    for (const payload of media?.payloads ?? []) {
      for (const { storage } of payload.kind === "imageSequence" ? payload.frames : [payload]) {
        if (storage.kind === "external") throw new Error("Unresolved external project media");
        if (storage.kind === "relative") storage.resolvedPath = await admit(storage.relativePath);
      }
    }
    const represented = new Set(media?.entries.map((entry) => entry.sourceId));
    const linked = new Map<FootageSource, string>();
    for (const source of project.sources) {
      delete source.runtimeUrl;
      if (source.relativePath && !represented.has(source.id))
        linked.set(source, await admit(source.relativePath));
    }
    await hydratePersistedMediaImports(project, media, {
      allowResolvedPaths: true,
      readBytes,
      resolveUrl: assetUrl,
      parseSvg,
      beforeCommit,
      afterCommit: () => {
        for (const [source, path] of linked) {
          source.runtimeUrl = assetUrl(path);
          if (source.kind === "still" || source.kind === "audio" || source.kind === "video")
            mediaImportRuntime.register(source.id, { kind: source.kind, originalPath: path });
        }
        this.#paths = paths;
        loaded();
      },
    });
  }

  authorizedPaths() {
    return [...this.#paths];
  }

  snapshot(project: Project) {
    return createRenderMediaSnapshot(project, project.activeCompositionId);
  }

  async document(project: Project) {
    const document = await projectDocumentWithMediaImports(project, "native");
    authorizeProjectMediaExternalPaths(document, {
      allowedAssets: new Map([...this.#paths].map((path) => [renderPathKey(path), path])),
    });
    return document;
  }

  importAsset = async (project: Project, input: Record<string, unknown>, signal: AbortSignal) => {
    const asset = await this.#asset(input);
    const result = await importAutomationAsset(project, asset, signal, this.#host(signal));
    this.#paths.add(asset.path);
    return result;
  };

  relinkSource = async (project: Project, input: Record<string, unknown>, signal: AbortSignal) => {
    const asset = await this.#asset(input);
    const result = await relinkAutomationSource(project, asset, signal, this.#host(signal));
    this.#paths.add(asset.path);
    return result;
  };

  async #asset(input: Record<string, unknown>) {
    if (typeof input.path !== "string" || !isAbsolute(input.path))
      throw new Error("Import requires an absolute path");
    const path = await realpath(input.path);
    const mimeType = mediaMimeType(path);
    if (mimeType === "application/octet-stream") throw new Error("Unsupported asset type");
    return { ...input, path, mimeType };
  }

  #host(signal: AbortSignal): ImportHost {
    return {
      read: async (path, type) => {
        const bytes = await readBytes(path, 96 * 1024 * 1024, signal);
        return { file: new File([bytes], basename(path), { type }), url: assetUrl(path) };
      },
      svg: async (file, composition, time) =>
        createSvgImport(parseSvg(await file.text()), file.name, composition, time),
      media: async (kind, file, composition, time, options) => {
        const path = options?.sourcePath;
        if (!path) throw new Error("Missing imported media path");
        if (kind === "image" && file.size > 32 * 1024 * 1024)
          throw new Error("Image exceeds 32 MiB");
        const { stdout } = await runMediaProcess(
          this.ffprobe,
          [
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            "png_pipe,jpeg_pipe,bmp_pipe,tiff_pipe,webp_pipe,gif,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi,wav,mp3,aac,ogg,flac",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
            path,
          ],
          signal,
          1024 * 1024,
        );
        const { streams, format } = JSON.parse(stdout.toString()) as {
          streams: Stream[];
          format: { duration?: string };
        };
        const video = streams.find((stream) => stream.codec_type === "video");
        const sound = streams.find((stream) => stream.codec_type === "audio");
        const duration = Number((kind === "audio" ? sound : video)?.duration ?? format.duration);
        const base = {
          id: createId(),
          name: file.name,
          mimeType: file.type,
          contentIdentity: `sha256:${createHash("sha256")
            .update(await file.bytes())
            .digest("hex")}`,
          runtimeUrl: assetUrl(path),
          interpretation: { ...DEFAULT_SOURCE_INTERPRETATION },
        };
        const audio = sound
          ? { channels: sound.channels, sampleRate: Number(sound.sample_rate), streamIndex: 0 }
          : undefined;
        let source: FootageSource;
        if (kind !== "image" && (!(duration > 0) || duration > 86400))
          throw new Error("Unsupported media duration");
        if (kind === "audio") {
          if (!audio) throw new Error("Audio stream is unavailable");
          source = { ...base, kind, duration, ...audio };
        } else {
          if (!video) throw new Error("Image stream is unavailable");
          const size = { width: video.width, height: video.height };
          source =
            kind === "image"
              ? { ...base, kind: "still", ...size }
              : { ...base, kind, ...size, duration, audio };
        }
        mediaImportRuntime.register(source.id, { kind: source.kind, originalPath: path });
        return { source, layer: createMediaLayerForSource(source, composition, time) };
      },
    };
  }
}
