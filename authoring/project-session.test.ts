import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { validateProjectDocument } from "../src/core/project/project-file";
import { ProjectSession } from "../src/core/session/project-session";
import { SourceSession } from "../src/core/session/source-session";
import { SourceService } from "./service";
import { withSourceWriteLock } from "./source-files";

it("writes just the generated Blue Hour tick, then retains a conflicting headline until resolved", async () => {
  const root = await mkdtemp(join(tmpdir(), "aster-blue-hour-"));
  const source = new SourceSession({ autoSave: false });
  try {
    for (const file of ["project.ts", "dial.ts"])
      await copyFile(join("examples/source", file), join(root, file));
    const service = new SourceService();
    const summary = await service.request({ type: "build", root });
    const read = async () =>
      validateProjectDocument(
        JSON.parse(await readFile(join(summary.bundle, "project.json"), "utf8")),
      );
    const initial = await read();
    const session = new ProjectSession(initial);
    source.connect(session, {
      load: async (_bundle, before, loaded) => {
        const project = await read();
        before();
        loaded(project);
        return project;
      },
    });
    source.attach(service, summary, initial);
    session.dispatch({ type: "setActiveComposition", compositionId: "dial" });
    const move = {
      type: "setProperty" as const,
      layerId: "tick-45",
      path: "position.0" as const,
      value: 400,
    };
    session.dispatch({ type: "previewOperation", operations: [move] });
    session.dispatch({ type: "cancelPreview" });
    expect(source.getSnapshot().status).toBe("idle");
    session.commit({
      requestId: "move",
      baseRevision: session.state.projectRevision,
      operations: [move],
    });
    await source.flush();
    expect(source.summary?.overrides).toBe(1);
    expect(await readFile(join(root, "dial.ts"), "utf8")).toBe(
      await readFile("examples/source/dial.ts", "utf8"),
    );
    await new SourceService().request({ type: "build", root });
    expect((await read()).compositions.find((c) => c.id === "dial")).toEqual(
      session.state.project.compositions.find((c) => c.id === "dial"),
    );
    const file = join(root, "project.ts");
    const original = await readFile(file, "utf8");
    session.dispatch({ type: "setActiveComposition", compositionId: "main" });
    session.dispatch({
      type: "operation",
      operations: [{ type: "setTextContent", layerId: "headline", text: "Studio" }],
    });
    const external = original.replace("BLUE HOUR", "External");
    await writeFile(file, external);
    await expect(source.flush()).rejects.toThrow(/conflict/i);
    expect(source.hasConflict).toBe(true);
    expect(await readFile(file, "utf8")).toBe(external);
    expect(session.state.project.compositions[0].layers[0].text).toBe("Studio");
    await writeFile(file, original);
    await source.flush();
    expect(await readFile(file, "utf8")).toContain("Studio");
    expect(session.state.savedProjectRevision).toBe(session.state.projectRevision);
  } finally {
    source.detach();
    await rm(root, { recursive: true, force: true });
  }
});

it("excludes overlapping writers and releases failed writes", async () => {
  const root = await mkdtemp(join(tmpdir(), "aster-lock-"));
  try {
    await expect(
      withSourceWriteLock(root, () => withSourceWriteLock(root, async () => 1)),
    ).rejects.toThrow(/saving/);
    expect(await withSourceWriteLock(root, async () => 2)).toBe(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
