import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  getTransformMatrix,
  parseTransform,
  type SvgMatrix,
} from "../transforms";
import { getPathDecimalPlaces } from "./precision";

const box = (width: number, height = width) => ({ x: 0, y: 0, width, height });
const matrixOf = (text: string): SvgMatrix =>
  getTransformMatrix(parseTransform(text) ?? []);

describe("getPathDecimalPlaces", () => {
  test.each<[number, string, number]>([
    [24, "", 3],
    [16, "", 3],
    [100, "", 3],
    [1000, "", 2],
    [100000, "", 0],
    [1, "", 5],
    [24, "scale(10)", 4],
    [24, "scale(0.1)", 2],
    [24, "scale(1 10)", 4],
    [24, "rotate(30) translate(1000 1000)", 3],
    [24, "skewX(45)", 4],
  ])(
    "gives a drawing of %i through %j %i places",
    (size, transform, places) => {
      expect(getPathDecimalPlaces(box(size), matrixOf(transform))).toBe(places);
    },
  );

  test("uses the larger side", () => {
    expect(getPathDecimalPlaces(box(10, 1000), matrixOf(""))).toBe(2);
  });

  test("gives undefined for a matrix that draws nothing", () => {
    expect(getPathDecimalPlaces(box(24), matrixOf("scale(0)"))).toBe(undefined);
  });

  test("gives places for a matrix that draws a path onto a line", () => {
    expect(getPathDecimalPlaces(box(24), matrixOf("matrix(1 1 1 1 0 0)"))).toBe(
      4,
    );
  });

  test("gives undefined for an empty drawing", () => {
    expect(getPathDecimalPlaces(box(0), matrixOf(""))).toBe(undefined);
  });

  test.each([
    [1e-94, 99],
    [1e-95, 100],
    [1e-96, undefined],
    [1e-200, undefined],
  ])("gives a drawing of %d %s places", (size, places) => {
    expect(getPathDecimalPlaces(box(size), matrixOf(""))).toBe(places);
  });

  test("keeps the error within 10⁻⁴ of the drawing", async () => {
    const value = fc.double({ min: -100, max: 100, noNaN: true });
    await fc.assert(
      fc.property(
        fc.double({ min: 1e-3, max: 1e6, noNaN: true }),
        value,
        value,
        value,
        value,
        (size, a, b, c, d) => {
          const matrix = { a, b, c, d, e: 0, f: 0 };
          const places = getPathDecimalPlaces(box(size), matrix);
          if (places === undefined) return;
          // One and a half units, stretched by the matrix at most by the
          // sum of the absolute values of a column.
          const error = 1.5 * 10 ** -places;
          const stretch = Math.max(Math.hypot(a, b), Math.hypot(c, d));
          expect(error * stretch).toBeLessThanOrEqual(
            1e-4 * size * (1 + 1e-12),
          );
          // One place fewer would not be enough.
          if (places > 0) {
            const coarser = 1.5 * 10 ** -(places - 1);
            expect(coarser * Math.hypot(a, b, c, d)).toBeGreaterThan(
              (1e-4 * size) / 2,
            );
          }
        },
      ),
    );
  });
});
