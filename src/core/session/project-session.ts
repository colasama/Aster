import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { Operation } from "../editing/operations";
import type { Project } from "../types";
import {
  createProjectState,
  type Metadata,
  type ProjectAction,
  type ProjectState,
  projectReducer,
} from "./project-state";

interface SessionOptions {
  saved?: boolean;
  revision?: number;
  readOnly?: boolean;
}

interface Transaction {
  requestId: string;
  baseRevision: number;
}

export interface Commit extends Transaction {
  operations: Operation[];
  metadata?: Metadata;
}

export interface Receipt {
  readonly requestId: string;
  readonly revision: number;
}

export class RevisionConflict extends Error {
  constructor(
    readonly expected: number,
    readonly current: number,
  ) {
    super(`Stale project revision: expected ${expected}, current revision is ${current}`);
  }
}

type Subscriber = (state: ProjectState, action: ProjectAction, previous: ProjectState) => void;

/** One writer per open document. Observers receive immutable-by-convention snapshots
 * synchronously, including every transaction in a batched UI update. */
export class ProjectSession {
  #state: ProjectState;
  readonly #readOnly: boolean;
  readonly #listeners = new Set<Subscriber>();
  readonly #receipts = new Map<string, { fingerprint: string; receipt: Receipt }>();

  constructor(
    project: Project,
    { revision = 0, saved = true, readOnly = false }: SessionOptions = {},
  ) {
    this.#state = createProjectState(project, revision, saved);
    this.#readOnly = readOnly;
  }

  get state() {
    return this.#state;
  }
  subscribe = (listener: Subscriber) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  #assertRevision(baseRevision: number) {
    const { projectRevision, previewBase } = this.state;
    if (projectRevision !== baseRevision) throw new RevisionConflict(baseRevision, projectRevision);
    if (previewBase) throw new Error("A live gesture is in progress");
  }

  commit({ requestId, baseRevision, operations, metadata }: Commit) {
    return this.#transact({ requestId, baseRevision }, { type: "operation", operations, metadata });
  }
  undo(input: Transaction) {
    return this.#transact(input, { type: "undo" });
  }
  redo(input: Transaction) {
    return this.#transact(input, { type: "redo" });
  }

  #transact(
    { requestId, baseRevision }: Transaction,
    action: Extract<ProjectAction, { type: "operation" | "undo" | "redo" }>,
  ): Receipt {
    if (!requestId || requestId.length > 128) throw new Error("Invalid request ID");
    const fingerprint = bytesToHex(
      sha256(new TextEncoder().encode(JSON.stringify([baseRevision, action]))),
    );
    const cached = this.#receipts.get(requestId);
    if (cached) {
      if (cached.fingerprint !== fingerprint)
        throw new Error("Request ID already used with different arguments");
      return cached.receipt;
    }
    this.#assertRevision(baseRevision);
    this.#checkAccess(action);
    if (action.type === "operation") action = structuredClone(action);
    const state = projectReducer(this.state, action);
    if (state === this.state) throw new Error(`Nothing to ${action.type}`);
    const receipt = Object.freeze({ requestId, revision: state.projectRevision });
    // Publish the receipt before observers can re-enter. Evicted retries still
    // fail the monotonic base-revision check and cannot apply twice.
    this.#receipts.set(requestId, { fingerprint, receipt });
    if (this.#receipts.size > 128)
      this.#receipts.delete(this.#receipts.keys().next().value as string);
    this.#publish(state, action);
    return receipt;
  }

  #checkAccess(action: ProjectAction) {
    if (
      this.#readOnly &&
      (action.type === "operation" ||
        action.type === "undo" ||
        action.type === "redo" ||
        action.type === "previewOperation")
    )
      throw new Error("Project is read-only");
  }

  /** Local host events, including gesture samples and persistence completions. */
  dispatch = (action: ProjectAction) => {
    this.#checkAccess(action);
    this.#publish(projectReducer(this.state, action), action);
  };

  #publish(state: ProjectState, action: ProjectAction) {
    if (state === this.state) return;
    if (action.type === "loadProject") this.#receipts.clear();
    const previous = this.#state;
    this.#state = state;
    for (const listener of this.#listeners) listener(state, action, previous);
  }
}
