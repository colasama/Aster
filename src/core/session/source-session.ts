import type { Operation } from "../editing/operations";
import { projectDocumentForPersistence } from "../project/project-file";
import type { Project } from "../types";
import type { ProjectSession } from "./project-session";
import type { ProjectState } from "./project-state";
import type { SourceApi, SourceBatch, SourceEdit, SourceSummary } from "./source-protocol";

interface SessionState {
  summary?: SourceSummary;
  status: "idle" | "pending" | "saving" | "error";
  error?: string;
}

interface SourceHost {
  load: (
    bundle: string,
    beforeCommit: () => void,
    loaded: (project: Project) => void,
  ) => Promise<Project>;
  document?: (project: Project) => Promise<unknown>;
  clearRecovery?: () => Promise<void>;
}

interface Editor extends SourceHost {
  session: ProjectSession;
}
interface Pending {
  project: Project;
  revision: number;
  batches?: SourceBatch[];
}

function needsMedia(operations: Operation[]) {
  return operations.some((op) =>
    ["addSource", "removeSource", "cleanupOrphanSources", "reloadSource", "relinkSource"].includes(
      op.type,
    ),
  );
}

function sameMetadata(a: Project, b: Project) {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.sources === b.sources &&
    a.fonts === b.fonts &&
    a.folders === b.folders &&
    a.itemFolderIds === b.itemFolderIds
  );
}

export class SourceSession {
  readonly #autoSave: boolean;
  constructor({ autoSave = true } = {}) {
    this.#autoSave = autoSave;
  }

  #snapshot: SessionState = { status: "idle" };
  #listeners = new Set<() => void>();
  #editor?: Editor;
  #api?: SourceApi;
  #project?: Project;
  #persisted?: Project;
  #deferred = false;
  #pending?: Pending;
  #timer?: ReturnType<typeof setTimeout>;
  #generation = 0;
  #tail: Promise<unknown> = Promise.resolve();
  #removeWatch?: () => void;
  #reloadNeeded = false;

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  getSnapshot = () => this.#snapshot;

