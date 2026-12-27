import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import type { SvgElement } from "../ast";
import { stringifyPath } from "../paths";
import { shapeToPath } from "./shape-to-path";

const shape = (
  name: string,
  attributes: Record<string, string> = {},
): SvgElement => ({ type: "element", name, attributes, children: [] });

/** The path of a shape as text, or `undefined`. */
const path = (
  name: string,
  attributes?: Record<string, string>,
): string | undefined => {
  const segments = shapeToPath(shape(name, attributes));
  return segments && stringifyPath(segments);
};

const square = "M0 0 L10 0 L10 10 L0 10 Z";
const circle =
  "M5 0 A5 5 0 0 1 0 5 A5 5 0 0 1 -5 0 A5 5 0 0 1 0 -5 A5 5 0 0 1 5 0 Z";

describe("shapeToPath", () => {
  test.each<[string, Record<string, string>, string]>([
    [
      "rect",
      { x: "1", y: "2", width: "10", height: "6" },
      "M1 2 L11 2 L11 8 L1 8 Z",
    ],
    [
      "rect",
      { width: "10", height: "6", rx: "2" },
      "M2 0 L8 0 A2 2 0 0 1 10 2 L10 4 A2 2 0 0 1 8 6 L2 6 A2 2 0 0 1 0 4 L0 2 A2 2 0 0 1 2 0 Z",
    ],
    [
      "circle",
      { cx: "5", cy: "5", r: "3" },
      "M8 5 A3 3 0 0 1 5 8 A3 3 0 0 1 2 5 A3 3 0 0 1 5 2 A3 3 0 0 1 8 5 Z",
    ],
    [
      "ellipse",
      { rx: "4", ry: "2" },
      "M4 0 A4 2 0 0 1 0 2 A4 2 0 0 1 -4 0 A4 2 0 0 1 0 -2 A4 2 0 0 1 4 0 Z",
    ],
    ["line", { x1: "1", y1: "2", x2: "3" }, "M1 2 L3 0"],
    ["line", {}, "M0 0 L0 0"],
    ["polyline", { points: "0,0 10,0 10-5" }, "M0 0 L10 0 L10 -5"],
    ["polygon", { points: " 0 0 10 0 10 5 " }, "M0 0 L10 0 L10 5 Z"],
    ["polyline", { points: "1.5.5-1-2" }, "M1.5 0.5 L-1 -2"],
    ["polygon", { points: "1 2" }, "M1 2 Z"],
    ["path", { d: "m1 2h3v4z" }, "M1 2 L4 2 L4 6 Z"],
  ])("converts %s %o", (name, attributes, expected) => {
    expect(path(name, attributes)).toBe(expected);
  });

  test("does not change the element", () => {
    const element = shape("rect", { width: "10", height: "6" });
    const before = structuredClone(element);
    shapeToPath(element);
    expect(element).toEqual(before);
  });

  test("adds coordinates exactly", () => {
    expect(path("rect", { x: "0.1", width: "0.2", height: "1" })).toBe(
      "M0.1 0 L0.3 0 L0.3 1 L0.1 1 Z",
    );
  });

  describe("radii of rect", () => {
    const start = (attributes: Record<string, string>) =>
      shapeToPath(shape("rect", { width: "10", height: "6", ...attributes }))
        ?.slice(0, 3)
        .at(-1);

    test.each<[Record<string, string>, number, number]>([
      [{ ry: "2" }, 2, 2],
      [{ rx: "auto", ry: "2" }, 2, 2],
      [{ rx: "1", ry: "2" }, 1, 2],
      [{ rx: "100" }, 5, 3],
      [{ rx: "4" }, 4, 3],
      [{ rx: "-1", ry: "2" }, 2, 2],
    ])("%o gives %d and %d", (attributes, rx, ry) => {
      expect(start(attributes)).toMatchObject({ type: "A", rx, ry });
    });

    test.each([
      { rx: "0", ry: "2" },
      { rx: "2", ry: "0" },
      { rx: "auto" },
      { rx: "-1" },
    ])("%o gives square corners", (attributes) => {
      expect(path("rect", { width: "10", height: "10", ...attributes })).toBe(
        square,
      );
    });
  });

  test("uses the other radius of an ellipse for auto", () => {
    expect(path("ellipse", { rx: "5" })).toBe(circle);
    expect(path("ellipse", { rx: "auto", ry: "5" })).toBe(circle);
  });

  test.each<[string, Record<string, string>]>([
    ["rect", {}],
    ["rect", { width: "10" }],
    ["rect", { width: "auto", height: "10" }],
    ["rect", { width: "-1", height: "10" }],
    ["circle", {}],
    ["circle", { r: "-1" }],
    ["ellipse", {}],
    ["ellipse", { rx: "5", ry: "0" }],
    ["polyline", {}],
    ["polygon", { points: " \n" }],
    ["path", {}],
    ["path", { d: "" }],
  ])("gives an empty path for %s %o", (name, attributes) => {
    expect(shapeToPath(shape(name, attributes))).toEqual([]);
  });

  test.each<[string, Record<string, string>]>([
    ["g", {}],
    ["text", { x: "1" }],
    ["svg:rect", { width: "10", height: "10" }],
    ["rect", { width: "50%", height: "10" }],
    ["rect", { width: "ten", height: "10" }],
    ["rect", { x: "auto", width: "10", height: "10" }],
    ["rect", { width: "10", height: "10", rx: "1em" }],
    ["circle", { r: "calc(1px + 2px)" }],
    ["circle", { r: "" }],
    ["circle", { r: "1e308in" }],
    ["line", { x2: "100%" }],
    ["polyline", { points: "0 0 10" }],
    ["polygon", { points: "0 0, x" }],
    ["polygon", { points: ",0 0" }],
    ["polygon", { points: "0 0," }],
    ["polygon", { points: "0,,0" }],
    ["path", { d: "L10 10" }],
    ["path", { d: "M0 0", style: "d: path('M1 1')" }],
  ])("returns undefined for %s %o", (name, attributes) => {
    expect(shapeToPath(shape(name, attributes))).toBeUndefined();
  });

  test.each([
    ["10px", 10],
    ["1in", 96],
    ["2.54cm", 96],
    ["25.4mm", 96],
    ["101.6Q", 96],
    ["3pt", 4],
    ["1pc", 16],
  ])("converts %s to user units", (x2, x) => {
    expect(shapeToPath(shape("line", { x2 }))?.at(-1)).toEqual({
      type: "L",
      x,
      y: 0,
    });
  });

  describe("style", () => {
    test("wins over attributes", () => {
      expect(path("circle", { r: "3", style: "r: 5px" })).toBe(circle);
      expect(path("circle", { style: "r: 5px !important; r: 1px" })).toBe(
        circle,
      );
      expect(path("circle", { r: "5", style: "cx: 0" })).toBe(circle);
    });

    test("needs a unit, as in CSS", () => {
      expect(path("circle", { style: "r: 5" })).toBeUndefined();
    });

    test("does not set attributes that are not properties", () => {
      expect(path("line", { x2: "1", style: "x2: 5px" })).toBe("M0 0 L1 0");
    });
  });
});

