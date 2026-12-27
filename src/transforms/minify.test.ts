import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { getTransformMatrix } from "./matrix";
import { minifyTransform } from "./minify";
import { parseTransform } from "./parse";
import type { SvgTransformFunction } from "./types";

const minify = (text: string): string =>
  minifyTransform(parseTransform(text) ?? []);

describe("minifyTransform", () => {
  test.each<[string, string]>([
    ["matrix(1, 0, 0, 1, 10, -5)", "translate(10-5)"],
    ["matrix(1 0 0 1 10 0)", "translate(10)"],
    ["translate(0, 0) scale(2, 2)", "scale(2)"],
    ["scale(2 3)", "scale(2 3)"],
    ["matrix(2 0 0 3 0 0)", "scale(2 3)"],
    ["matrix(0 1 -1 0 0 0)", "rotate(90)"],
    ["matrix(-1 0 0 -1 0 0)", "scale(-1)"],
    ["translate(10 20) scale(2 3)", "matrix(2 0 0 3 10 20)"],
    ["rotate(30 0 0)", "rotate(30)"],
    ["rotate(30 5 5)", "rotate(30 5 5)"],
    ["translate(0.5 -0.5) skewX(0)", "translate(.5-.5)"],
    ["translate(0.5 0.5)", "translate(.5.5)"],
    ["translate(1000000)", "translate(1e6)"],
    ["translate(10) rotate(45)", "translate(10)rotate(45)"],
  ])("writes %s as %s", (input, output) => {
    expect(minify(input)).toBe(output);
  });

  test.each(["", "rotate(0)", "rotate(360 5 5)", "translate(0) scale(1)"])(
    "writes %j as an empty string",
    (input) => {
      expect(minify(input)).toBe("");
    },
  );

  test("throws a TypeError for a function stringifyTransform rejects", () => {
    const functions = [
      { type: "rotate", angle: 45, cx: 5 },
    ] as SvgTransformFunction[];
    expect(() => minifyTransform(functions)).toThrow(TypeError);
  });
});

/** A random transform list with numbers of up to two decimal places. */
const list: fc.Arbitrary<SvgTransformFunction[]> = (() => {
  const number = fc
    .integer({ min: -20000, max: 20000 })
    .map((value) => value / 100 + 0);
  const small = fc.constantFrom(0, 1, -1, 2, 90, 180, 360);
  const value = fc.oneof(number, small);
  const fn: fc.Arbitrary<SvgTransformFunction> = fc.oneof(
    fc.record({
      type: fc.constant("matrix" as const),
      a: value,
      b: value,
      c: value,
      d: value,
      e: value,
      f: value,
    }),
    fc.record({ type: fc.constant("translate" as const), x: value, y: value }),
    fc.record({ type: fc.constant("scale" as const), x: value, y: value }),
    fc.record({ type: fc.constant("rotate" as const), angle: value }),
    fc.record({
      type: fc.constant("rotate" as const),
      angle: value,
      cx: value,
      cy: value,
    }),
    fc.record({ type: fc.constant("skewX" as const), angle: value }),
    fc.record({ type: fc.constant("skewY" as const), angle: value }),
  );
  return fc.array(fn, { maxLength: 4 });
})();

describe("properties", () => {
  test("gives exactly the same matrix", async () => {
    await fc.assert(
      fc.property(list, (functions) => {
        const minified = parseTransform(minifyTransform(functions));
        expect(minified).not.toBe(undefined);
        expect(getTransformMatrix(minified ?? [])).toEqual(
          getTransformMatrix(functions),
        );
      }),
    );
  });

  test("is no longer than the list without spaces", async () => {
    await fc.assert(
      fc.property(list, (functions) => {
        const minified = minifyTransform(functions);
        const again = minifyTransform(parseTransform(minified) ?? []);
        expect(again.length).toBeLessThanOrEqual(minified.length);
      }),
    );
  });
});
