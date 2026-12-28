import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { parsePath, type SvgPathSegment } from "../paths";
import { getPathLength } from "./length";
import { measurePath, type SvgPathMeasure } from "./measure";
import { getPathPointAtLength } from "./point";

const measure = (d: string): SvgPathMeasure => measurePath(parsePath(d) ?? []);

describe("measurePath", () => {
  test("gives the length and points in any order", () => {
    const { length, getPointAtLength } = measure("M0 0 H10 V10");
    expect(length).toBe(20);
    expect(getPointAtLength(15)).toEqual({ x: 10, y: 5, angle: 90 });
    expect(getPointAtLength(5)).toEqual({ x: 5, y: 0, angle: 0 });
    expect(getPointAtLength(10)).toEqual({ x: 10, y: 0, angle: 0 });
    expect(getPointAtLength(-Infinity)).toEqual({ x: 0, y: 0, angle: 0 });
    expect(getPointAtLength(Infinity)).toEqual({ x: 10, y: 10, angle: 90 });
  });

  test("has no points on an empty path", () => {
    const empty = measurePath([]);
    expect(empty.length).toBe(0);
    expect(empty.getPointAtLength(0)).toBeUndefined();
  });

  test("gives a new last point each time when nothing is drawn", () => {
    const { length, getPointAtLength } = measure("M1 2 M10 20 Z");
    expect(length).toBe(0);
    const point = getPointAtLength(5);
    expect(point).toEqual({ x: 10, y: 20, angle: 0 });
    if (point) point.x = 0;
    expect(getPointAtLength(5)).toEqual({ x: 10, y: 20, angle: 0 });
  });

  test("does not follow later changes of the segments", () => {
    const end = { type: "L" as const, x: 10, y: 0 };
    const path: SvgPathSegment[] = [{ type: "M", x: 0, y: 0 }, end];
    const { length, getPointAtLength } = measurePath(path);
    end.x = 50;
    path.push({ type: "L", x: 90, y: 90 });
    expect(length).toBe(10);
    expect(getPointAtLength(100)).toEqual({ x: 10, y: 0, angle: 0 });
  });

  test("throws for NaN, also on an empty path, and for invalid paths", () => {
    expect(() => measure("M0 0 H1").getPointAtLength(NaN)).toThrow(TypeError);
    expect(() => measurePath([]).getPointAtLength(NaN)).toThrow(TypeError);
    expect(() => measurePath([{ type: "L", x: 0, y: 0 }])).toThrow(TypeError);
  });

  // Small coordinates, so that segments of zero length, cusps and curves
  // along a line are common.
  test("agrees exactly with the functions that measure each time", async () => {
    const coordinate = fc.integer({ min: -4, max: 4 });
    const point = { x: coordinate, y: coordinate };
    const control = { x1: coordinate, y1: coordinate };
    const segment: fc.Arbitrary<SvgPathSegment> = fc.oneof(
      fc.record({
        type: fc.constantFrom("M" as const, "l" as const),
        ...point,
      }),
      fc.record({
        type: fc.constantFrom("C" as const, "c" as const),
        ...control,
        x2: coordinate,
        y2: coordinate,
        ...point,
      }),
      fc.record({ type: fc.constant("Q" as const), ...control, ...point }),
      fc.record({
        type: fc.constant("a" as const),
        rx: fc.integer({ min: 0, max: 5 }),
        ry: fc.integer({ min: 0, max: 5 }),
        rotation: fc.integer({ min: 0, max: 90 }),
        largeArc: fc.boolean(),
        sweep: fc.boolean(),
        ...point,
      }),
      fc.record({ type: fc.constant("Z" as const) }),
    );
    await fc.assert(
      fc.property(
        fc.array(segment, { maxLength: 8 }),
        fc.array(fc.double({ min: -0.1, max: 1.1, noNaN: true })),
        (rest, parts) => {
          const path: SvgPathSegment[] = [{ type: "M", x: 1, y: 2 }, ...rest];
          const measured = measurePath(path);
          expect(measured.length).toBe(getPathLength(path));
          // The ends of the segments too, where two of them meet.
          const distances = [
            ...parts.map((part) => part * measured.length),
            ...path.map((_, index) => getPathLength(path.slice(0, index + 1))),
          ];
          for (const distance of distances) {
            expect(measured.getPointAtLength(distance)).toEqual(
              getPathPointAtLength(path, distance),
            );
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});
