import type { AntiAliasingMode } from "../core/rendering/anti-aliasing";
import type { ProjectSession } from "../core/session/project-session";
import type { FootageSource } from "../core/types";
import type { DesktopRenderQueue } from "../desktop/api";
import type { loadProjectFromPath, saveProjectDocument } from "../desktop/project-file";
import type { createRenderQueueJobAsync } from "../render-queue/render-job-builder";
import type { AgentApplicationContext } from "./application-service";
import type { importAutomationAsset, relinkAutomationSource } from "./automation-import";
import type { checkFonts, listFonts } from "./font-tools";

/** Access to the document is shared. I/O and cursor state belong to the embedding host. */
export interface AutomationContext
  extends Pick<
    AgentApplicationContext,
    "runEditTask" | "inspectScene" | "renderPreview" | "renderContactSheet"
  > {
  validateFonts: NonNullable<AgentApplicationContext["validateFonts"]>;
  session: ProjectSession;
  view(): { selection: string[]; currentTime: number; antiAliasing: AntiAliasingMode };
  path(): string | undefined;
  hasDraft(): boolean;
  load: typeof loadProjectFromPath;
  save: typeof saveProjectDocument;
  queue: () => Omit<DesktopRenderQueue, "reveal">;
  job: typeof createRenderQueueJobAsync;
  importAsset: typeof importAutomationAsset;
  relinkSource: typeof relinkAutomationSource;
  listFonts: typeof listFonts;
  checkFonts: typeof checkFonts;
  decodeAudio(
    source: FootageSource,
    signal: AbortSignal,
  ): Promise<{ samples: Float32Array; sampleRate: number }>;
}
