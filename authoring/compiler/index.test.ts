import { describe, expect, it } from "vitest";
import dial from "../../examples/source/dial.ts?raw";
import source from "../../examples/source/project.ts?raw";
import { createDemoProject } from "../../src/core/project/demo-project";

import { exportSource } from "../roundtrip/export";
import { checkSourceTypes, compileSource } from "./index";

const example = { "project.ts": source, "dial.ts": dial };

describe("TypeScript authoring", () => {
  it("resolves shared builders by identity without treating their literals as unique", async () => {
    const original = await compileSource(example);
    const inserted = await compileSource({
      ...example,
      "project.ts": source.replace("layers: [", 'layers: [shape("extra"),'),
    });
    expect(inserted.project.compositions[0].layers.slice(1)).toEqual(
      original.project.compositions[0].layers,
    );
    expect(inserted.project.compositions[1]).toEqual(original.project.compositions[1]);
    const ticks = original.locations.filter((location) => location.layerId?.startsWith("tick-"));
    expect(ticks).toHaveLength(48);
    expect(ticks.every((location) => location.file === "dial.ts" && !location.path)).toBe(true);
    const time = original.locations.find(
      (location) =>
        location.layerId === "time" && location.path === "transform.opacity.keyframes.1.time",
    );
    expect(time && source.slice(time.start, time.end)).toBe("0.8");
    const color = original.locations.find(
      (location) => location.layerId === "sun" && location.path === "shape.gradientColor.1",
    );
    expect(color && dial.slice(color.start, color.end)).toBe("0.21");
  });

  it("exposes the SDK and native project types without repository imports", () => {
    checkSourceTypes(example);
    checkSourceTypes(exportSource(createDemoProject()));
  });

  it("keeps repeated animations independent and supplies native adjustment and solid bounds", async () => {
    const code = `import {delay, grid, keys, layer, project, scene, stagger} from "@aster/core";
      const rise = keys([0, 20], [0.4, 100]);
      const cells = grid(2, 2, [100, 40], [20, 10]);
      export default project("show", { compositions: [scene("main", {
        width: 320, height: 180,
        layers: [
          layer("fx", {kind: "adjustment", name: "Grade"}),
          ...stagger(cells.length, 0.25, (i, t) =>
            layer("cell-" + i, {kind: "solid", position: cells[i], opacity: delay(rise, t)})),
        ],
      })] });`;
    const files = { "project.ts": code };
    checkSourceTypes(files);
    const { project, locations } = await compileSource(files);
    const [adjustment, ...cells] = project.compositions[0].layers;
    expect(adjustment.size).toEqual([320, 180]);
    expect(cells[2].solid).toMatchObject({ width: 320, height: 180 });
    expect(cells[2].transform.position.slice(0, 2)).toEqual([
      { mode: "static", value: 20 },
      { mode: "static", value: 50 },
    ]);
    expect(
      cells.map(
        ({ transform: { opacity } }) => opacity.mode === "animated" && opacity.keyframes[0].time,
      ),
    ).toEqual([0, 0.25, 0.5, 0.75]);
    const name = locations.find((loc) => loc.layerId === "fx" && loc.path === "name");
    expect(name && code.slice(name.start, name.end)).toBe('"Grade"');
    expect(locations.some((loc) => loc.layerId?.startsWith("cell-") && loc.path)).toBe(false);
  });

  it("checks types against supplied files only and reports the source coordinate", () => {
    expect(() =>
      checkSourceTypes({
        "project.ts": 'import {shape} from "@aster/core";\nshape("test", { opacity:"invalid" });',
      }),
    ).toThrow(/project.ts:2:\d+ TS2322/);
    expect(() =>
      checkSourceTypes({
        "project.ts": '/// <reference path="../../src/core/types.ts" />\nexport default {}',
      }),
    ).toThrow(/project.ts:1:\d+ TS6053/);
  });

  it.each([
    ['import "node:fs";', /project-local/],
    ['import "../outside";', /escapes project/],
    ['import("./dial");', /static ES module/],
    ["export default process.env;", /process/],
    ["export default new Date();", /Date/],
    ["export default Math.random();", /seeded/],
    ['export default (() => {}).constructor("return 1")();', /function/],
    ["export default {", /project.ts:1:/],
  ])("rejects unsupported source %s", async (code, message) => {
    await expect(compileSource({ "project.ts": code })).rejects.toThrow(message);
  });

  it("interrupts unbounded evaluation and discards the guest's state", async () => {
    const code = "globalThis.surprise = true; while (true) {} export default {}";
    await expect(compileSource({ "project.ts": code })).rejects.toThrow(/interrupt/);
    const next = await compileSource({
      ...example,
      "project.ts": `if ("surprise" in globalThis) throw Error("leaked");${source}`,
    });
    expect(next.project.id).toBe("blue-hour");
  });
});
