import { describe, expect, it } from "vitest";
import { canonicalJson, copyWireValue, object, validUnicode } from "./canonical";

it("owns wire keys without invoking inherited setters or inheriting property restrictions", () => {
  const key = "__aster_wire_copy_probe__";
  let setterCalls = 0;
  for (const descriptor of [
    { set: () => setterCalls++ },
    { value: "inherited", writable: false },
  ]) {
    Object.defineProperty(Object.prototype, key, { ...descriptor, configurable: true });
    try {
      const input = { [key]: { owned: true } };
      const copy = copyWireValue(input);
      expect(Object.getOwnPropertyDescriptor(copy, key)).toEqual({
        value: { owned: true },
        enumerable: true,
        configurable: true,
        writable: true,
      });
      copy[key].owned = false;
      expect(input[key].owned).toBe(true);
      expect(setterCalls).toBe(0);
    } finally {
      Reflect.deleteProperty(Object.prototype, key);
    }
  }
});

it("rejects only unpaired UTF-16 code units while preserving canonical string bytes", () => {
  for (const code of [0, 0xd7ff, 0xd800, 0xdbff, 0xdc00, 0xdfff, 0xe000, 0xffff])
    expect(validUnicode(String.fromCharCode(code))).toBe(code < 0xd800 || code > 0xdfff);
  for (const high of [0xd800, 0xd83d, 0xdbff]) {
    for (const low of [0xdc00, 0xddff, 0xdfff]) {
      const pair = String.fromCharCode(high, low);
      const text = `prefix\0${pair}\n${pair}suffix`;
      expect(validUnicode(text)).toBe(true);
      expect(canonicalJson(text)).toBe(JSON.stringify(text));
      for (const broken of [pair[0], pair[1], pair[1] + pair[0], `${pair[0]}a${pair[1]}`])
        expect(() => canonicalJson(`prefix${broken}suffix`)).toThrow(/Unpaired UTF-16/);
    }
  }
});

describe("closed frame-plan object validation", () => {
  it("does not accept inherited fields, missing fields or same-count substitutions", () => {
    const keys = ["second", "first"];
    const inherited = Object.assign(Object.create({ second: 2 }), { first: 1 });
    const hidden = Object.defineProperty({ first: 1 }, "second", { value: 2 });
    for (const value of [
      inherited,
      hidden,
      { first: 1 },
      { first: 1, second: 2, extra: 3 },
      { first: 1, other: 2 },
    ])
      expect(() => object(value, keys)).toThrow(
        expect.objectContaining({
          code: "unknown_field",
          message: "Expected exactly these fields: second, first",
        }),
      );
    expect(() => object({ first: 1, second: 2 }, ["first", "first"])).toThrow(/exactly/);
    for (const value of [null, undefined, [], "object", 1])
      expect(() => object(value, keys)).toThrow(
        expect.objectContaining({ code: "invalid_json", message: "Expected a wire object" }),
      );
  });
});

it("rejects unsupported nested values before native JSON can coerce or omit them", () => {
  for (const value of [
    undefined,
    () => 1,
    Symbol("value"),
    1n,
    new Date(),
    new Map(),
    new Uint8Array(4),
  ])
    expect(() => canonicalJson({ value })).toThrow(
      expect.objectContaining({ code: "invalid_json" }),
    );
  for (const value of [-0, NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1])
    expect(() => canonicalJson({ value })).toThrow(
      expect.objectContaining({ code: "invalid_safe_integer" }),
    );
  for (const key of ["", "空", "\n", "\u007f"])
    expect(() => canonicalJson({ [key]: 1 })).toThrow(
      expect.objectContaining({ code: "unknown_field" }),
    );
  expect(() => canonicalJson({ text: "\ud800" })).toThrow(
    expect.objectContaining({ code: "invalid_utf8" }),
  );
  expect(() => canonicalJson({ toJSON: () => "coerced" })).toThrow(
    expect.objectContaining({ code: "invalid_json" }),
  );
});
