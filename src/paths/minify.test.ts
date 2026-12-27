import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { minifyPath } from "./minify";
import { normalizePath } from "./normalize";
import { parsePath } from "./parse";
import { stringifyPath } from "./stringify";
import type { SvgPathSegment } from "./types";

/** Minifies path data. */
const minify = (text: string): string => minifyPath(parsePath(text) ?? []);

/** Normalizes path data and writes it in the readable form. */
const normalize = (path: readonly SvgPathSegment[]): string =>
  stringifyPath(normalizePath(path));

describe("minifyPath", () => {
  test.each<[string, string]>([
    ["M10 20 L30 40", "m10 20 20 20"],
    ["M10 20 L10 30 L15.5 30", "m10 20v10h5.5"],
    ["M0 0 L100 100 L101 101", "m0 0 100 100 1 1"],
    ["m10 20 l5 5 l5 5", "m10 20 5 5 5 5"],
    ["M0 0 H10 M0 0 H10", "m0 0h10M0 0h10"],
    ["M1 2 L3 4 Z m1 1", "m1 2 2 2zm1 1"],
  ])("writes %s as %s", (input, output) => {
    expect(minify(input)).toBe(output);
  });

  describe("numbers", () => {
    test.each<[string, string]>([
      ["M0.5 -0.5", "m.5-.5"],
      ["M1.5 0.5", "m1.5.5"],
      ["M1 0.5", "m1 .5"],
      ["M1000000 0.00001", "m1e6 1e-5"],
      ["M100 0.001", "m100 .001"],
      ["M1.5 0.0002", "m1.5.0002"],
      ["M1.5 0.00002", "m1.5 2e-5"],
      ["M1.5 -0.0002", "m1.5-2e-4"],
      ["M1.5e-7 0.5", "m1.5e-7 .5"],
      ["m1e21 0", "m1e21 0"],
      ["m999999966950339200000 0", "m9.999999669503392e20 0"],
    ])("writes %s as %s", (input, output) => {
      expect(minify(input)).toBe(output);
    });

    test("does not round", () => {
      expect(minify("M0.1234567890123 0")).toBe("m.1234567890123 0");
    });
  });

  describe("relative or absolute", () => {
    test("chooses the shorter", () => {
      expect(minify("M100 100 L101 101 L5 5")).toBe("m100 100 1 1L5 5");
    });

    test("is relative only when the numbers read back exactly", () => {
      const path: SvgPathSegment[] = [
        { type: "M", x: 0.1, y: 1e-20 },
        { type: "L", x: 0.30000000000000004, y: 1 },
      ];
      expect(normalize(parsePath(minifyPath(path)) ?? [])).toBe(
        normalize(path),
      );
    });

    test("starts after Z from the start of the subpath", () => {
      expect(minify("M100 100 L200 100 Z L101 101")).toBe("m100 100h100zl1 1");
    });
  });

  describe("shorthand commands", () => {
    test("write lines along an axis as H and V", () => {
      expect(minify("M100 100 L100 200 L300 200")).toBe("m100 100v100h200");
    });

    test("write a reflected cubic control point as S", () => {
      expect(minify("M0 0 C10 10 20 10 30 0 C40 -10 50 -10 60 0")).toBe(
        "m0 0c10 10 20 10 30 0s20-10 30 0",
      );
    });

    test("write a cubic curve starting at the current point as S", () => {
      expect(minify("M0 0 L10 0 C10 0 20 10 30 0")).toBe("m0 0h10s10 10 20 0");
    });

    test("write a reflected quadratic control point as T", () => {
      expect(minify("M0 0 Q1 1 2 0 Q3 -1 4 0 Q5 1 6 0")).toBe(
        "m0 0q1 1 2 0t2 0 2 0",
      );
    });

    test("keep a control point that is not reflected", () => {
      expect(minify("M0 0 C10 10 20 10 30 0 C40 -9 50 -10 60 0")).toBe(
        "m0 0c10 10 20 10 30 0 10-9 20-10 30 0",
      );
    });
  });

  describe("arcs", () => {
    test("join their flags with each other and the next number", () => {
      expect(minify("M0 0 A5 5 0 0 1 10 0")).toBe("m0 0a5 5 0 0110 0");
      expect(minify("M0 0 A5 5 0 1 0 0.5 -0.5")).toBe("m0 0a5 5 0 10.5-.5");
    });

    test("keep a space between the rotation and the flags", () => {
      expect(minify("M0 0 A5 5 0.5 1 1 10 0")).toBe("m0 0a5 5 .5 1110 0");
    });

    test("may be relative", () => {
      expect(minify("M100 100 A5 5 0 0 1 110 100")).toBe(
        "m100 100a5 5 0 0110 0",
      );
    });
  });

  test("leaves out a letter a relative moveto implies", () => {
    // Writing the moveto absolute is as short, but the line after it would
    // then need its own letter.
    expect(minify("M10 10 L20 20 m1 1 l1 1")).toBe("m10 10 10 10m1 1 1 1");
  });

  test("returns an empty string for an empty path", () => {
    expect(minifyPath([])).toBe("");
  });

  test.each<[string, SvgPathSegment[]]>([
    ["NaN", [{ type: "M", x: Number.NaN, y: 0 }]],
    ["an infinity", [{ type: "M", x: 0, y: Infinity }]],
    [
      "a flag that is not a boolean",
      [
        { type: "M", x: 0, y: 0 },
        {
          type: "A",
          rx: 1,
          ry: 1,
          rotation: 0,
          largeArc: 1 as unknown as boolean,
          sweep: false,
          x: 1,
          y: 1,
        },
      ],
    ],
    ["a path without a moveto", [{ type: "L", x: 0, y: 0 }]],
  ])("throws a TypeError for %s", (_, path) => {
    expect(() => minifyPath(path)).toThrow(TypeError);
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

/** Small decimals, so that many points repeat and shorthands apply. */
const decimal = fc
  .integer({ min: -2000, max: 2000 })
  .map((value) => value / 100 + 0);

/**
 * Doubles of any precision, small enough that reflecting a control point,
 * `2 × current − control`, does not overflow.
 */
const double = fc.double({ min: -1e300, max: 1e300, noNaN: true });

describe("properties", () => {
  test.each([
    ["decimals", decimal],
    ["doubles", double],
  ])("reads back as the same path with %s", async (_, number) => {
    await fc.assert(
      fc.property(pathOf(number), (path) => {
        expect(normalize(parsePath(minifyPath(path)) ?? [])).toBe(
          normalize(path),
        );
      }),
    );
  });

  test("is no longer than the normalized path", async () => {
    await fc.assert(
      fc.property(pathOf(decimal), (path) => {
        expect(minifyPath(path).length).toBeLessThanOrEqual(
          normalize(path).length,
        );
      }),
    );
  });

  test("minifies a minified path to itself", async () => {
    await fc.assert(
      fc.property(pathOf(decimal), (path) => {
        const minified = minifyPath(path);
        expect(minifyPath(parsePath(minified) ?? [])).toBe(minified);
      }),
    );
  });
});
