import { describe, expect, it } from "vitest";
import { searchCommandDescriptors } from "./command-registry";

describe("AI command registry", () => {
  it("ranks paraphrased agent queries that previously returned nothing", () => {
    const names = (query: string, category?: string) =>
      searchCommandDescriptors(query, category).map(({ name }) => name);
    expect(names("delete composition")[0]).toBe("removeComposition");
    expect(names("replace footage source")).toEqual(
      expect.arrayContaining(["setLayerSource", "relinkSource"]),
    );
    expect(names("layer source asset media swap")).toContain("setLayerSource");
    expect(names("video").length).toBeGreaterThan(0);
    expect(names("per character lyric animation")[0]).toBe("setTextAnimator");
    expect(names("removeComposition")[0]).toBe("removeComposition");
    expect(names("", "compositions")).toContain("removeComposition");
  });
});
