import { expect, test } from "vitest";
import { continuesPreview, type PreviewStream } from "./preview-continuity";

const start: PreviewStream = {
  snapshot: { snapshotScope: "editor:1", projectRevision: 1 },
  time: 1,
  output: "beauty-1080",
  project: {},
  gesture: { kind: "edit", id: {} },
};

test("continuous transforms can present while the pending revision advances", () => {
  const update = {
    ...start,
    project: {},
    snapshot: { ...start.snapshot, projectRevision: 2 },
  };
  expect(continuesPreview(start, update)).toBe(true);
  expect(continuesPreview(start, { ...update, gesture: undefined })).toBe(false);
  expect(continuesPreview(start, { ...update, gesture: { kind: "edit", id: {} } })).toBe(false);
  expect(continuesPreview(start, { ...update, output: "normal-1080" })).toBe(false);
  expect(continuesPreview(start, { ...update, time: 2 })).toBe(false);
});

test("reverse seeks stay within one scrub, one snapshot and one composition", () => {
  const scrub: PreviewStream = { ...start, gesture: { kind: "scrub", id: "pointer-1" } };
  const next = { ...scrub, time: 0.5 };
  expect(continuesPreview(scrub, next)).toBe(true);
  expect(continuesPreview(scrub, { ...next, project: {} })).toBe(false);
  expect(continuesPreview(scrub, { ...next, gesture: undefined })).toBe(false);
  expect(
    continuesPreview(scrub, {
      ...next,
      snapshot: { ...start.snapshot, snapshotScope: "editor:2" },
    }),
  ).toBe(false);
});

test("derived text scopes share progress until a new edit or commit", () => {
  const draft: PreviewStream = { ...start, gesture: { kind: "draft", id: "draft-1" } };
  const next = {
    ...draft,
    project: {},
    snapshot: { ...draft.snapshot, snapshotScope: "draft-1:2" },
  };
  expect(continuesPreview(draft, next)).toBe(true);
  expect(continuesPreview(draft, { ...next, gesture: { kind: "draft", id: "draft-2" } })).toBe(
    false,
  );
  expect(continuesPreview(draft, { ...next, gesture: undefined })).toBe(false);
});
