import type { AutomationContext } from "../ai/automation-context";
import { importAutomationAsset, relinkAutomationSource } from "../ai/automation-import";
import { checkFonts, listFonts } from "../ai/font-tools";
import { sharedAudioDecodeCache } from "../core/audio/audio-decode-cache";
import { prepareProjectFonts } from "../core/media/project-font-runtime";
import { createRenderQueueJobAsync } from "../render-queue/render-job-builder";
import { desktopRenderQueue } from "./api";
import { runEditTask } from "./edit-task";
import { currentProjectPath, loadProjectFromPath, saveProjectDocument } from "./project-file";
import { queryAgentScene, renderAgentContactSheet, renderAgentPreview } from "./scene-samples";
import { sourceSession } from "./source-session";

export function desktopAutomation(
  session: AutomationContext["session"],
  view: AutomationContext["view"],
): AutomationContext {
  return {
    session,
    view,
    runEditTask: typeof Worker === "undefined" ? undefined : runEditTask,
    path: currentProjectPath,
    hasDraft: () => sourceSession.hasDraft(),
    load: (path, commit) => loadProjectFromPath(path, commit),
    save: saveProjectDocument,
    queue: desktopRenderQueue,
    job: createRenderQueueJobAsync,
    importAsset: importAutomationAsset,
    relinkSource: relinkAutomationSource,
    listFonts,
    checkFonts,
    validateFonts: prepareProjectFonts,
    inspectScene: queryAgentScene,
    renderPreview: renderAgentPreview,
    renderContactSheet: renderAgentContactSheet,
    async decodeAudio(source, signal) {
      const buffer = await sharedAudioDecodeCache.decode(
        new OfflineAudioContext(1, 1, 44100),
        source,
        signal,
      );
      const samples = new Float32Array(buffer.length);
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const data = buffer.getChannelData(channel);
        for (let i = 0; i < data.length; i++) samples[i] += data[i] / buffer.numberOfChannels;
      }
      return { samples, sampleRate: buffer.sampleRate };
    },
  };
}
