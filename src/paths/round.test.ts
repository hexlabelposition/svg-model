import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { normalizePath } from "./normalize";
import { parsePath } from "./parse";
import { roundPath } from "./round";
import { stringifyPath } from "./stringify";
import type { SvgPathSegment } from "./types";

/** Rounds path data and writes it back. */
const round = (text: string, decimals: number): string =>
  stringifyPath(roundPath(parsePath(text) ?? [], decimals));

describe("roundPath", () => {
  test.each<[string, number, string]>([
    ["M1.234 5.678 L9.876 5.4321", 2, "M1.23 5.68 L9.88 5.43"],
    ["M1.234 5.678 L9.876 5.4321", 0, "M1 6 L10 5"],
    ["M1.5 2.5 H3.25 V4.75", 1, "M1.5 2.5 H3.3 V4.8"],
    [
      "M0 0 C0.111 0.222 0.333 0.444 0.555 0.666",
      1,
      "M0 0 C0.1 0.2 0.3 0.4 0.6 0.7",
    ],
    ["M0 0 S0.111 0.222 0.333 0.444", 1, "M0 0 S0.1 0.2 0.3 0.4"],
    [
      "M0 0 Q0.111 0.222 0.333 0.444 T0.555 0.666",
      1,
      "M0 0 Q0.1 0.2 0.3 0.4 T0.6 0.7",
    ],
    ["M0 0 A5.56 4.44 30.5 1 0 9.99 0.01", 1, "M0 0 A5.6 4.4 30.5 1 0 10 0"],
    ["M1 2 z m1 1", 0, "M1 2 z m1 1"],
  ])("rounds %s to %i places", (input, decimals, output) => {
    expect(round(input, decimals)).toBe(output);
  });

  test("keeps the commands as written", () => {
    expect(round("m0.11 0.22 l0.33 0.44 h0.55 v0.66 Z", 1)).toBe(
      "m0.1 0.2 l0.3 0.5 h0.6 v0.6 Z",
    );
  });

  test("does not add up rounding errors of relative commands", () => {
    expect(round("M0 0 l0.004 0 l0.004 0 l0.004 0", 2)).toBe(
      "M0 0 l0 0 l0.01 0 l0 0",
    );
    expect(round("M0 0 h0.4 h0.4 h0.4 h0.4 h0.4", 0)).toBe(
      "M0 0 h0 h1 h0 h1 h0",
    );
  });

  test("writes relative numbers after Z from the rounded start", () => {
    expect(round("M0.04 0 l1 0 z l0.04 0", 1)).toBe("M0 0 l1 0 z l0.1 0");
  });

  test("writes exact differences, without binary noise", () => {
    expect(round("M0.1 0 l0.2 0", 1)).toBe("M0.1 0 l0.2 0");
  });

  test("turns -0 into 0", () => {
    expect(round("M-0.001 -0.001", 2)).toBe("M0 0");
  });

  describe("arcs", () => {
    test("keep their rotation", () => {
      expect(round("M0 0 A5 5 12.345 0 1 10 0", 1)).toBe(
        "M0 0 A5 5 12.345 0 1 10 0",
      );
    });

    test("keep radii that would become 0", () => {
      expect(round("M0 0 A0.004 1 0 0 1 0.004 0", 2)).toBe(
        "M0 0 A0.004 1 0 0 1 0.01 0",
      );
    });

    test("round the radii of a line", () => {
      expect(round("M0 0 A0 1.23 0 0 1 10 0", 1)).toBe(
        "M0 0 A0 1.2 0 0 1 10 0",
      );
    });

    test("keep radii too small to reach the end point", () => {
      // The radii are scaled up to a semicircle whatever their size; only
      // their ratio, which rounding would change from 2 to 1, matters.
      expect(round("M0 0 A0.12 0.06 0 0 1 10 0", 1)).toBe(
        "M0 0 A0.12 0.06 0 0 1 10 0",
      );
    });

    test("do not collapse onto their start", () => {
      expect(round("M0 0 A5 5 0 1 1 0.001 0", 2)).toBe(
        "M0 0 A5 5 0 1 1 0.01 0",
      );
      expect(round("M0 0 a5 5 0 1 1 0 -0.001", 1)).toBe(
        "M0 0 a5 5 0 1 1 0 -0.1",
      );
    });

    test("may end at their start when they did", () => {
      expect(round("M0 0 A5 5 0 1 1 0 0", 1)).toBe("M0 0 A5 5 0 1 1 0 0");
    });
  });

  test("returns a new array of new segments", () => {
    const path: SvgPathSegment[] = [{ type: "M", x: 1, y: 2 }];
    const result = roundPath(path, 1);
    expect(result).toEqual(path);
    expect(result).not.toBe(path);
    expect(result[0]).not.toBe(path[0]);
  });

  test("returns an empty path for an empty one", () => {
    expect(roundPath([], 2)).toEqual([]);
  });

  test.each([-1, 1.5, 101, Number.NaN, Infinity])(
    "throws a RangeError for %s places",
    (decimals) => {
      expect(() => roundPath([], decimals)).toThrow(RangeError);
    },
  );

  test("throws a TypeError if the path does not start with a moveto", () => {
    expect(() => roundPath([{ type: "L", x: 1, y: 2 }], 1)).toThrow(TypeError);
  });

  test("throws a TypeError for an unknown command", () => {
    const path = [
      { type: "M", x: 0, y: 0 },
      { type: "B", x: 1 },
    ] as unknown as SvgPathSegment[];
    expect(() => roundPath(path, 1)).toThrow(TypeError);
  });
});

