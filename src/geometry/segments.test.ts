import { describe, expect, test } from "vitest";
import { normalizePath, parsePath, type SvgPathSegment } from "../paths";
import { getPathLength } from "./length";
import { measurePathSegments } from "./segments";

const measure = (d: string) => measurePathSegments(parsePath(d) ?? []);

describe("measurePathSegments", () => {
  test("gives the length, start and end of each segment", () => {
    expect(measure("M0 0h3V4z")).toStrictEqual([
      { segment: { type: "M", x: 0, y: 0 }, start: 0, end: 0, length: 0 },
      { segment: { type: "L", x: 3, y: 0 }, start: 0, end: 3, length: 3 },
      { segment: { type: "L", x: 3, y: 4 }, start: 3, end: 7, length: 4 },
      { segment: { type: "Z" }, start: 7, end: 12, length: 5 },
    ]);
  });

  test("keeps segments that draw nothing", () => {
    const lengths = measure("M1 1 M0 0 l0 0 H2 Z Z m5 5 h1 a1 1 0 0 1 0 0");
    expect(lengths.map(({ length }) => length)).toEqual([
      0, 0, 0, 2, 2, 0, 0, 1, 0,
    ]);
  });

  test("has one item for each segment and ends at the length of the path", () => {
    const path =
      parsePath(
        "M1 2c1 2 3 4 5 0s3-4 5 0q1 5 4 2t1 1a3 2 20 0 1 4 4zm1 1a2 2 0 1 0 1 1h.1v.2z",
      ) ?? [];
    const measured = measurePathSegments(path);
    expect(measured.map(({ segment }) => segment)).toEqual(normalizePath(path));
    expect(measured).toHaveLength(path.length);
    expect(measured.at(-1)?.end).toBe(getPathLength(path));
    for (const [index, { start, end, length }] of measured.entries()) {
      expect(start).toBe(measured[index - 1]?.end ?? 0);
      // Each segment is measured on its own, up to the rounding of the sum.
      expect(end - start).toBeCloseTo(length, 12);
      expect(end).toBe(getPathLength(path.slice(0, index + 1)));
    }
  });

  test("does not follow later changes of the segments", () => {
    const end = { type: "L" as const, x: 10, y: 0 };
    const path: SvgPathSegment[] = [{ type: "M", x: 0, y: 0 }, end];
    const measured = measurePathSegments(path);
    end.x = 50;
    expect(measured[1]?.segment).toEqual({ type: "L", x: 10, y: 0 });
  });

  test("is empty for an empty path and throws for an invalid one", () => {
    expect(measurePathSegments([])).toEqual([]);
    expect(() => measurePathSegments([{ type: "L", x: 0, y: 0 }])).toThrow(
      TypeError,
    );
  });
});
