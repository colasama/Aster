import { describe, expect, it } from "vitest";
import { staticValue } from "../types";
import {
  combineSelectorValue,
  evaluateTextSelector,
  evaluateTextSelectors,
  type TextRangeSelector,
  type TextUnitContext,
  type TextWigglySelector,
} from "./text-selectors";

const v = staticValue;
const unit = (characterIndex: number): TextUnitContext => ({
  characterIndex,
  characterCount: 10,
  characterExcludingSpacesIndex: characterIndex,
  characterExcludingSpacesCount: 10,
  wordIndex: characterIndex < 5 ? 0 : 1,
  wordCount: 2,
  lineIndex: 0,
  lineCount: 1,
  isWhitespace: false,
});

const range = (overrides: Partial<TextRangeSelector> = {}): TextRangeSelector => ({
  id: "range",
  name: "Range Selector 1",
  enabled: true,
  kind: "range",
  mode: "add",
  amount: v(100),
  basedOn: "characters",
  units: "percentage",
  start: v(0),
  end: v(50),
  offset: v(0),
  shape: "square",
  smoothness: v(0),
  easeHigh: v(0),
  easeLow: v(0),
  randomizeOrder: false,
  randomSeed: 0,
  ...overrides,
});

describe("text selectors", () => {
  it("shifts expression selector time by Time Offset", () => {
    let seen = Number.NaN;
    evaluateTextSelector(
      {
        id: "offset-expression",
        name: "Expression Selector 1",
        kind: "expression",
        enabled: true,
        mode: "add",
        amount: v(100),
        basedOn: "characters",
        expression: "time",
        timeOffset: v(2.5),
      },
      unit(0),
      {
        time: 5,
        evaluateExpression: (_source, context) => {
          seen = context.time;
          return 0;
        },
      },
    );
    expect(seen).toBe(2.5);
  });

  it("supports characters excluding spaces, words, and lines", () => {
    expect(
      evaluateTextSelector(
        range({ basedOn: "charactersExcludingSpaces" }),
        {
          ...unit(2),
          isWhitespace: true,
          characterExcludingSpacesIndex: undefined,
        },
        { time: 0 },
      ),
    ).toBe(0);
    expect(
      evaluateTextSelector(
        range({ basedOn: "words", units: "index", start: v(1), end: v(2) }),
        unit(8),
        { time: 0 },
      ),
    ).toBe(1);
  });

  it("evaluates seeded, temporally continuous wiggly selectors", () => {
    const selector: TextWigglySelector = {
      id: "wiggle",
      name: "Wiggly Selector 1",
      enabled: true,
      kind: "wiggly",
      mode: "add",
      amount: v(100),
      basedOn: "characters",
      minimumAmount: v(-100),
      maximumAmount: v(100),
      wigglesPerSecond: v(2),
      correlation: v(0),
      temporalPhase: v(0),
      spatialPhase: v(1),
      randomSeed: 99,
    };
    const atOne = evaluateTextSelector(selector, unit(3), { time: 1 });
    expect(evaluateTextSelector(selector, unit(3), { time: 1 })).toBe(atOne);
    expect(evaluateTextSelector(selector, unit(3), { time: 1.001 })).toBeCloseTo(atOne, 2);
    expect(evaluateTextSelector(selector, unit(4), { time: 1 })).not.toBe(atOne);
  });

  it("combines stacked selectors and provides one-based expression variables", () => {
    expect(combineSelectorValue(0.8, 0.25, "subtract")).toBeCloseTo(0.55);
    expect(combineSelectorValue(0.8, 0.25, "intersect")).toBeCloseTo(0.2);
    const expression = {
      id: "expression",
      name: "Expression Selector 1",
      enabled: true,
      kind: "expression" as const,
      mode: "intersect" as const,
      amount: v(100),
      basedOn: "characters" as const,
      expression: "textIndex / textTotal",
    };
    expect(
      evaluateTextSelectors([range({ end: v(100) }), expression], unit(4), {
        time: 2,
        evaluateExpression: (_source, context) =>
          (context.textIndex / context.textTotal) * context.selectorValue,
      }),
    ).toBeCloseTo(0.5);
  });
});
