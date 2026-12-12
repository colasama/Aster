import { describe, expect, it } from "vitest";
import { createDemoProject } from "../../src/core/project/demo-project";
import { createBlankComposition, createBlankProject } from "../../src/core/project/project";
import { checkSourceTypes } from "../compiler";
import { exportEditableSource, exportSource, readSource, writeSource } from "./index";

const code = `import { project, scene, text, shape, keys } from "@aster/core";
const x = 140;
export default project("demo", {
  compositions: [scene("main", {
    layers: [
      // 🧭 Keep my spacing.
      text("hero", { text: 'Intro', position: [x * 2, -40], opacity: keys([0, 0], [1, 90]) }),
      shape("box", { visible: true }),
    ],
  })],
});
`;

describe("TypeScript project edits", () => {
  it("keeps SDK exports typed and editable without rewriting native keyframe IDs", async () => {
    const project = createDemoProject();
    Object.assign(project, { "plugin.extra": { value: 1 } });
    const files = await exportEditableSource(project);
    expect(files["project.ts"]).toContain("export default project(");
    const base = await readSource(files);
    expect(base.project).toEqual(project);
    const edited = structuredClone(base.project);
    const scene = edited.compositions[0];
    scene.layers.unshift({ ...scene.layers[1], id: "copy", text: "Before" });
    edited.compositions.push(createBlankComposition(scene.name));
    const added = await writeSource(files, base, edited);
    expect(added.files["overrides.json"]).toBeUndefined();
    const module = added.build.locations.find((loc) => loc.layerId === "copy")?.file;
    if (!module) throw new Error("Missing newly inserted layer");
    expect(added.files[module]).toContain('text("copy"');
    expect((await readSource(added.files)).project).toEqual(edited);
    checkSourceTypes(added.files);
    const modified = { ...added.files, [module]: `// local changes\n${added.files[module]}` };
    edited.compositions[0].layers[0].text = "Keep this";
    const changed = await writeSource(modified, added.build, edited);
    expect(changed.files[module]).toBe(modified[module].replace('"Before"', '"Keep this"'));
  });

  it("uses keys for SDK tracks and native literals for repeated layer IDs across scenes", async () => {
    const { project } = await readSource({ "project.ts": code });
    const files = await exportEditableSource(project);
    expect(Object.values(files).some((text) => text.includes("opacity: keys("))).toBe(true);
    expect((await readSource(files)).project).toEqual(project);
    project.compositions.push({ ...structuredClone(project.compositions[0]), id: "other" });
    const fallback = await exportEditableSource(project);
    expect(fallback).toEqual(exportSource(project));
  });

  it("round-trips native compositions and unknown extension fields across modules", async () => {
    const project = createDemoProject();
    const duplicate = createBlankComposition(project.compositions[0].name);
    project.compositions.push(duplicate);
    Object.assign(project, { "plugin.extra": { name: "λ", flags: [null, true] } });
    const files = exportSource(project);
    const base = await readSource(files);
    expect(base.project).toEqual(project);
    const edited = structuredClone(base.project);
    edited.compositions[0].layers[0].text = "Replace";
    const result = await writeSource(files, base, edited);
    const location = base.locations.find(
      (loc) => loc.path === "text" && loc.layerId === edited.compositions[0].layers[0].id,
    );
    if (!location) throw new Error("Missing native layer location");
    expect(location.file).toMatch(/^compositions\//);
    expect(result.files).toEqual({
      ...files,
      [location.file]: files[location.file].replace('text: "ASTER"', 'text: "Replace"'),
    });
    expect((await readSource(result.files)).project).toEqual(edited);
  });

  it("edits generated modules directly and restores the entry composition on undo", async () => {
    const base = await readSource(exportSource(createBlankProject()));
    const edited = structuredClone(base.project);
    const scene = edited.compositions[0];
    scene.layers.unshift({ ...scene.layers[0], id: "copy" });
    edited.compositions.push(createBlankComposition(scene.name));
    const added = await writeSource(base.files, base, edited);
    expect(added.files["overrides.json"]).toBeUndefined();
    expect(added.build.locations.some((loc) => loc.layerId === "copy" && loc.path === "name")).toBe(
      true,
    );
    expect((await readSource(added.files)).project).toEqual(edited);
    const navigation = {
      ...edited,
      activeCompositionId: edited.compositions[1].id,
      updatedAt: new Date().toISOString(),
    };
    expect((await writeSource(added.files, added.build, navigation)).files).toEqual(added.files);
    const deleted = await writeSource(added.files, added.build, {
      ...navigation,
      compositions: edited.compositions.slice(1),
    });
    expect(deleted.files["overrides.json"]).toBeUndefined();
    expect(deleted.build.project.activeCompositionId).toBe(navigation.activeCompositionId);
    const undo = await writeSource(deleted.files, deleted.build, edited);
    expect(undo.files).toEqual(added.files);
  });

  it("patches only UTF-16 literal ranges, carries computed values in overrides, and undoes both", async () => {
    const files = { "project.ts": code };
    const base = await readSource(files);
    const edited = structuredClone(base.project);
    const [hero, box] = edited.compositions[0].layers;
    hero.text = "It's ready";
    hero.transform.position = [
      { mode: "static", value: 82 },
      { mode: "static", value: 105 },
      hero.transform.position[2],
    ];
    if (hero.transform.opacity.mode === "animated") hero.transform.opacity.keyframes[1].value = 80;
    box.visible = false;
    const result = await writeSource(files, base, edited);
    expect(result.files["project.ts"]).toBe(
      code
        .replace("'Intro'", "'It\\'s ready'")
        .replace("-40", "105")
        .replace("1, 90", "1, 80")
        .replace("visible: true", "visible: false"),
    );
    expect(JSON.parse(result.files["overrides.json"])).toEqual([
      {
        path: ["compositions", "main", "layers", "hero", "transform", "position", 0, "value"],
        before: 280,
        value: 82,
      },
    ]);
    expect((await readSource(result.files)).project).toEqual(edited);
    const undo = await writeSource(result.files, result.build, base.project);
    expect(undo.files["project.ts"]).toBe(code);
    expect(JSON.parse(undo.files["overrides.json"])).toEqual([]);
    expect((await writeSource(undo.files, undo.build, edited)).files).toEqual(result.files);
  });

  it("keeps external edits and detects conflicting or orphaned changes before writing", async () => {
    const files = { "project.ts": code };
    const base = await readSource(files);
    const edited = structuredClone(base.project);
    const [hero] = edited.compositions[0].layers;
    hero.text = "Edit";
    hero.transform.position[0] = { mode: "static", value: 91 };
    const updated = code
      .replace('shape("box", { visible: true }),', "")
      .replace("// 🧭", 'shape("box", { visible: false }), // 🧭');
    const result = await writeSource({ "project.ts": updated }, base, edited);
    expect(result.files["project.ts"]).toBe(updated.replace("'Intro'", "'Edit'"));
    expect(result.build.project.compositions[0].layers[0].visible).toBe(false);
    await expect(
      writeSource({ "project.ts": code.replace("'Intro'", "'External'") }, base, edited),
    ).rejects.toThrow(/conflict.*hero.*text/);
    for (const modified of [
      updated.replace("x = 140", "x = 90"),
      updated.replace('"hero"', '"other"'),
    ])
      await expect(readSource({ ...result.files, "project.ts": modified })).rejects.toThrow(
        /conflict.*hero.*position/,
      );
  });

  it("tracks insert, deletion and reorder by ID without retaining stale layers", async () => {
    const initial = code.replace('shape("box",', 'shape("removed"), shape("box",');
    const files = { "project.ts": initial };
    const base = await readSource(files);
    const edited = structuredClone(base.project);
    const scene = edited.compositions[0];
    const [hero, , box] = scene.layers;
    scene.layers = [box, { ...box, id: "new" }, hero];
    const result = await writeSource(files, base, edited);
    expect((await readSource(result.files)).project).toEqual(edited);
    const merged = await readSource({
      ...result.files,
      "project.ts": initial.replace("'Intro'", "'External'"),
    });
    expect(merged.project.compositions[0].layers.map((item) => item.id)).toEqual([
      "box",
      "new",
      "hero",
    ]);
    expect(merged.project.compositions[0].layers[2].text).toBe("External");
    await expect(
      readSource({
        ...result.files,
        "project.ts": initial.replace('shape("removed")', 'shape("removed", {visible:false})'),
      }),
    ).rejects.toThrow(/conflict.*removed/);
    const undo = await writeSource(result.files, result.build, base.project);
    expect(JSON.parse(undo.files["overrides.json"])).toEqual([]);
  });
});