/** A path of random commands with the given numbers. */
function pathOf(number: fc.Arbitrary<number>): fc.Arbitrary<SvgPathSegment[]> {
  const point = { x: number, y: number };
  const control = { x1: number, y1: number };
  const control2 = { x2: number, y2: number };
  const letter = <T extends string>(upper: T, lower: string) =>
    fc.constantFrom(upper, lower) as fc.Arbitrary<T>;

  const drawto: fc.Arbitrary<SvgPathSegment> = fc.oneof(
    fc.record({ type: letter("M", "m"), ...point }),
    fc.record({ type: letter("L", "l"), ...point }),
    fc.record({ type: letter("H", "h"), x: number }),
    fc.record({ type: letter("V", "v"), y: number }),
    fc.record({ type: letter("C", "c"), ...control, ...control2, ...point }),
    fc.record({ type: letter("S", "s"), ...control2, ...point }),
    fc.record({ type: letter("Q", "q"), ...control, ...point }),
    fc.record({ type: letter("T", "t"), ...point }),
    fc.record({
      type: letter("A", "a"),
      rx: number,
      ry: number,
      rotation: number,
      largeArc: fc.boolean(),
      sweep: fc.boolean(),
      ...point,
    }),
    fc.record({ type: letter("Z", "z") }),
  );

  return fc
    .tuple(
      fc.record({ type: letter("M", "m"), ...point }),
      fc.array(drawto, { maxLength: 20 }),
    )
    .map(([first, rest]) => [first, ...rest]);
}

/** Decimals with up to 4 places. */
const decimal = fc
  .double({ min: -1e4, max: 1e4, noNaN: true })
  .map((value) => Number(value.toFixed(4)) + 0);

const places = fc.integer({ min: 0, max: 3 });

/** The fields of a normalized segment that are points. */
const pointFields = ["x1", "y1", "x2", "y2", "x", "y"];

/** The number of decimal places of a number as `String` writes it. */
const decimalPlaces = (value: number): number =>
  String(value).split(".")[1]?.length ?? 0;

describe("properties", () => {
  test("moves every point by at most one and a half units", async () => {
    await fc.assert(
      fc.property(pathOf(decimal), places, (path, decimals) => {
        const before = normalizePath(path);
        const after = normalizePath(roundPath(path, decimals));
        // Reflected control points add the errors of two points.
        const tolerance = 1.5 * 10 ** -decimals + 1e-9;
        expect(after.map(({ type }) => type)).toEqual(
          before.map(({ type }) => type),
        );
        for (const [index, segment] of after.entries()) {
          const original: Record<string, unknown> = { ...before[index] };
          for (const [key, value] of Object.entries(segment)) {
            if (!pointFields.includes(key)) continue;
            const difference = Math.abs(
              (value as number) - (original[key] as number),
            );
            expect(difference).toBeLessThanOrEqual(tolerance);
          }
        }
      }),
    );
  });

  test("writes coordinates with at most the given places", async () => {
    await fc.assert(
      fc.property(pathOf(decimal), places, (path, decimals) => {
        for (const segment of roundPath(path, decimals)) {
          for (const [key, value] of Object.entries(segment)) {
            if (!pointFields.includes(key)) continue;
            expect(decimalPlaces(value as number)).toBeLessThanOrEqual(
              decimals,
            );
          }
        }
      }),
    );
  });

  test("rounds a rounded path to itself", async () => {
    await fc.assert(
      fc.property(pathOf(decimal), places, (path, decimals) => {
        const rounded = roundPath(path, decimals);
        expect(roundPath(rounded, decimals)).toEqual(rounded);
      }),
    );
  });

  test("changes nothing with as many places as the path has", async () => {
    await fc.assert(
      fc.property(pathOf(decimal), (path) => {
        expect(stringifyPath(roundPath(path, 4))).toBe(stringifyPath(path));
      }),
    );
  });
});
