import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { createElement, type SvgElement } from "../ast";
import {
  getTransformMatrix,
  multiplyMatrices,
  parseTransform,
} from "../transforms";
import { getElementMatrix } from "./matrix";
import { transformElement } from "./transform";

const rect = (attributes: Record<string, string> = {}): SvgElement =>
  createElement("rect", { ...attributes, width: 5, height: 5 });

const matrixOf = (text: string) =>
  getTransformMatrix(parseTransform(text) ?? []);

describe("transformElement", () => {
  test.each<[string | undefined, string, string | undefined]>([
    [undefined, "rotate(45)", "rotate(45)"],
    [undefined, "rotate(45, 12, 12)", "rotate(45 12 12)"],
    ["", "translate(10)", "translate(10)"],
    ["scale(2)", "translate(10 0)", "translate(10 0) scale(2)"],
    ["translate(10 0)", "scale(2)", "scale(2) translate(10 0)"],
    ["translate(1 2)", "translate(3 4)", "translate(4 6)"],
    ["translate(0.1)", "translate(0.2)", "translate(0.3 0)"],
    ["translate(1 2)", "translate(-1 -2)", undefined],
    ["scale(2) rotate(9)", "scale(2 3)", "scale(4 6) rotate(9)"],
    ["rotate(30 5 6)", "rotate(15 5 6)", "rotate(45 5 6)"],
    ["rotate(30 5 6)", "rotate(15)", "rotate(15) rotate(30 5 6)"],
    ["rotate(350)", "rotate(10)", undefined],
    ["translate(1) scale(1) rotate(0) translate(2)", "", "translate(3 0)"],
    [
      "skewX(9) scale(2) translate(1)",
      "scale(1)",
      "skewX(9) scale(2) translate(1)",
    ],
    ["scale(2) translate(1) scale(3)", "translate(4)", "matrix(6 0 0 6 6 0)"],
    ["rotate(30)", "", "rotate(30)"],
    [undefined, "", undefined],
  ])("adds to %j the transform %j", (own, added, expected) => {
    const element = rect(own === undefined ? {} : { transform: own });
    expect(transformElement(element, added)).toBe(true);
    expect(element.attributes.transform).toBe(expected);
    expect("transform" in element.attributes).toBe(expected !== undefined);
  });

  test("takes a matrix", () => {
    const element = rect({ transform: "scale(2)" });
    const matrix = { a: 1, b: 0, c: 0, d: 1, e: 5, f: 6 };
    expect(transformElement(element, matrix)).toBe(true);
    expect(element.attributes.transform).toBe("matrix(1 0 0 1 5 6) scale(2)");
  });

  test("does not grow with each call", () => {
    const element = rect({ transform: "rotate(30)" });
    for (let step = 0; step < 100; step++) {
      transformElement(element, "translate(1 0.5) rotate(3)");
    }
    expect(element.attributes.transform?.length).toBeLessThan(140);
  });

  test("multiplies the matrix of the element from the left", async () => {
    const number = fc.integer({ min: -90, max: 90 }).map(String);
    const pair = fc.tuple(number, number).map((xy) => xy.join(" "));
    const list = fc
      .array(
        fc.oneof(
          pair.map((xy) => `translate(${xy})`),
          pair.map((xy) => `scale(${xy})`),
          number.map((angle) => `rotate(${angle})`),
          number.map((angle) => `rotate(${angle} 5 6)`),
        ),
        { maxLength: 3 },
      )
      .map((functions) => functions.join(" "));
    await fc.assert(
      fc.property(list, list, (own, added) => {
        const element = rect({ transform: own });
        const root = createElement("svg", {}, [element]);
        expect(transformElement(element, added)).toBe(true);
        const matrix = getElementMatrix(root, element);
        const expected = multiplyMatrices(matrixOf(added), matrixOf(own));
        for (const key of ["a", "b", "c", "d", "e", "f"] as const) {
          const value = expected[key];
          const actual = matrix?.[key] ?? NaN;
          expect(Math.abs(actual - value)).toBeLessThanOrEqual(
            1e-9 * Math.max(1, Math.abs(value)),
          );
        }
      }),
    );
  });

  test.each([
    createElement("svg"),
    createElement("tspan"),
    createElement("linearGradient"),
    createElement("svg:rect"),
    rect({ transform: "rotate(45deg)" }),
    rect({ "transform-origin": "center" }),
    rect({ style: "transform: none" }),
    rect({ style: "fill: red; Rotate: 5deg" }),
    rect({ style: "transform-origin: 5px 5px" }),
    rect({ style: "offset-path: none" }),
    rect({ transform: "scale(1e300)" }),
  ])("changes nothing of %j", (element) => {
    const before = structuredClone(element);
    expect(transformElement(element, "scale(1e300)")).toBe(false);
    expect(element).toEqual(before);
  });

  test("ignores other properties of style", () => {
    expect(transformElement(rect({ style: "fill:red" }), "scale(2)")).toBe(
      true,
    );
  });

  test.each(["rotate(45deg)", "none", "scale(2"])("throws for %j", (text) => {
    expect(() => transformElement(rect(), text)).toThrow(TypeError);
  });

  test("throws for a matrix that is not finite", () => {
    const matrix = { a: 1, b: 0, c: 0, d: 1, e: NaN, f: 0 };
    expect(() => transformElement(rect(), matrix)).toThrow(TypeError);
  });
});
