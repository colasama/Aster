import { existsSync } from "node:fs";
import { join } from "node:path";
import { invokeBridge } from "../../electron/author-runtime";
import { SourceClient } from "../../electron/source-client";
import { watchSource } from "../../electron/source-watch";
import type { AutomationContext } from "../ai/automation-context";
import { validateProjectDocument } from "../core/project/project-file";
import type { ProjectSession } from "../core/session/project-session";
import type { SourceSummary } from "../core/session/source-protocol";
import { SourceSession } from "../core/session/source-session";
import type { Project } from "../core/types";
import type { HeadlessMedia } from "./media";

export async function validateFonts(project: Project) {
  if (project.fonts?.length) await invokeBridge("validate_project_fonts", { fonts: project.fonts });
}

export function bindDocument(session: ProjectSession, media: HeadlessMedia) {
  const source = new SourceSession({ autoSave: false });
  const client = new SourceClient();
  const api = client.withMedia(async (path, project) =>
    invokeBridge("save_project", { path, project }),
  );
  let bundle: string | undefined;
  function attach(summary: SourceSummary, project: Project, saving = false) {
    source.attach(
      {
        ...api,
        onChanged: (listener) => watchSource(summary.root, () => listener(summary.root)),
      },
      summary,
      project,
      saving,
    );
  }
  async function loadBundle(path: string, before: () => void, loaded: (project: Project) => void) {
    const { mediaImports, ...document } = (await invokeBridge("load_project", {
      path,
    })) as Project & { mediaImports?: unknown };
    const project = validateProjectDocument(document);
    await validateFonts(project);
    await media.open(project, path, mediaImports, before, () => {
      bundle = path;
      loaded(project);
    });
    return project;
  }
  const disconnect = source.connect(session, {
    load: loadBundle,
    document: (project) => media.document(project),
  });
  const load: AutomationContext["load"] = async (path, commit) => {
    const summary = existsSync(join(path, "project.ts"))
      ? await api.request({ type: "build", root: path })
      : undefined;
    const project = await loadBundle(
      summary?.bundle ?? path,
      () => commit?.assertCurrent(),
      (project) => {
        if (summary) attach(summary, project);
        else source.detach();
        commit?.loaded(project);
      },
    );
    return { project, name: project.name };
  };
  const save: AutomationContext["save"] = async (project, _, path) => {
    if (!path) throw new Error("An output directory is required");
    await source.flush();
    const current = source.summary;
    if (current?.root === path) return path;
    if (!current && bundle === path) {
      await invokeBridge("save_project", { path, project: await media.document(project) });
      return path;
    }
    const persisted = current ? session.state.project : project;
    const next = await api.request(
      current
        ? { type: "fork", root: path, previousRoot: current.root, revision: current.revision }
        : {
            type: "create",
            root: path,
            previousBundle: bundle,
            document: await media.document(project),
          },
    );
    bundle = next.bundle;
    attach(next, persisted, true);
    return path;
  };
  return {
    load,
    save,
    path: () => source.summary?.root ?? bundle,
    async close() {
      disconnect();
      source.detach();
      await client.close();
    },
  };
}
