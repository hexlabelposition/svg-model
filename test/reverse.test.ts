import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  getPathLength,
  getPointAtLength,
  parsePath,
  reversePath,
  splitPath,
} from "../src/index";

// Properties (ARCHITECTURE.md#reversing). Lines have a length, since one
// without cannot be told from the line of a `Z` that draws nothing.

const number = fc.integer({ min: -20, max: 20 });
const radius = fc.integer({ min: 1, max: 20 });
const drawto = fc.oneof(
  fc
    .tuple(number, number)
    .filter(([x, y]) => x !== 0 || y !== 0)
    .map(([x, y]) => `l${String(x)} ${String(y)}`),
  fc
    .array(number, { minLength: 6, maxLength: 6 })
    .map((values) => `c${values.join(" ")}`),
  fc
    .array(number, { minLength: 4, maxLength: 4 })
    .map((values) => `q${values.join(" ")}`),
  fc
    .tuple(radius, radius, number, fc.nat(1), fc.nat(1), number, number)
    .map((values) => `a${values.join(" ")}`),
);
const subpath = fc
  .tuple(
    number,
    number,
    fc.array(drawto, { minLength: 1, maxLength: 6 }),
    fc.constantFrom("", "z"),
  )
  .map(([x, y, commands, end]) =>
    [`M${String(x)} ${String(y)}`, ...commands, end].join(""),
  );
const read = (text: string) => parsePath(text) ?? [];

describe("reversePath", () => {
  test("gives the path back when reversed twice", async () => {
    await fc.assert(
      fc.property(fc.array(subpath, { maxLength: 4 }), (subpaths) => {
        const path = read(subpaths.join(""));
        expect(reversePath(reversePath(path))).toEqual(splitPath(path).flat());
      }),
    );
  });

  test("draws the same points from the other end", async () => {
    await fc.assert(
      fc.property(
        subpath,
        fc.double({ min: 0, max: 1, noNaN: true }),
        (text, part) => {
          const path = read(text);
          const reversed = reversePath(path);
          const length = getPathLength(path);
          const slack = 1e-6 * Math.max(1, length);
          expect(Math.abs(getPathLength(reversed) - length)).toBeLessThan(
            slack,
          );
          const from = getPointAtLength(path, length * part);
          const to = getPointAtLength(reversed, length * (1 - part));
          if (from === undefined || to === undefined) throw new Error(text);
          expect(Math.hypot(from.x - to.x, from.y - to.y)).toBeLessThan(slack);
        },
      ),
    );
  });
});
