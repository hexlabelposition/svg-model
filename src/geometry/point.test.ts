import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { parsePath, stringifyPath, type SvgPathSegment } from "../paths";
import { getPathLength } from "./length";
import { getPathPointAtLength, type SvgPathPoint } from "./point";

const at = (d: string, distance: number): SvgPathPoint => {
  const point = getPathPointAtLength(parsePath(d) ?? [], distance);
  if (point === undefined) throw new Error("No point");
  return point;
};

const expectClose = (actual: SvgPathPoint, expected: number[]) => {
  const [x, y, angle] = expected;
  expect(actual.x).toBeCloseTo(x ?? NaN, 9);
  expect(actual.y).toBeCloseTo(y ?? NaN, 9);
  expect(actual.angle).toBeCloseTo(angle ?? NaN, 7);
};

const root = Math.SQRT1_2;
const parabola = (2 * Math.sqrt(5) + Math.asinh(2)) / 4;

describe("getPathPointAtLength", () => {
  test.each<[string, number, number[]]>([
    ["M0 0 L10 0", 4, [4, 0, 0]],
    ["M10 0 H0", 4, [6, 0, 180]],
    ["M0 0 v-10", 4, [0, -4, -90]],
    ["M0 0 L3 4 Z", 7.5, [1.5, 2, (Math.atan2(-4, -3) * 180) / Math.PI]],
    ["M0 0 H10 V10", 15, [10, 5, 90]],
    ["M0 0 H10 M50 50 v10", 12, [50, 52, 90]],
    // Circular arcs, both directions.
    ["M1 0 A1 1 0 0 1 -1 0", Math.PI / 4, [root, root, 135]],
    ["M1 0 A1 1 0 0 0 -1 0", Math.PI / 4, [root, -root, -135]],
    ["M0 0 A0 5 0 0 1 10 0", 4, [4, 0, 0]],
    // An ellipse at its top, a quarter of the perimeter 8 E(√3 / 2).
    ["M2 0 A2 1 0 0 1 -2 0", 9.688448220547675 / 4, [0, 1, 180]],
    ["M0 2 A2 1 90 0 1 0 -2", 9.688448220547675 / 4, [-1, 0, -90]],
    // The parabola y = x², from 0 to 1 and on to 2.
    ["M0 0 Q1 0 2 4", parabola, [1, 1, (Math.atan2(2, 1) * 180) / Math.PI]],
    ["M0 0 C0 10 10 10 10 0", -1, [0, 0, 90]],
    // Speed along the line is not constant: x = 30 t² - 20 t³.
    ["M0 0 C0 0 10 0 10 0", 10 * (3 * 0.09 - 2 * 0.027), [2.16, 0, 0]],
    [
      "M0 0 C0 10 10 10 10 0",
      getPathLength(parsePath("M0 0 C0 10 10 10 10 0") ?? []) / 2,
      [5, 7.5, 0],
    ],
  ])("finds the point of %s at %d", (d, distance, expected) => {
    expectClose(at(d, distance), expected);
  });

  test("stays at the ends beyond them", () => {
    const d = "M1 2 H11 V22";
    const start = { x: 1, y: 2, angle: 0 };
    const end = { x: 11, y: 22, angle: 90 };
    expect(at(d, -5)).toEqual(start);
    expect(at(d, -Infinity)).toEqual(start);
    expect(at(d, 0)).toEqual(start);
    expect(at(d, 30)).toEqual(end);
    expect(at(d, 31)).toEqual(end);
    expect(at(d, Infinity)).toEqual(end);
  });

  test("gives the end of the earlier segment where two meet", () => {
    expect(at("M0 0 H10 V10", 10)).toEqual({ x: 10, y: 0, angle: 0 });
    expect(at("M0 0 H10 M50 50 V60", 10)).toEqual({ x: 10, y: 0, angle: 0 });
  });

  test.each<[string, number, number]>([
    // Control points on an end point.
    ["M0 0 C0 0 0 10 10 10", 0, 90],
    ["M0 0 C10 0 10 10 10 10", 100, 90],
    ["M0 0 C0 0 0 0 10 10", 0, 45],
    ["M0 0 C10 10 10 10 10 10", 100, 45],
    ["M0 0 Q0 0 0 10", 0, 90],
    ["M0 0 Q0 10 0 10", 100, 90],
    // A curve that turns back at its middle still arrives forwards.
    ["M0 0 Q10 0 0 0", 5, 0],
    ["M0 0 Q10 0 0 0", 6, 180],
  ])("gives a direction where %s stops, at %d", (d, distance, angle) => {
    expect(at(d, distance).angle).toBeCloseTo(angle, 9);
  });

  test.each<[string, SvgPathPoint]>([
    ["M10 20", { x: 10, y: 20, angle: 0 }],
    ["M10 20 Z", { x: 10, y: 20, angle: 0 }],
    ["M10 20 L10 20", { x: 10, y: 20, angle: 0 }],
    ["M10 20 A5 5 0 0 1 10 20", { x: 10, y: 20, angle: 0 }],
    ["M10 20 H15 M50 50", { x: 15, y: 20, angle: 0 }],
  ])("skips what draws nothing in %s", (d, expected) => {
    expect(at(d, 100)).toEqual(expected);
  });

  test("returns undefined for an empty path", () => {
    expect(getPathPointAtLength([], 0)).toBeUndefined();
  });

  test("throws for NaN and for path data without a moveto first", () => {
    expect(() => at("M0 0 H1", NaN)).toThrow(TypeError);
    expect(() => getPathPointAtLength([{ type: "L", x: 0, y: 0 }], 0)).toThrow(
      TypeError,
    );
  });
});

