// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { applyOperations } from "../core/editing/operations";
import { createBlankProject } from "../core/project/project";
import { serializeProject, validateProjectDocument } from "../core/project/project-file";
import { type ProjectFont, validateProjectFonts } from "../core/project/project-fonts";
import { ProjectSession } from "../core/session/project-session";
import { desktopAutomation } from "../desktop/automation-context";
import { openPersistedProjectDocument } from "../desktop/project-file";
import { createInitialState } from "../state/editor-store";
import { AsterAgentApplicationService } from "./application-service";
import { AutomationApplicationService } from "./automation-service";

const font = (): ProjectFont => ({
  id: crypto.randomUUID(),
  name: "Title.ttf",
  family: "Title Font",
  weight: 400,
  dataUrl: "data:font/ttf;base64,AAEAAA==",
});
const originalFonts = Object.getOwnPropertyDescriptor(document, "fonts");
function mockFonts() {
  const loaded = vi.fn(async function (this: object) {
    return this;
  });
  vi.stubGlobal(
    "FontFace",
    class {
      load = loaded;
    },
  );
  const fontSet = Object.assign(new Set(), { ready: Promise.resolve() });
  Object.defineProperty(document, "fonts", { configurable: true, value: fontSet });
  return { loaded, fontSet };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalFonts) Object.defineProperty(document, "fonts", originalFonts);
  else Reflect.deleteProperty(document, "fonts");
});

describe("font capabilities", () => {
  it("persists embedded fonts, loads them on reopen, and exposes metadata without bytes", async () => {
    const { loaded } = mockFonts();
    const project = applyOperations(createBlankProject(), [
      { type: "addProjectFont", font: font() },
    ]);
    const reopened = await openPersistedProjectDocument(JSON.parse(serializeProject(project)));
    expect(reopened.fonts).toEqual(project.fonts);
    expect(loaded).toHaveBeenCalledTimes(1);
    const service = new AsterAgentApplicationService({
      project: reopened,
      projectRevision: 0,
      selection: [],
      currentTime: 0,
      accessMode: "agent",
      primaryModelSupportsImages: false,
    });
    const result = await service.executeTool("query_project", {
      projectRevision: 0,
      kind: "fonts",
    });
    expect(JSON.stringify(result)).toContain("Title Font");
    expect(JSON.stringify(result)).not.toContain("dataUrl");
    expect(validateProjectDocument(createBlankProject()).fonts).toBeUndefined();
    expect(
      applyOperations(project, [{ type: "removeProjectFont", fontId: project.fonts?.[0].id ?? "" }])
        .fonts,
    ).toEqual([]);
    expect(project.fonts).toHaveLength(1);
  });

  it("rejects duplicate faces, invalid metadata and oversized data", () => {
    const first = font();
    expect(() => validateProjectFonts([first, { ...first, id: "second" }])).toThrow("Duplicate");
    expect(() =>
      validateProjectFonts([{ ...first, dataUrl: "https://example.com/font.ttf" }]),
    ).toThrow();
    expect(() => validateProjectFonts([{ ...first, weight: 0 }])).toThrow();
    expect(() => validateProjectFonts([{ ...first, weightRange: [100, 900] }])).not.toThrow();
    expect(() => validateProjectFonts([{ ...first, weightRange: [500, 900] }])).toThrow("range");
    expect(() =>
      validateProjectFonts([
        { ...first, weightRange: [100, 900] },
        { ...first, id: "bold", weight: 700 },
      ]),
    ).toThrow("Overlapping");
    expect(() =>
      validateProjectFonts([
        { ...first, dataUrl: `data:font/ttf;base64,${"AAAA".repeat(3 * 1024 * 1024)}` },
      ]),
    ).toThrow("budget");
  });

  it("imports atomically, undoes the import and rejects stale or undecodable fonts", async () => {
    const { loaded } = mockFonts();
    const initial = createInitialState();
    const session = new ProjectSession(initial.project);
    const service = new AutomationApplicationService(desktopAutomation(session, () => initial));
    const call = (fontValue: ProjectFont, baseRevision = session.state.projectRevision) =>
      service.execute({
        requestId: "font",
        clientId: "font",
        name: "import_font",
        arguments: { font: fontValue, baseRevision },
      });
    const imported = font();
    await expect(call(imported)).resolves.toMatchObject({ font: { id: imported.id } });
    expect(session.state.project.fonts).toEqual([imported]);
    session.dispatch({ type: "undo" });
    expect(session.state.project.fonts).toBeUndefined();
    await expect(call(font(), 0)).rejects.toThrow("Stale");
    loaded.mockRejectedValueOnce(new Error("invalid font"));
    await expect(call(font())).rejects.toThrow("Cannot decode");
    expect(session.state.project.fonts).toBeUndefined();
    let finish!: (value: object) => void;
    loaded.mockImplementationOnce(
      () =>
        new Promise<object>((resolve) => {
          finish = resolve;
        }),
    );
    const pending = call(font());
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    session.dispatch({ type: "redo" });
    session.dispatch({ type: "undo" });
    finish({});
    await expect(pending).rejects.toThrow("Stale");
    expect(session.state.project.fonts).toBeUndefined();
  });
});
