import { expect, it } from "vitest";
import { changesBetween } from "../editing/project-changes";
import { createBlankProject } from "../project/project";
import { ProjectSession, RevisionConflict } from "./project-session";

it("applies retries exactly once, and preserves writes across history", () => {
  const base = createBlankProject();
  const session = new ProjectSession(base);
  const composition = base.compositions[0];
  const layerId = composition.layers[0].id;
  const commit = {
    baseRevision: 0,
    requestId: "1",
    operations: [
      { type: "setProperty" as const, layerId, path: "position.0" as const, value: 250 },
    ],
  };
  const receipt = session.commit(commit);
  const committed = session.state.project;
  expect(session.commit(commit)).toEqual(receipt);
  expect(() => session.commit({ ...commit, operations: [] })).toThrow(/different/);
  expect(() => session.commit({ ...commit, requestId: "other" })).toThrow(RevisionConflict);
  expect(session.state.history.past).toEqual([base]);
  session.undo({ baseRevision: 1, requestId: "2" });
  const undone = session.state.project;
  session.redo({ baseRevision: 2, requestId: "3" });
  const redone = session.state.project;
  for (const [left, right] of [
    [base, committed],
    [committed, undone],
    [undone, redone],
  ]) {
    expect(changesBetween(left, right)?.get(composition.id)).toEqual(new Map([[layerId, 0]]));
  }
  session.commit({
    requestId: "4",
    baseRevision: 3,
    operations: [{ type: "removeLayer", layerId }],
  });
  expect(changesBetween(base, session.state.project)?.get(composition.id)).toBe("order");
});

it("keeps invalid, cancelled and read-only operations out of history", () => {
  const project = createBlankProject();
  const session = new ProjectSession(project);
  const operation = {
    type: "renameLayer" as const,
    layerId: project.compositions[0].layers[0].id,
    name: "New",
  };
  session.dispatch({ type: "previewOperation", operations: [operation], base: project });
  session.dispatch({ type: "cancelPreview", base: project });
  expect(session.state.project).toBe(project);
  const input = {
    requestId: "test",
    baseRevision: session.state.projectRevision,
    operations: [operation, { ...operation, layerId: "absent" }],
  };
  expect(() => session.commit(input)).toThrow();
  expect(session.state.project).toBe(project);
  expect(session.state.history.past).toHaveLength(0);
  const reader = new ProjectSession(project, { readOnly: true });
  expect(() => reader.commit({ ...input, baseRevision: 0 })).toThrow(/read-only/);
});
