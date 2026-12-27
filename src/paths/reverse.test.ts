import { describe, expect, test } from "vitest";
import { parsePath } from "./parse";
import { reversePath } from "./reverse";
import { stringifyPath } from "./stringify";
import type { SvgPathSegment } from "./types";

/** Reverses path data and writes it back. */
const reverse = (text: string): string =>
  stringifyPath(reversePath(parsePath(text) ?? []));

describe("reversePath", () => {
  test.each([
    ["M1 2 L3 4 h5", "M8 4 L3 4 L1 2"],
    ["M0 0 C1 2 3 4 5 6", "M5 6 C3 4 1 2 0 0"],
    ["M0 0 Q1 2 3 4", "M3 4 Q1 2 0 0"],
    ["M0 0 A5 6 30 1 0 3 4", "M3 4 A5 6 30 1 1 0 0"],
    ["M0 0 q1 2 2 0 t2 0", "M4 0 Q3 -2 2 0 Q1 2 0 0"],
  ])("reverses the open path %s", (input, output) => {
    expect(reverse(input)).toBe(output);
  });

  test.each([
    ["M0 0 L4 0 L4 4 Z", "M0 0 L4 4 L4 0 Z"],
    // The line of `Z` comes first, and a curve cannot become a `Z`.
    ["M0 0 Q2 2 4 0 L4 4 Z", "M0 0 L4 4 L4 0 Q2 2 0 0 Z"],
    ["M0 0 L4 0 Q4 4 0 0 Z", "M0 0 Q4 4 4 0 Z"],
    ["M0 0 Q2 2 4 0 Q4 4 0 0 Z", "M0 0 Q4 4 4 0 Q2 2 0 0 Z"],
    // A line to the start before `Z` stays one.
    ["M0 0 L4 0 L4 4 L0 0 Z", "M0 0 L4 4 L4 0 L0 0 Z"],
    ["M1 2 Z", "M1 2 Z"],
  ])("keeps the closed path %s closed and its start", (input, output) => {
    expect(reverse(input)).toBe(output);
  });

  test("reverses the order of subpaths", () => {
    expect(reverse("M0 0 h4 M5 5 h1 v1 z h-3 M8 9")).toBe(
      "M8 9 M2 5 L5 5 M5 5 L6 6 L6 5 Z M4 0 L0 0",
    );
  });

  test("reverses an empty path to an empty one", () => {
    expect(reversePath([])).toEqual([]);
  });

  test("leaves the path as it is", () => {
    const path = parsePath("M0 0 C1 2 3 4 5 6 A1 2 0 0 1 3 4 Z") ?? [];
    const copy = structuredClone(path);
    reversePath(path);
    expect(path).toEqual(copy);
  });

  test("throws for a path without a moveto first", () => {
    const path: SvgPathSegment[] = [{ type: "L", x: 0, y: 0 }];
    expect(() => reversePath(path)).toThrow(TypeError);
  });
});
