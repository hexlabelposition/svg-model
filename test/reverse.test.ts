import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  getPathLength,
  getPathPointAtLength,
  parsePath,
  reversePath,
  splitPathIntoSubpaths,
  type SvgNormalizedPathSegment,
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

/**
 * Leaves out a line to the start right before `Z`, which draws the same line
 * without it, unless the subpath begins with a line. Reversed, both forms
 * begin with that line, so reversing again cannot tell which one it was.
 *
 * @example
 * ```ts
 * // M0 0 Q0 5 5 5 L0 0 Z becomes M0 0 Q0 5 5 5 Z
 * withoutClosingLine(splitPathIntoSubpaths(parsePath("M0 0 Q0 5 5 5 L0 0 Z")!)[0]!);
 * ```
 */
function withoutClosingLine(
  subpath: SvgNormalizedPathSegment[],
): SvgNormalizedPathSegment[] {
  const start = subpath[0];
  const line = subpath.at(-2);
  if (
    subpath.at(-1)?.type === "Z" &&
    subpath[1]?.type !== "L" &&
    start?.type === "M" &&
    line?.type === "L" &&
    line.x === start.x &&
    line.y === start.y
  ) {
    return [...subpath.slice(0, -2), ...subpath.slice(-1)];
  }
  return subpath;
}

describe("reversePath", () => {
  test("gives the path back when reversed twice", async () => {
    await fc.assert(
      fc.property(fc.array(subpath, { maxLength: 4 }), (subpaths) => {
        const path = read(subpaths.join(""));
        expect(reversePath(reversePath(path))).toEqual(
          splitPathIntoSubpaths(path).flatMap(withoutClosingLine),
        );
      }),
    );
  });

  test("leaves a closing line after a curve to Z when reversed twice", () => {
    const path = read("M0 0 Q0 5 5 5 L0 0 Z");
    expect(reversePath(reversePath(path))).toEqual(read("M0 0 Q0 5 5 5 Z"));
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
          const from = getPathPointAtLength(path, length * part);
          const to = getPathPointAtLength(reversed, length * (1 - part));
          if (from === undefined || to === undefined) throw new Error(text);
          expect(Math.hypot(from.x - to.x, from.y - to.y)).toBeLessThan(slack);
        },
      ),
    );
  });
});
