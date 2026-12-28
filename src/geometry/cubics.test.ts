import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  parsePath,
  roundPath,
  stringifyPath,
  type SvgPathSegment,
} from "../paths";
import { toCenterArc, arcPoint } from "../shared";
import { pathToCubics } from "./cubics";

/** Converts path data to curves, rounded to 2 places, and writes it back. */
const convert = (text: string): string =>
  stringifyPath(roundPath(pathToCubics(parsePath(text) ?? []), 2));

/** The point of a cubic curve at a parameter, on one axis. */
const cubic = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  (1 - t) ** 3 * p0 +
  3 * (1 - t) ** 2 * t * p1 +
  3 * (1 - t) * t ** 2 * p2 +
  t ** 3 * p3;

describe("pathToCubics", () => {
  test.each([
    ["M1 2 C3 4 5 6 7 8 s1 1 2 2", "M1 2 C3 4 5 6 7 8 C9 10 8 9 9 10"],
    ["M0 0 h3 v3", "M0 0 C1 0 2 0 3 0 C3 1 3 2 3 3"],
    ["M0 0 Q3 0 3 3 T6 6", "M0 0 C2 0 3 1 3 3 C3 5 4 6 6 6"],
    // `Z` stays, and the next command starts where it goes.
    ["M3 3 h3 z v3", "M3 3 C4 3 5 3 6 3 Z C3 4 3 5 3 6"],
    ["M1 2 M3 4", "M1 2 M3 4"],
  ])("converts %s", (input, output) => {
    expect(convert(input)).toBe(output);
  });

  test.each([
    ["a quarter", "M0 0 A5 5 0 0 1 5 5", "M0 0 C2.76 0 5 2.24 5 5"],
    ["the other way", "M5 5 A5 5 0 0 0 0 0", "M5 5 C5 2.24 2.76 0 0 0"],
    [
      "a half",
      "M0 0 A5 5 0 0 1 10 0",
      "M0 0 C0 -2.76 2.24 -5 5 -5 C7.76 -5 10 -2.76 10 0",
    ],
    [
      "radii that are too small",
      "M0 0 A1 1 0 0 1 10 0",
      "M0 0 C0 -2.76 2.24 -5 5 -5 C7.76 -5 10 -2.76 10 0",
    ],
    ["a zero radius", "M0 0 A0 5 0 0 1 3 0", "M0 0 C1 0 2 0 3 0"],
    ["an arc to its start", "M0 0 A5 5 0 0 1 0 0 h3", "M0 0 C1 0 2 0 3 0"],
  ])("converts an arc: %s", (_, input, output) => {
    expect(convert(input)).toBe(output);
  });

  test("ends an arc exactly at its end point", () => {
    const path = parsePath("M0.1 0.2 A3 7 25 1 0 0.3 0.7") ?? [];
    expect(pathToCubics(path).at(-1)).toMatchObject({ x: 0.3, y: 0.7 });
  });

  test("converts an empty path to an empty one", () => {
    expect(pathToCubics([])).toEqual([]);
  });

  test("leaves the path as it is and shares no segments with it", () => {
    const path = parsePath("M1 2 C3 4 5 6 7 8 A1 2 0 0 1 3 4 Z") ?? [];
    const copy = structuredClone(path);
    for (const segment of pathToCubics(path)) {
      expect(path).not.toContain(segment);
    }
    expect(path).toEqual(copy);
  });

  test("throws for a path without a moveto first", () => {
    const path: SvgPathSegment[] = [{ type: "L", x: 0, y: 0 }];
    expect(() => pathToCubics(path)).toThrow(TypeError);
  });
});

// Properties (ARCHITECTURE.md#converting-to-cubic-curves).

const number = fc.integer({ min: -100, max: 100 });
const parameter = fc.double({ min: 0, max: 1, noNaN: true });

describe("properties", () => {
  test("draws a quadratic curve at the same parameter", async () => {
    await fc.assert(
      fc.property(
        fc.tuple(number, number, number),
        parameter,
        ([p0, p1, p2], t) => {
          const [, curve] = pathToCubics([
            { type: "M", x: p0, y: 0 },
            { type: "Q", x1: p1, y1: 0, x: p2, y: 0 },
          ]);
          if (curve?.type !== "C") throw new Error("not a curve");
          expect(cubic(p0, curve.x1, curve.x2, curve.x, t)).toBeCloseTo(
            (1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t ** 2 * p2,
            9,
          );
        },
      ),
    );
  });

  test("stays within 0.03% of the radius of an arc", async () => {
    const radius = fc.integer({ min: 1, max: 100 });
    await fc.assert(
      fc.property(
        fc.record({
          rx: radius,
          ry: radius,
          rotation: number,
          largeArc: fc.boolean(),
          sweep: fc.boolean(),
          x: number,
          y: number,
        }),
        parameter,
        (values, t) => {
          const { rx, ry, rotation, largeArc, sweep, x, y } = values;
          fc.pre(x !== 0 || y !== 0);
          const arc = toCenterArc(
            0,
            0,
            rx,
            ry,
            rotation,
            largeArc,
            sweep,
            x,
            y,
          );
          if (arc === undefined) throw new Error("not an arc");
          const curves = pathToCubics([
            { type: "M", x: 0, y: 0 },
            { type: "A", ...values },
          ]).slice(1);
          expect(curves.length).toBeLessThanOrEqual(4);
          const size = Math.max(arc.rx, arc.ry);
          const step = arc.sweep / curves.length;
          expect(Math.abs(step)).toBeLessThan(Math.PI / 2 + 1e-6);

          let from: readonly [number, number] = [0, 0];
          for (const [index, curve] of curves.entries()) {
            if (curve.type !== "C") throw new Error("not a curve");
            const [x0, y0] = from;
            const at = (t: number) => ({
              x: cubic(x0, curve.x1, curve.x2, curve.x, t),
              y: cubic(y0, curve.y1, curve.y2, curve.y, t),
            });
            // The middle of each curve is on the arc, in its order.
            const middle = at(0.5);
            const [midX, midY] = arcPoint(
              arc,
              arc.start + (index + 0.5) * step,
            );
            expect(Math.hypot(middle.x - midX, middle.y - midY)).toBeLessThan(
              1e-6 * size,
            );
            // Mapped to the unit circle, every point is as far as the radius.
            const point = at(t);
            const dx = point.x - arc.cx;
            const dy = point.y - arc.cy;
            const cos = Math.cos(arc.phi);
            const sin = Math.sin(arc.phi);
            const distance = Math.hypot(
              (cos * dx + sin * dy) / arc.rx,
              (cos * dy - sin * dx) / arc.ry,
            );
            expect(Math.abs(distance - 1)).toBeLessThan(3e-4);
            from = [curve.x, curve.y];
          }
          expect(from).toEqual([x, y]);
        },
      ),
      { numRuns: 1000 },
    );
  });
});