  get hasConflict() {
    return Boolean(this.#pending && this.#snapshot.status === "error");
  }

  get summary() {
    return this.#snapshot.summary;
  }

  protected notify() {
    for (const listener of this.#listeners) listener();
  }

  #update(status: SessionState["status"], summary = this.summary, error?: unknown) {
    this.#snapshot = { status, summary, error: error === undefined ? undefined : String(error) };
    this.notify();
  }

  connect(session: ProjectSession, host: SourceHost) {
    this.#editor = { ...host, session };
    const unsubscribe = session.subscribe((state, action, previous) => {
      if (!this.summary || state.previewBase) return;
      if (this.#deferred) {
        this.#deferred = false;
        void this.refresh().catch(() => undefined);
      }
      if (state.history !== previous.history)
        this.#committed(state, action.type === "operation" ? action.operations : undefined);
    });
    return () => {
      unsubscribe();
      this.#editor = undefined;
    };
  }

  attach(api: SourceApi, summary: SourceSummary, project: Project, saving = false) {
    this.detach();
    this.#api = api;
    this.#persisted = project;
    this.#project = project;
    const state = this.#editor?.session.state;

    this.#update("idle", summary);
    this.#removeWatch = api.onChanged?.((root) => {
      if (root === this.summary?.root) void this.refresh().catch(() => undefined);
    });
    void api.watch?.(summary.root).catch((error) => {
      if (this.summary?.root === summary.root) this.#update("error", this.summary, error);
    });
    if (
      saving &&
      state &&
      state.project.id === project.id &&
      (state.previewBase ?? state.project) !== project
    ) {
      this.#project = state.previewBase ?? state.project;
      this.#schedule({ project: this.#project, revision: state.projectRevision });
    }
  }

  detach() {
    this.#generation++;
    this.#removeWatch?.();
    this.#removeWatch = undefined;
    if (this.#api) void this.#api.watch?.(null);
    this.#api = undefined;
    this.#pending = undefined;
    this.#reloadNeeded = false;
    this.#deferred = false;
    this.#persisted = undefined;
    this.#project = undefined;

    clearTimeout(this.#timer);
    this.#snapshot = { status: "idle" };
    this.notify();
  }

  // Only history transitions enter this queue. Pointer previews and playback never
  // serialize a document, touch the filesystem or ask the compiler for an update.
  #committed(
    { project, projectRevision, history, savedProjectRevision }: ProjectState,
    operations?: Operation[],
  ) {
    if (!history.past.length && !history.future.length) {
      this.#project = project;
      // A recovered document has no history, but its contents are not on disk.
      this.#pending =
        savedProjectRevision === projectRevision
          ? undefined
          : { project, revision: projectRevision };
      if (!this.#pending) this.#persisted = project;
      return;
    }
    const base = history.past.at(-1);
    let batches: SourceBatch[] | undefined;
    if (
      base &&
      this.#project &&
      base.compositions === this.#project.compositions &&
      sameMetadata(base, this.#project) &&
      operations &&
      !needsMedia(operations) &&
      (!this.#pending || this.#pending.batches)
    ) {
      batches = this.#pending?.batches ?? [];
      batches.push({ compositionId: base.activeCompositionId, operations });
    }
    this.#project = project;
    this.#schedule({ project, revision: projectRevision, batches });
  }

  #schedule(pending: Pending) {
    this.#pending = pending;
    this.#update("pending");
    clearTimeout(this.#timer);
    if (this.#autoSave)
      this.#timer = setTimeout(() => void this.flush().catch(() => undefined), 220);
  }

  #enqueue<T>(work: (editor: Editor, api: SourceApi, current: () => boolean) => Promise<T>) {
    const generation = this.#generation;
    const current = () => generation === this.#generation;
    const task = this.#tail.then(async () => {
      if (!current() || !this.#editor || !this.#api) throw new Error("Source project closed");
      try {
        return await work(this.#editor, this.#api, current);
      } catch (error) {
        if (current()) this.#update("error", this.summary, error);
        throw error;
      }
    });
    this.#tail = task.catch(() => undefined);
    return task;
  }

  async #reload(editor: Editor, summary: SourceSummary, current: () => boolean, discard = false) {
    const before = editor.session.state;
    const ready = () =>
      current() &&
      (discard || !this.#pending) &&
      !before.previewBase &&
      before.project === editor.session.state.project;
    if (before.previewBase) this.#deferred = true;
    if (!ready()) return;
    await editor.load(
      summary.bundle,
      () => {
        if (!ready()) throw new Error("Project changed during source reload");
      },
      (project) => {
        this.#reloadNeeded = false;
        editor.session.dispatch({ type: "refreshSource", project });
        this.#update("idle", summary);
      },
    );
  }

  async #request(editor: Editor, pending: Pending, revision: string): Promise<SourceEdit> {
    const { project, batches } = pending;
    const unmerged = this.#reloadNeeded;
    if (batches) return { type: "sync", revision, unmerged, batches };
    const previous = this.#persisted;
    if (
      previous &&
      sameMetadata(previous, project) &&
      previous.compositions.length === project.compositions.length &&
      project.compositions.every((c, i) => previous.compositions[i].id === c.id)
    ) {
      const compositions = project.compositions.filter((c, i) => previous.compositions[i] !== c);
      return { type: "restore", revision, unmerged, compositions };
    }
    return {
      type: "replace",
      revision,
      unmerged,
      document: editor.document
        ? await editor.document(project)
        : projectDocumentForPersistence(project),
    };
  }

  async #drain(editor: Editor, api: SourceApi, current: () => boolean) {
    while (current() && this.#pending && this.summary) {
      const pending = this.#pending;
      this.#pending = undefined;
      const { root, revision } = this.summary;
      this.#update("saving");
      let result: SourceSummary;
      try {
        const edit = await this.#request(editor, pending, revision);
        if (!current()) return;
        result = await api.request({ ...edit, root });
      } catch (error) {
        if (current()) this.#restore(pending);
        throw error;
      }
      if (!current()) return;
      this.#persisted = pending.project;
      this.#reloadNeeded ||= Boolean(result.merged);
      this.#update(this.#pending ? "pending" : "idle", result);
      if (!this.#pending) {
        editor.session.dispatch({
          type: "markSaved",
          projectId: pending.project.id,
          revision: pending.revision,
        });
        void editor.clearRecovery?.();
      }
    }
    if (current() && this.#reloadNeeded && this.summary)
      await this.#reload(editor, this.summary, current);
  }

  #restore(pending: Pending) {
    this.#pending = this.#pending ? { ...this.#pending, batches: undefined } : pending;
  }

  async flush() {
    if (!this.summary) return;
    clearTimeout(this.#timer);
    return this.#enqueue((editor, api, current) => this.#drain(editor, api, current));
  }

  read(query: { file?: string; compositionId?: string; layerId?: string }) {
    return this.#enqueue(async (_editor, api) => {
      const { root, revision } = this.#requireSummary();
      return api.request({ type: "read", root, revision, ...query });
    });
  }

  async edit(file: string, text: string, revision: string) {
    return this.#enqueue(async (editor, api, current) => {
      await this.#drain(editor, api, current);
      const { root } = this.#requireSummary();
      this.#update("saving");
      const result = await api.request({ type: "edit", root, file, text, revision });
      if (current()) await this.#reload(editor, result, current);
    });
  }

  async refresh(discard = false) {
    return this.#enqueue(async (editor, api, current) => {
      if (editor.session.state.previewBase) {
        this.#deferred = true;
        return;
      }
      const pending = this.#pending;
      // Explicit-save hosts merge external edits on save. A watcher must never
      // publish the local transaction or replace its base in the meantime.
      if (pending && !discard && !this.#autoSave) return;
      if (!discard) await this.#drain(editor, api, current);
      if (!current()) return;
      const { root, revision } = this.#requireSummary();
      const result = await api.request({
        type: "build",
        root,
        revision: discard ? undefined : revision,
      });
      if (!current() || (discard ? pending !== this.#pending : this.#pending)) return;
      if (discard || result.revision !== revision)
        await this.#reload(editor, result, current, discard);
      else this.#update("idle", result);
    });
  }

  #requireSummary() {
    if (!this.summary) throw new Error("Source project closed");
    return this.summary;
  }
}