const coordinate = fc
  .integer({ min: -100_000, max: 100_000 })
  .map((value) => value / 100);
const point = { x: coordinate, y: coordinate };
const segment: fc.Arbitrary<SvgPathSegment> = fc.oneof(
  fc.record({ type: fc.constantFrom("L" as const, "l" as const), ...point }),
  fc.record({
    type: fc.constantFrom("C" as const, "c" as const),
    x1: coordinate,
    y1: coordinate,
    x2: coordinate,
    y2: coordinate,
    ...point,
  }),
  fc.record({
    type: fc.constantFrom("Q" as const, "q" as const),
    x1: coordinate,
    y1: coordinate,
    ...point,
  }),
  fc
    .record({
      type: fc.constant("A" as const),
      rx: fc.integer({ min: 1000, max: 100_000 }).map((value) => value / 100),
      ratio: fc.integer({ min: 20, max: 500 }),
      rotation: fc.integer({ min: -360, max: 360 }),
      largeArc: fc.boolean(),
      sweep: fc.boolean(),
      ...point,
    })
    .map(({ ratio, ...rest }) => ({ ...rest, ry: (rest.rx * ratio) / 100 })),
  fc.record({ type: fc.constant("Z" as const) }),
);
const path = fc
  .tuple(
    fc.record({ type: fc.constant("M" as const), ...point }),
    fc.array(segment, { minLength: 1, maxLength: 5 }),
  )
  .map(([first, rest]): SvgPathSegment[] => [first, ...rest]);
const part = fc.double({ min: 0.001, max: 0.999, noNaN: true });

describe("getPathPointAtLength on random paths", () => {
  // The first part of a curve, cut at the parameter t by de Casteljau, has
  // a length of its own; the point at that length is where it was cut.
  test("finds the point where a curve is cut", async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.tuple(coordinate, coordinate), {
          minLength: 3,
          maxLength: 4,
        }),
        part,
        (points, t) => {
          const cut: [number, number][] = [];
          let level = points;
          while (level.length > 0) {
            const [first] = level;
            if (first) cut.push(first);
            level = level.slice(1).map(([x, y], index) => {
              const [px, py] = level[index] ?? [0, 0];
              return [px + (x - px) * t, py + (y - py) * t];
            });
          }
          const curve = (list: [number, number][]) =>
            parsePath(
              `M${String(list[0])} ${list.length === 4 ? "C" : "Q"}${list.slice(1).join(" ")}`,
            ) ?? [];
          const whole = curve(points);
          const actual = getPathPointAtLength(whole, getPathLength(curve(cut)));
          const [x, y] = cut.at(-1) ?? [NaN, NaN];
          const scale = Math.max(1, getPathLength(whole));
          expect(
            Math.hypot((actual?.x ?? NaN) - x, (actual?.y ?? NaN) - y),
          ).toBeLessThan(1e-8 * scale);
        },
      ),
      { numRuns: 1000 },
    );
  });

  test("gives the angle of the step to the next point", async () => {
    await fc.assert(
      fc.property(path, part, (segments, where) => {
        const length = getPathLength(segments);
        fc.pre(length > 1);
        const step = length * 1e-6;
        const before = getPathPointAtLength(segments, length * where - step);
        const middle = getPathPointAtLength(segments, length * where);
        const after = getPathPointAtLength(segments, length * where + step);
        if (!before || !middle || !after) throw new Error("No point");
        const dx = after.x - before.x;
        const dy = after.y - before.y;
        // Skip corners and cusps, where the chord is shorter than the way.
        fc.pre(Math.hypot(dx, dy) > 2 * step * (1 - 1e-6));
        const chord = (Math.atan2(dy, dx) * 180) / Math.PI;
        const turn = Math.abs(chord - middle.angle) % 360;
        expect(Math.min(turn, 360 - turn)).toBeLessThan(0.2);
      }),
      { numRuns: 1000 },
    );
  });
});

// The browser tests measure with getPointAtLength(). The global is typed
// here, because the library and its tests have no DOM types.
interface PathElement {
  setAttribute(name: string, value: string): void;
  getTotalLength(): number;
  getPointAtLength(distance: number): { x: number; y: number };
  append(node: PathElement): void;
  remove(): void;
}
const { document } = globalThis as {
  document?: {
    createElementNS(namespace: string, name: string): PathElement;
    body: { append(node: PathElement): void };
  };
};

describe.skipIf(document === undefined)("getPathPointAtLength, DOM", () => {
  test("gives the point of getPointAtLength()", async () => {
    if (document === undefined) return;
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    const element = document.createElementNS(namespace, "path");
    document.body.append(svg);
    svg.append(element);
    try {
      await fc.assert(
        fc.property(path, part, (segments, where) => {
          const d = stringifyPath(segments);
          element.setAttribute("d", d);
          const length = getPathLength(segments);
          fc.pre(length > 1);
          // Firefox measures a curve that runs along a line too short.
          fc.pre(Math.abs(element.getTotalLength() / length - 1) < 1e-3);
          const expected = element.getPointAtLength(length * where);
          const actual = getPathPointAtLength(segments, length * where);
          expect(
            Math.hypot(
              (actual?.x ?? NaN) - expected.x,
              (actual?.y ?? NaN) - expected.y,
            ),
            `${String(length * where)} of ${d}`,
          ).toBeLessThan(2e-3 * length);
        }),
        { numRuns: 500, endOnFailure: true },
      );
    } finally {
      svg.remove();
    }
  });
});