// The browser tests draw the shape and its path side by side. The globals are
// typed here, because the library and its tests have no DOM types.
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface GeometryElement {
  setAttribute(name: string, value: string): void;
  append(node: GeometryElement): void;
  getBBox(): Box;
  getTotalLength(): number;
  getPointAtLength(distance: number): { x: number; y: number };
  remove(): void;
}
const { document } = globalThis as {
  document?: {
    createElementNS(namespace: string, name: string): GeometryElement;
    body: { append(node: GeometryElement): void };
  };
};

const coordinate = fc
  .integer({ min: -10_000, max: 10_000 })
  .map((value) => String(value / 100));
// Chromium measures small ellipses and rounded corners as polygons, up to 10%
// shorter at a radius of 1; from about 20 it is within 1%.
const size = fc
  .integer({ min: 6000, max: 10_000 })
  .map((value) => String(value / 100));
const optional = { requiredKeys: ["width", "height"] as ["width", "height"] };
const shapes = fc.oneof(
  fc
    .record(
      {
        x: coordinate,
        y: coordinate,
        width: size,
        height: size,
        rx: size,
        ry: size,
      },
      optional,
    )
    .map((attributes) => shape("rect", { ...attributes })),
  fc
    .record({ cx: coordinate, cy: coordinate, r: size })
    .map((attributes) => shape("circle", attributes)),
  fc
    .record({ cx: coordinate, cy: coordinate, rx: size, ry: size })
    .map((attributes) => shape("ellipse", attributes)),
  fc
    .record({ x1: coordinate, y1: coordinate, x2: coordinate, y2: coordinate })
    .map((attributes) => shape("line", attributes)),
  fc
    .tuple(
      fc.constantFrom("polyline", "polygon"),
      fc.array(fc.tuple(coordinate, coordinate), {
        minLength: 2,
        maxLength: 6,
      }),
    )
    .map(([name, points]) => shape(name, { points: points.join(" ") })),
);

describe.skipIf(document === undefined)("shapeToPath in a browser", () => {
  test("draws the same outline from the same start", async () => {
    if (document === undefined) return;
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    document.body.append(svg);
    const draw = (name: string, attributes: Record<string, string>) => {
      const node = document.createElementNS(namespace, name);
      for (const [key, value] of Object.entries(attributes)) {
        node.setAttribute(key, value);
      }
      svg.append(node);
      return node;
    };
    try {
      await fc.assert(
        fc.property(shapes, (element) => {
          const d = path(element.name, element.attributes) ?? "";
          const original = draw(element.name, element.attributes);
          const converted = draw("path", { d });
          const expected = original.getBBox();
          const actual = converted.getBBox();
          for (const key of ["x", "y", "width", "height"] as const) {
            expect(
              Math.abs(actual[key] - expected[key]),
              `${key} of ${d}`,
            ).toBeLessThan(0.1);
          }
          const length = original.getTotalLength();
          expect(
            Math.abs(converted.getTotalLength() - length),
            `length of ${d}`,
          ).toBeLessThan(0.01 + length * 1e-2);
          for (const part of [0, 0.2, 0.45, 0.7]) {
            const a = original.getPointAtLength(length * part);
            const b = converted.getPointAtLength(length * part);
            expect(
              Math.hypot(a.x - b.x, a.y - b.y),
              `point at ${String(part)} of ${d}`,
            ).toBeLessThan(0.1 + length * 1e-2);
          }
          original.remove();
          converted.remove();
        }),
        { numRuns: 300 },
      );
    } finally {
      svg.remove();
    }
  });
});
