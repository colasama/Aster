import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { authorRuntime, invokeBridge, type NativeResources } from "../../electron/author-runtime";
import { automationRouter } from "../../electron/automation-router";
import type { AutomationCall } from "../../electron/automation-server";
import { nativePreview, nativeSheet } from "../../electron/native-images";
import { inspectScene } from "../../electron/native-scene-query";
import { ReferenceMediaService } from "../../electron/reference-media";
import { AutomationApplicationService } from "../ai/automation-service";
import { editTaskRunner } from "../ai/edit-task";
import { checkFonts, listFonts } from "../ai/font-tools";
import { createDemoProject } from "../core/project/demo-project";
import { projectDocumentForPersistence } from "../core/project/project-file";
import { ProjectSession } from "../core/session/project-session";
import type { Project } from "../core/types";
import type { SystemFont } from "../desktop/fonts";
import { createFrozenRenderJob } from "../render-queue/frozen-job";
import { bindDocument, validateFonts } from "./document";
import { startJobs } from "./jobs";
import { HeadlessMedia } from "./media";

const runEditTask = editTaskRunner(() => {
  let worker: Worker;
  return {
    start(task, receive, fail) {
      worker = new Worker(new URL("./edit-worker.js", import.meta.url), { workerData: task });
      worker.on("message", receive).once("error", fail);
    },
    terminate() {
      void worker?.terminate();
    },
  };
});

async function inventory() {
  return (await invokeBridge("list_system_fonts", {})) as { fonts: SystemFont[]; names: string[] };
}

/** An independent stdio session never attaches to a running editor. */
export async function openHeadless() {
  const runtime = authorRuntime();
  const media = new HeadlessMedia(runtime.ffprobe);
  const reference = new ReferenceMediaService(runtime.ffmpeg, runtime.ffprobe);
  const directory = await mkdtemp(join(tmpdir(), "aster-stdio-"));
  const session = new ProjectSession(createDemoProject());
  const document = bindDocument(session, media);
  const jobs = await startJobs(directory, media);
  const resources = async (project: Project): Promise<NativeResources> => ({
    runtime,
    renderMediaSnapshot: await media.snapshot(project),
    authorizedPaths: media.authorizedPaths(),
  });
  const service = new AutomationApplicationService({
    session,
    view: () => ({ selection: [], currentTime: 0, antiAliasing: "off" }),
    path: document.path,
    load: document.load,
    save: document.save,
    hasDraft: () => false,
    importAsset: media.importAsset,
    relinkSource: media.relinkSource,
    validateFonts,
    listFonts: (project, input) => listFonts(project, input, async () => (await inventory()).fonts),
    checkFonts: (project, families) =>
      checkFonts(
        project,
        families,
        async () => new Set((await inventory()).names.map((name) => name.toLowerCase())),
      ),
    decodeAudio(source, signal) {
      const path = media
        .authorizedPaths()
        .find((path) => source.runtimeUrl === `aster-asset://local/${encodeURIComponent(path)}`);
      if (!path) throw new Error("Audio analysis requires an admitted file");
      return reference.pcm(path, signal);
    },
    queue: () => jobs.queue,
    job: async (options) =>
      createFrozenRenderJob(
        options,
        JSON.stringify(projectDocumentForPersistence(options.project)),
        await media.snapshot({ ...options.project, activeCompositionId: options.composition.id }),
      ),
    runEditTask,
    inspectScene: (input, signal) => inspectScene(runtime.renderer, input, signal),
    renderPreview: async (project, snapshot, times, signal, options) =>
      nativePreview(project, times, signal, options, {
        ...(await resources(project)),
        ...snapshot,
      }),
    renderContactSheet: async (project, snapshot, request, signal, options) =>
      nativeSheet(project, request, signal, options, {
        ...(await resources(project)),
        ...snapshot,
      }),
  });
  const route = automationRouter({ runtime }, (call) =>
    service.execute({ ...call, requestId: randomUUID() }),
  );
  let pending: Promise<unknown> | undefined;
  const lifetime = new AbortController();
  return {
    async execute(call: AutomationCall, signal: AbortSignal) {
      if (pending) throw new Error("Aster automation is busy");
      const active = AbortSignal.any([lifetime.signal, signal]);
      const cancel = () => service.interrupt(call.clientId);
      active.throwIfAborted();
      active.addEventListener("abort", cancel, { once: true });
      try {
        pending = route(call, active);
        const result = await pending;
        active.throwIfAborted();
        return result;
      } finally {
        pending = undefined;
        active.removeEventListener("abort", cancel);
      }
    },
    async close() {
      lifetime.abort();
      await pending?.catch(() => undefined);
      service.close();
      try {
        await Promise.all([document.close(), jobs.close()]);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}
