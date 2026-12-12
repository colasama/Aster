import { expect, it } from "vitest";
import { changesBetween } from "../editing/project-changes";
import { createBlankProject } from "../project/project";
import { ProjectSession, RevisionConflict } from "./project-session";

it("rejects out-of-order proposals, retries exactly once, and preserves writes across history", () => {
  const base = createBlankProject();
  const session = new ProjectSession(base);
  const composition = base.compositions[0];
  const layerId = composition.layers[0].id;
  const proposal = {
    baseRevision: 0,
    draftId: "move",
    sequence: 2,
    operations: [
      { type: "setProperty" as const, layerId, path: "position.0" as const, value: 250 },
    ],
  };
  const draft = session.stage(proposal);
  expect(session.state.project).toBe(base);
  expect(() => session.stage({ ...proposal, sequence: 1 })).toThrow(/sequence/);
  const commit = { baseRevision: 0, draftId: "move", sequence: 2, requestId: "1" };
  const receipt = session.commit(commit);
  const committed = session.state.project;
  expect(session.commit(commit)).toEqual(receipt);
  expect(() => session.commit({ ...commit, sequence: 3 })).toThrow(/different/);
  expect(() => session.commit({ ...commit, requestId: "other" })).toThrow(RevisionConflict);
  expect(session.state.history.past).toEqual([base]);
  session.undo({ baseRevision: 1, requestId: "2" });
  const undone = session.state.project;
  session.redo({ baseRevision: 2, requestId: "3" });
  const redone = session.state.project;
  for (const [left, right] of [
    [draft, committed],
    [committed, undone],
    [undone, redone],
  ]) {
    expect(changesBetween(left, right)?.indexes.get(composition.id)).toEqual(
      new Map([[layerId, 0]]),
    );
  }
  session.commit({
    requestId: "4",
    baseRevision: 3,
    operations: [{ type: "removeLayer", layerId }],
  });
  expect(changesBetween(base, session.state.project)).toBeUndefined();
});

it("keeps invalid, cancelled and read-only operations out of history", () => {
  const project = createBlankProject();
  const session = new ProjectSession(project);
  const operation = {
    type: "renameLayer" as const,
    layerId: project.compositions[0].layers[0].id,
    name: "New",
  };
  const draft = { baseRevision: 0, draftId: "test", sequence: 1, operations: [operation] };
  session.stage(draft);
  session.cancel(draft.draftId);
  expect(() => session.stage({ ...draft, sequence: 2 })).toThrow(/sequence/);
  const input = {
    requestId: "test",
    baseRevision: 0,
    operations: [operation, { ...operation, layerId: "absent" }],
  };
  expect(() => session.commit(input)).toThrow();
  expect(session.state.project).toBe(project);
  expect(session.state.history.past).toHaveLength(0);
  const reader = new ProjectSession(project, { readOnly: true });
  expect(() => reader.commit(input)).toThrow(/read-only/);
});
