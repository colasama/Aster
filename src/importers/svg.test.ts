// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { parseSvgSource } from "./svg";

describe("SVG importer", () => {
  it.each([
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="https://example.com/a.png"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><path onclick="alert(1)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><style>@import url(https://example.com/a.css)</style></svg>',
  ])("rejects active or externally fetched content", (source) => {
    expect(() => parseSvgSource(source)).toThrow(/not allowed|unsafe URL/);
  });
});
