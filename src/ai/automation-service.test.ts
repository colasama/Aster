import { describe, expect, it, vi } from "vitest";
import * as projectFiles from "../core/project/project-file";
import { createInitialState, editorReducer } from "../state/editor-store";
import { AutomationApplicationService } from "./automation-service";

function fixture() {
  let state = createInitialState();
  const service = new AutomationApplicationService({
    read: () => state,
    commit: (operations, summary, expectedRevision) => {
      expect(state.projectRevision).toBe(expectedRevision);
      state = editorReducer(state, {
        type: "operation",
        operations,
        metadata: { source: "ai", summary },
      });
    },
    markSaved: (projectId, revision) => {
      state = editorReducer(state, { type: "markSaved", projectId, revision });
    },
    loadProject: (project) => {
      state = editorReducer(state, { type: "loadProject", project, markSaved: true });
    },
  });
  const call = (name: string, args: Record<string, unknown> = {}) =>
    service.execute({ name, arguments: args, clientId: "test", requestId: "test" });
  const changeLive = () => {
    state = editorReducer(state, {
      type: "operation",
      operations: [
        {
          type: "renameLayer",
          layerId: state.project.compositions[0].layers[0].id,
          name: "User edit",
        },
      ],
    });
  };
  return { call, service, state: () => state, changeLive };
}

describe("external editor transactions", () => {
  it("opens a saved document, invalidates workspaces and preserves edits during loading", async () => {
    const f = fixture();
    const next = createInitialState().project;
    const work = await f.call("begin_edit_workspace", { baseRevision: 0 });
    const load = vi
      .spyOn(projectFiles, "loadProjectFromPath")
      .mockImplementation(async (_path, commit) => {
        commit?.assertCurrent();
        commit?.loaded(next);
        return { project: next, name: "next" };
      });
    try {
      await expect(
        f.call("open_project", { path: "/next", baseRevision: 0 }),
      ).resolves.toMatchObject({ projectId: next.id });
      expect(f.state().savedProjectRevision).toBe(0);
      expect(f.state().history.past).toHaveLength(0);
      await expect(
        f.call("commit_workspace", work as Record<string, unknown>),
      ).rejects.toMatchObject({ code: "workspace_not_found" });
      load.mockImplementationOnce(async (_path, commit) => {
        f.changeLive();
        commit?.assertCurrent();
        commit?.loaded(createInitialState().project);
        return { project: next, name: "next" };
      });
      await expect(f.call("open_project", { path: "/next", baseRevision: 0 })).rejects.toThrow(
        "Stale",
      );
      expect(f.state().project.compositions[0].layers[0].name).toBe("User edit");
      load.mockClear();
      await expect(f.call("open_project", { path: "/next", baseRevision: 1 })).rejects.toThrow(
        "Save unsaved",
      );
      expect(load).not.toHaveBeenCalled();
    } finally {
      load.mockRestore();
    }
  });

  it("deduplicates commit retries and undoes a large workspace in one step", async () => {
    const f = fixture();
    const before = structuredClone(f.state().project);
    const work = (await f.call("begin_edit_workspace", { baseRevision: 0 })) as {
      workspaceId: string;
      workspaceRevision: number;
    };
    const edited = (await f.call("execute_commands", {
      ...work,
      commands: Array.from({ length: 160 }, (_, i) => ({
        type: "addLayer",
        kind: "text",
        text: `Unit ${i}`,
      })),
    })) as { workspaceId: string; workspaceRevision: number };
    await f.call("submit_workspace", { ...edited, summary: "160 units" });
    const commit = { ...edited, requestId: "commit-once" };
    const result = await f.call("commit_workspace", commit);
    expect(await f.call("commit_workspace", commit)).toEqual(result);
    expect(f.state().history.past).toHaveLength(1);
    const undone = editorReducer(f.state(), { type: "undo" }).project;
    expect({ ...undone, commandLog: before.commandLog, updatedAt: before.updatedAt }).toEqual(
      before,
    );
    expect(await f.call("begin_edit_workspace", { baseRevision: 1 })).toMatchObject({
      baseRevision: 1,
      workspaceRevision: 0,
    });
  });

  it("preserves concurrent user edits and drops cancelled workspaces", async () => {
    const f = fixture();
    const work = (await f.call("begin_edit_workspace", { baseRevision: 0 })) as {
      workspaceId: string;
      workspaceRevision: number;
    };
    await f.call("execute_commands", {
      ...work,
      commands: [
        {
          type: "renameLayer",
          layerId: f.state().project.compositions[0].layers[0].id,
          name: "Agent edit",
        },
      ],
    });
    const input = { ...work, workspaceRevision: 1 };
    await f.call("submit_workspace", { ...input, summary: "Staged" });
    f.changeLive();
    await expect(f.call("commit_workspace", input)).rejects.toThrow("Stale");
    expect(f.state().project.compositions[0].layers[0].name).toBe("User edit");
    f.service.cancel("test");
    await expect(f.call("commit_workspace", input)).rejects.toMatchObject({
      code: "workspace_not_found",
    });
    expect(await f.call("get_editor_context")).toMatchObject({ projectRevision: 1 });
  });
});
