import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  getPathBounds,
  minifyPath,
  normalizePath,
  parse,
  parsePath,
  roundPath,
  simplifyPath,
  simplifyAllPaths,
  stringify,
  type SvgNormalizedPathSegment,
  type SvgPathSegment,
} from "../src";
import { deviation } from "./deviation";

const read = (d: string): SvgPathSegment[] => {
  const path = parsePath(d);
  if (path === undefined) throw new Error(d);
  return path;
};
const simplify = (d: string, tolerance: number): string =>
  minifyPath(simplifyPath(read(d), tolerance));

describe("simplifyPath", () => {
  test.each([
    [
      "a quarter of a circle",
      "M0 0C2.761 0 5 2.239 5 5",
      0.01,
      "m0 0a5 5 0 015 5",
    ],
    [
      "an arc the other way",
      "M0 0C0 2.761 2.239 5 5 5",
      0.01,
      "m0 0a5 5 0 005 5",
    ],
    [
      "the radius of an arc",
      "M0 0A1.996 1.996 0 0 1 2 2",
      0.01,
      "m0 0a2 2 0 012 2",
    ],
    ["the rotation of a circle", "M0 0A2 2 45 0 1 2 2", 0, "m0 0a2 2 0 012 2"],
    ["a flat curve", "M0 0C3 .001 6 -.001 9 0", 0.01, "m0 0h9"],
    ["a flat quadratic curve", "M0 0Q4 .01 9 0", 0.01, "m0 0h9"],
    ["a raised quadratic curve", "M0 0C2 4 4 4 6 0", 0, "m0 0q3 6 6 0"],
    [
      "an almost smooth curve",
      "M0 0C1 3 5 4 6 1C7 -1.99 9 -9 14 3",
      0.01,
      "m0 0c1 3 5 4 6 1s3-10 8 2",
    ],
  ])("writes %s", (_, d, tolerance, expected) => {
    expect(simplify(d, tolerance)).toBe(expected);
  });

  test.each([
    ["a curve that is not close to anything", "M0 0C0 9 1 9 9 0"],
    ["a flat curve that goes beyond its end", "M0 0C5 0 12 0 9 0"],
    ["a flat curve that turns back", "M0 0C8 0 1 0 9 0"],
    ["a loop", "M0 0C9 9-9 9 0 0"],
    ["an ellipse", "M0 0A2.001 3.001 0 0 1 2 2"],
    ["lines", "M0 0L1 1H9V2Z"],
    ["an arc that draws a line", "M0 0A0 0 0 0 1 2 2"],
  ])("keeps %s", (_, d) => {
    expect(simplifyPath(read(d), 0.01)).toEqual(normalizePath(read(d)));
  });

  test("checks the tolerance", () => {
    for (const tolerance of [-1, NaN, Infinity]) {
      expect(() => simplifyPath([], tolerance)).toThrow(RangeError);
    }
  });

  // Curves near an arc, a quadratic curve or a line, which random ones are not.
  const n = fc.integer({ min: -20_000, max: 20_000 }).map((v) => v / 1000);
  const noise = fc.double({ min: -0.05, max: 0.05, noNaN: true });
  const curve = fc
    .tuple(
      fc.constantFrom("arc", "quadratic", "line", "any"),
      fc.tuple(n, n, n, n, n, n),
      fc.double({ min: 0.1, max: 4, noNaN: true }),
      fc.tuple(noise, noise, noise, noise),
    )
    .map(
      ([
        kind,
        [x, y, a, b, c, d],
        angle,
        [e, f, g, h],
      ]): SvgNormalizedPathSegment[] => {
        const from: SvgNormalizedPathSegment = { type: "M", x, y };
        let points = [a, b, c, d, a - c, b + d] as const;
        if (kind === "arc") {
          const k = (4 / 3) * Math.tan(angle / 4);
          const [u, v] = [x - a, y - b];
          const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
          const [p, q] = [u * cos - v * sin, u * sin + v * cos];
          points = [
            x - k * v,
            y + k * u,
            a + p + k * q,
            b + q - k * p,
            a + p,
            b + q,
          ];
        } else if (kind === "quadratic") {
          points = [
            x + (2 / 3) * (a - x),
            y + (2 / 3) * (b - y),
            c + (2 / 3) * (a - c),
            d + (2 / 3) * (b - d),
            c,
            d,
          ];
        } else if (kind === "line") {
          points = [
            x + (a - x) * 0.3,
            y + (b - y) * 0.3,
            x + (a - x) * 0.6,
            y + (b - y) * 0.6,
            a,
            b,
          ];
        }
        const [x1, y1, x2, y2, endX, endY] = points;
        return [
          from,
          {
            type: "C",
            x1: x1 + e,
            y1: y1 + f,
            x2: x2 + g,
            y2: y2 + h,
            x: endX,
            y: endY,
          },
        ];
      },
    );
  const arc = fc
    .tuple(
      n,
      n,
      n,
      n,
      fc.double({ min: 0.01, max: 60, noNaN: true }),
      fc.boolean(),
      fc.boolean(),
    )
    .map(
      ([x, y, endX, endY, r, largeArc, sweep]): SvgNormalizedPathSegment[] => [
        { type: "M", x, y },
        {
          type: "A",
          rx: r,
          ry: r,
          rotation: 0,
          largeArc,
          sweep,
          x: endX,
          y: endY,
        },
      ],
    );

  test("stays within the tolerance of random curves and arcs", async () => {
    const types = new Set<string>();
    await fc.assert(
      fc.property(
        fc.oneof(curve, arc),
        fc.constantFrom(0.001, 0.01, 0.1),
        (path, tolerance) => {
          const result = simplifyPath(path, tolerance);
          types.add(`${path[1]?.type ?? ""}${result[1]?.type ?? ""}`);
          // The comparison is with a polyline, a little off the curve.
          const size = getPathBounds(path);
          const slack =
            1e-3 * tolerance +
            1e-4 * ((size?.width ?? 0) + (size?.height ?? 0));
          expect(deviation(path, result)).toBeLessThanOrEqual(
            tolerance + slack,
          );
        },
      ),
      { numRuns: 1000 },
    );
    expect([...types].sort()).toEqual(["AA", "CA", "CC", "CL", "CQ"]);
  });
});

