import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { normalizePath } from "./normalize";
import { parsePath } from "./parse";
import { splitPathIntoSubpaths } from "./split";
import { stringifyPath } from "./stringify";
import type { SvgPathSegment } from "./types";

/** Splits path data and writes each subpath back. */
const split = (text: string): string[] =>
  splitPathIntoSubpaths(parsePath(text) ?? []).map(stringifyPath);

describe("splitPathIntoSubpaths", () => {
  test.each<[string, string[]]>([
    ["M1 2 L3 4", ["M1 2 L3 4"]],
    ["M0 0 L4 0 M1 1 L3 1", ["M0 0 L4 0", "M1 1 L3 1"]],
    ["M0 0 L4 0 L4 4 Z M1 1 L3 1", ["M0 0 L4 0 L4 4 Z", "M1 1 L3 1"]],
  ])("splits %s at every moveto", (input, output) => {
    expect(split(input)).toEqual(output);
  });

  test("makes relative and shorthand commands independent", () => {
    expect(split("m1 1 h2 m1 1 c0 1 1 2 2 2 s2 1 2 2")).toEqual([
      "M1 1 L3 1",
      "M4 2 C4 3 5 4 6 4 C7 4 8 5 8 6",
    ]);
  });

  test("starts a relative moveto after Z at the start of the closed one", () => {
    expect(split("M1 2 h4 v4 z m1 1 h2")).toEqual([
      "M1 2 L5 2 L5 6 Z",
      "M2 3 L4 3",
    ]);
  });

  test("adds a moveto to what follows Z without one", () => {
    expect(split("M1 2 h4 v4 z h-3 v1 z v5")).toEqual([
      "M1 2 L5 2 L5 6 Z",
      "M1 2 L-2 2 L-2 3 Z",
      "M1 2 L1 7",
    ]);
    expect(split("M1 2 h4 z z")).toEqual(["M1 2 L5 2 Z", "M1 2 Z"]);
  });

  test("keeps movetos that draw nothing", () => {
    expect(split("M1 2 M3 4 L5 6 M7 8")).toEqual(["M1 2", "M3 4 L5 6", "M7 8"]);
  });

  test("gives no subpaths for an empty path", () => {
    expect(splitPathIntoSubpaths([])).toEqual([]);
  });

  test("leaves the path as it is and shares no segments with it", () => {
    const path = parsePath("M1 2 L5 2 Z L3 4") ?? [];
    const copy = structuredClone(path);
    for (const segment of splitPathIntoSubpaths(path).flat()) {
      expect(path).not.toContain(segment);
      if (segment.type !== "Z") segment.x += 1;
    }
    expect(path).toEqual(copy);
  });

  test.each<[unknown[]]>([
    [[{ type: "L", x: 0, y: 0 }]],
    [[{ type: "M", x: 0, y: 0 }, { type: "X" }]],
  ])("throws for %j", (path) => {
    expect(() => splitPathIntoSubpaths(path as SvgPathSegment[])).toThrow(
      TypeError,
    );
  });
});

// Properties (ARCHITECTURE.md#splitting-into-subpaths), on paths with many
// closed subpaths and movetos.

const path = fc
  .array(
    fc.constantFrom(
      "M3 4",
      "m1 -2",
      "L5 6",
      "h2",
      "c1 2 3 4 5 6",
      "s1 2 3 4",
      "t3 1",
      "a2 3 10 0 1 4 5",
      "Z",
      "z",
    ),
    { maxLength: 20 },
  )
  .map((commands) => parsePath(["m1 2", ...commands].join("")) ?? []);

describe("properties", () => {
  test("gives subpaths with one moveto, first, and at most one Z, last", async () => {
    await fc.assert(
      fc.property(path, (path) => {
        for (const subpath of splitPathIntoSubpaths(path)) {
          const types = subpath.map(({ type }) => type).join("");
          expect(types).toMatch(/^M[LCQA]*Z?$/);
        }
      }),
    );
  });

  test("only adds movetos to the current point", async () => {
    await fc.assert(
      fc.property(path, (path) => {
        const normalized = normalizePath(path);
        const joined = splitPathIntoSubpaths(path).flat();
        // Without the movetos added after `Z`, it is the normalized path.
        let start: unknown;
        let next = 0;
        for (const segment of joined) {
          const expected = normalized[next];
          if (segment.type === "M" && expected?.type !== "M") {
            expect(normalized[next - 1]).toEqual({ type: "Z" });
            expect(segment).toEqual(start);
          } else {
            expect(segment).toEqual(expected);
            next += 1;
          }
          if (segment.type === "M") start = segment;
        }
        expect(next).toBe(normalized.length);
      }),
    );
  });
});