describe("simplifyAllPaths", () => {
  const run = (content: string, attributes = 'viewBox="0 0 24 24"'): string => {
    const document = parse(`<svg ${attributes}>${content}</svg>`);
    simplifyAllPaths(document);
    return stringify(document).replace(/^<svg[^>]*>|<\/svg>$/g, "");
  };
  const curve = "M2 2C4.761 2 7 4.239 7 7H2z";
  const path = `<path d="${curve}"/>`;
  const short = '<path d="m2 2a5 5 0 015 5H2z"/>';

  test("simplifies within 10⁻⁴ of the drawing", () => {
    expect(run(path)).toBe(short);
    expect(run(path, 'width="24" height="24"')).toBe(short);
    expect(run(`<g fill="red" stroke="none">${path}</g>`)).toBe(
      `<g fill="red" stroke="none">${short}</g>`,
    );
    // The tolerance is that of the drawing, not of the path.
    expect(run(`<g transform="scale(100)">${path}</g>`)).not.toContain("a5 5");
  });

  test.each([
    ["a stroke", `<g stroke="red">${path}</g>`],
    ["a marker", `<g style="marker-end: url(#a)">${path}</g>`],
    ["an animation", `<path d="${curve}"><animate attributeName="d"/></path>`],
    ["a <use>", `<g id="a">${path}</g><use href="#a"/>`],
    ["a definition", `<defs>${path}</defs>`],
    ["a style sheet", `<style>path{stroke:red}</style>${path}`],
    ["a script", `<script/>${path}`],
  ])("leaves a path with %s alone", (_, content) => {
    expect(run(content)).toBe(content);
  });

  test("leaves a drawing without a size alone", () => {
    expect(run(path, 'id="a"')).toBe(path);
  });

  test("saves more after rounding", () => {
    const d = "M0 0C2.76142 0 5 2.23858 5 5";
    expect(minifyPath(simplifyPath(roundPath(read(d), 3), 0.01))).toBe(
      "m0 0a5 5 0 015 5",
    );
  });
});
