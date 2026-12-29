import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { find, isElement, type SvgElement, type SvgNode } from "../ast";
import type { SvgBounds } from "../geometry";
import { normalizePath, parsePath } from "../paths";
import { getElementBounds, getAllElementBounds } from "./bounds";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  ...children: SvgNode[]
): SvgElement => ({ type: "element", name, attributes, children });
const svg = (...children: SvgNode[]) => element("svg", {}, ...children);
const path = (d: string, attributes: Record<string, string> = {}) =>
  element("path", { d, fill: "none", stroke: "red", ...attributes });

/** The painted bounds of a root as a list. */
function paintedOf(root: SvgElement): number[] | undefined {
  const bounds = getElementBounds(root, root, { painted: true });
  expect(getAllElementBounds(root, { painted: true }).get(root)).toEqual(
    bounds,
  );
  return bounds && Object.values(bounds);
}

const wide = { "stroke-width": "2" };
const square = { width: "10", height: "10" };

describe("painted bounds", () => {
  test.each<[string, SvgElement, number[]]>([
    ["a butt cap", path("M0 0H10", wide), [0, -1, 10, 2]],
    [
      "a square cap",
      path("M0 0H10", { ...wide, "stroke-linecap": "square" }),
      [-1, -1, 12, 2],
    ],
    [
      "a round cap",
      path("M0 0H10", { ...wide, "stroke-linecap": "round" }),
      [-1, -1, 12, 2],
    ],
    ["a miter", path("M0 10V0H10", wide), [-1, -1, 11, 11]],
    ["a closed path", path("M0 0H10V10H0Z", wide), [-1, -1, 12, 12]],
    [
      "a circle",
      element("circle", { r: "5", stroke: "red", ...wide }),
      [-6, -6, 12, 12],
    ],
    [
      "a transform",
      path("M0 0H10", { ...wide, transform: "scale(2 3)" }),
      [0, -3, 20, 6],
    ],
    [
      "decimals",
      path("M.1 .1H.3", { "stroke-width": ".2" }),
      [0.1, 0, 0.2, 0.2],
    ],
    [
      "a sharp corner over the limit",
      path("M0 0L10 1L0 2", { "stroke-linejoin": "miter" }),
      [-0.05, -0.5, 10.1, 3],
    ],
    [
      "a curve that turns back within half the stroke",
      path("M-1 0Q1 0 -1 0", { "stroke-width": "6" }),
      [-1, -3, 4, 6],
    ],
    [
      "a curve that stops and goes on",
      path("M-1 0C1 0 -1 0 1 0", { "stroke-width": "6" }),
      [-1, -3, 2, 6],
    ],
    [
      "a round cap longer than its line",
      path("M0 0H1L1 9", { "stroke-width": "8", "stroke-linecap": "round" }),
      [-4, -4, 9, 17],
    ],
    [
      "a round corner of short lines",
      path("M0 0H1V1", { "stroke-width": "8", "stroke-linejoin": "round" }),
      [-3, -4, 8, 8],
    ],
    ["a fill", element("rect", square), [0, 0, 10, 10]],
    [
      "a fill and a stroke",
      element("rect", { ...square, stroke: "red" }),
      [-0.5, -0.5, 11, 11],
    ],
    [
      "a point with a round cap",
      path("M5 5h0", { ...wide, "stroke-linecap": "round" }),
      [4, 4, 2, 2],
    ],
    [
      "a point with a square cap",
      path("M5 5z", { ...wide, "stroke-linecap": "square" }),
      [4, 4, 2, 2],
    ],
    [
      "a stroke of the parents",
      element(
        "g",
        { stroke: "red", style: "stroke-width: 4" },
        element("g", wide, path("M0 0H10", { stroke: "inherit" })),
      ),
      [0, -1, 10, 2],
    ],
    [
      "a stroke of the <use>",
      element(
        "g",
        {},
        element("defs", {}, element("path", { id: "p", d: "M0 0H10" })),
        element("use", { href: "#p", stroke: "red", ...wide }),
      ),
      [0, -1, 10, 2],
    ],
    [
      "no invisible shapes",
      element(
        "g",
        {},
        element("rect", { width: "99", height: "99", fill: "none" }),
        element("rect", { width: "99", height: "99", visibility: "hidden" }),
        element("image", { width: "99", height: "99", visibility: "hidden" }),
        element("path", { d: "M0 0L99 99" }),
        element("rect", square),
      ),
      [0, 0, 10, 10],
    ],
    [
      "a visible shape in a hidden group",
      element(
        "g",
        { visibility: "hidden" },
        element("rect", { ...square, visibility: "visible" }),
      ),
      [0, 0, 10, 10],
    ],
    [
      "a transparent shape",
      element("rect", { ...square, opacity: "0", fill: "transparent" }),
      [0, 0, 10, 10],
    ],
  ])("have %s", (_, shape, expected) => {
    const actual = paintedOf(svg(shape));
    expect(actual).toHaveLength(4);
    actual?.forEach((value, index) => {
      expect(value).toBeCloseTo(expected[index] ?? NaN, 2);
    });
  });

  test("are exact decimals", () => {
    expect(paintedOf(svg(path("M.1 .1H.3", { "stroke-width": ".2" })))).toEqual(
      [0.1, 0, 0.2, 0.2],
    );
    expect(
      paintedOf(svg(element("circle", { r: "5", stroke: "red", ...wide }))),
    ).toEqual([-6, -6, 12, 12]);
  });

  test("are those of a Tabler icon, without its background", () => {
    const icon = element(
      "svg",
      {
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "2",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      },
      path("M0 0h24v24H0z", { stroke: "none" }),
      element("path", {
        d: "M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6",
      }),
      element("path", { d: "M9 17v1a3 3 0 0 0 6 0v-1" }),
    );
    expect(paintedOf(icon)).toEqual([3, 2, 18, 20]);
  });

  test.each<[string, SvgElement]>([
    ["nothing painted", path("M0 0H9V9", { stroke: "none" })],
    ["a stroke without a width", path("M0 0H9V9", { "stroke-width": "0" })],
    ["a point with a butt cap", path("M5 5h0")],
    ["a relative width", path("M0 0H9", { "stroke-width": "5%" })],
    ["a negative width", path("M0 0H9", { "stroke-width": "-1" })],
    ["a variable", path("M0 0H9", { stroke: "var(--a)" })],
    ["an unsupported join", path("M0 0H9", { "stroke-linejoin": "arcs" })],
    [
      "an unscaled stroke",
      path("M0 0H9", { "vector-effect": "non-scaling-stroke" }),
    ],
    [
      "a singular matrix",
      element("rect", { ...square, transform: "scale(0 1)" }),
    ],
  ])("are undefined for %s", (_, shape) => {
    expect(paintedOf(svg(shape))).toBeUndefined();
  });

  test.each<[string, number[] | undefined]>([
    ["path { stroke: red }", undefined],
    ["path { stroke-width: 5 }", undefined],
    ["path { visibility: hidden }", undefined],
    ["path { stroke-opacity: 1 }", [0, 0, 10, 10]],
    ["path { fill: blue }", [0, 0, 10, 10]],
  ])("with the style sheet %j", (css, expected) => {
    const style = element("style", {}, { type: "text", value: css });
    expect(
      paintedOf(
        svg(
          style,
          element("path", {
            d: "M0 0H10V10",
            fill: css.includes("fill") ? "none" : "red",
          }),
        ),
      ),
    ).toEqual(expected);
  });

  test("leave out the parents of the root", () => {
    const line = element("path", { d: "M0 0H10" });
    const root = svg(element("g", { stroke: "red" }, line));
    expect(getElementBounds(root, line, { painted: true })?.height).toBe(1);
    expect(getElementBounds(line, line, { painted: true })).toBeUndefined();
  });
});

// The browser tests compare with the pixels. The globals are typed here,
// because the library and its tests have no DOM types.
interface Context {
  clearRect(x: number, y: number, w: number, h: number): void;
  drawImage(image: unknown, x: number, y: number, w: number, h: number): void;
  getImageData(
    x: number,
    y: number,
    w: number,
    h: number,
  ): { data: Uint8ClampedArray };
}
const browser = globalThis as {
  document?: {
    createElement(name: "canvas"): {
      width: number;
      height: number;
      getContext(id: "2d", options: object): Context | null;
    };
  };
  Image?: new () => { src: string; decode(): Promise<void> };
};

/** Pixels on a side of the picture, and in a unit. */
const side = 480;
const scale = 4;

const write = ({ name, attributes, children }: SvgElement): string =>
  `<${name}${Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${value}"`)
    .join("")}>${children
    .map((child) => (child.type === "element" ? write(child) : ""))
    .join("")}</${name}>`;

const n = fc.integer({ min: -15, max: 15 });
const point = fc.tuple(n, n).map((pair) => pair.join(" "));
// Thin ellipses have ends too sharp to see.
const radius = fc.integer({ min: 4, max: 12 });
const command = fc.oneof(
  point.map((p) => `L${p}`),
  fc.tuple(point, point).map((p) => `Q${p.join(" ")}`),
  fc.tuple(point, point, point).map((p) => `C${p.join(" ")}`),
  fc
    .tuple(
      radius,
      radius,
      n,
      fc.constantFrom("0 0", "0 1", "1 0", "1 1"),
      point,
    )
    .map(
      ([rx, ry, turn, flags, p]) =>
        `A${String(rx)} ${String(ry)} ${String(turn)} ${flags} ${p}`,
    ),
);
const data = fc
  .tuple(
    point,
    fc.array(command, { minLength: 1, maxLength: 3 }),
    fc.constantFrom("", "Z"),
  )
  .map(([start, commands, end]) => `M${start}${commands.join("")}${end}`);
const strokes = fc.record(
  {
    "stroke-width": fc.integer({ min: 1, max: 14 }).map(String),
    "stroke-linecap": fc.constantFrom("butt", "round", "square"),
    "stroke-linejoin": fc.constantFrom("miter", "round", "bevel"),
    "stroke-miterlimit": fc.constantFrom("1", "1.5", "2", "3"),
    fill: fc.constantFrom("none", "blue"),
    transform: fc.constantFrom(
      "rotate(30)",
      "scale(1 .5)",
      "skewX(20)",
      "scale(-1 1.2)",
    ),
  },
  { requiredKeys: ["stroke-width", "stroke-miterlimit"] },
);
const drawing = fc
  .record({
    d: data,
    inner: strokes,
    outer: strokes,
    dashes: fc.constantFrom("", "", "3 2", "0 5"),
  })
  .map(({ d, inner, outer, dashes }) =>
    element(
      "svg",
      {},
      element(
        "g",
        {
          stroke: "red",
          ...outer,
          ...(dashes && { "stroke-dasharray": dashes }),
        },
        element("path", { d, ...inner }),
      ),
    ),
  );

/**
 * Returns a drawing with other miter limits. A corner within a hair of the
 * limit may be a miter in one browser and a bevel in another.
 */
const scaleLimit = (node: SvgElement, factor: number): SvgElement => {
  const attributes = { ...node.attributes };
  const limit = attributes["stroke-miterlimit"];
  if (limit !== undefined) {
    attributes["stroke-miterlimit"] = String(Number(limit) * factor);
  }
  const children = node.children.map((child) =>
    child.type === "element" ? scaleLimit(child, factor) : child,
  );
  return { ...node, attributes, children };
};

/** Returns the path of a drawing. */
const findPath = (root: SvgElement) =>
  find(root, (node) => isElement(node) && node.name === "path") as
    SvgElement | undefined;

/** A corner of 3.007 at a limit of 3, which Firefox may draw as a miter. */
const nearLimit: [SvgElement] = [
  svg(
    path("M0 -13C-15 11 -3 -11 0 0Q0 0 3 12Z", {
      "stroke-miterlimit": "3",
      "stroke-dasharray": "3 2",
    }),
  ),
];

/** A curve with a cusp that the browsers leave flat. */
const flatCusp: [SvgElement] = [
  svg(
    path("M6 2C14 -2 4 4 -8 4Q0 0 0 0", {
      "stroke-width": "5",
      "stroke-miterlimit": "1",
    }),
  ),
];

/**
 * Tells whether a cubic curve of path data has a cusp, a point where it stops
 * and turns back, and does not lie on a line. The bounds count the end there as
 * round, but Firefox and Chromium draw some of them flat: those where the lines
 * from the ends of the curve to its control points do not cross.
 */
function hasCusp(d: string): boolean {
  let [x, y] = [0, 0];
  for (const segment of normalizePath(parsePath(d) ?? [])) {
    if (segment.type === "Z") continue;
    if (segment.type === "C") {
      const { x1, y1, x2, y2 } = segment;
      // With a, b and c from each point to the next, the curve stops at t where
      // (1 - t)²a + 2t(1 - t)b + t²c = 0. The products are exact for integers.
      const [ax, ay] = [x1 - x, y1 - y];
      const [bx, by] = [x2 - x1, y2 - y1];
      const [cx, cy] = [segment.x - x2, segment.y - y2];
      const ac = ax * cy - ay * cx;
      const bc = bx * cy - by * cx;
      const ab = ax * by - ay * bx;
      if (bc * ac < 0 && ab * ac < 0 && 4 * bc * ab === ac * ac) return true;
    }
    ({ x, y } = segment);
  }
  return false;
}

/** A line written as a curve, which stops at its control point. */
const straightCurve: [SvgElement] = [
  svg(
    element(
      "g",
      { transform: "scale(-1 1.2)" },
      path("M0 -11Q-2 2 -2 2", {
        "stroke-width": "7",
        "stroke-miterlimit": "1",
        transform: "rotate(30)",
      }),
    ),
  ),
];

/** Short lines and curves that end or turn back within half the stroke. */
const turningBack = [
  ["M0 0L-1 -2Q0 0 -1 -2", {}],
  ["M-1 0Q1 1 -1 0", {}],
  ["M0 0C1 0 1 0 0 0", {}],
  ["M-1 0C1 0 -1 0 1 0", {}],
  ["M-1 -1C1 1 -1 1 1 -1", {}],
  ["M-1 0L0 0A4 4 0 0 0 0 6", { "stroke-linecap": "round" }],
  ["M0 0L1 0", { "stroke-linecap": "round" }],
  ["M0 0L2 0L1 1", { "stroke-linejoin": "round" }],
  ["M0 0L2 0L0 0", { "stroke-linejoin": "round" }],
].map(([d, stroke]): [SvgElement] => [
  element(
    "svg",
    {},
    element(
      "g",
      { transform: "rotate(30)" },
      element("path", {
        d: d as string,
        fill: "none",
        stroke: "red",
        "stroke-width": "8",
        "stroke-miterlimit": "1",
        ...(stroke as Record<string, string>),
      }),
    ),
  ),
]);

describe("painted bounds of a curve that is a line", () => {
  // The curves stop at an end, which rounding must not take for a turn.
  test.each([
    ["M0 -11Q-2 2 -2 2", "M0 -11L-2 2"],
    ["M-15 15Q-5 4 -5 4", "M-15 15L-5 4"],
    ["M3 6Q3 6 -3 -7", "M3 6L-3 -7"],
    ["M0.1 0.7C2.3 9.1 2.3 9.1 2.3 9.1", "M0.1 0.7L2.3 9.1"],
    ["M0.1 0.7C0.1 0.7 2.3 9.1 2.3 9.1", "M0.1 0.7L2.3 9.1"],
    ["M0.1 0.7C0.1 0.7 0.1 0.7 2.3 9.1", "M0.1 0.7L2.3 9.1"],
  ])("%s", (curve, line) => {
    for (const transform of ["", "rotate(30)", "scale(-1 1.2) rotate(30)"]) {
      const [actual, expected] = [curve, line].map((d) =>
        paintedOf(svg(path(d, { "stroke-width": "7", transform }))),
      );
      expect(actual).toHaveLength(4);
      for (const [index, value] of (expected ?? []).entries()) {
        expect(actual?.[index]).toBeCloseTo(value, 9);
      }
    }
  });
});

describe("painted bounds in browsers", () => {
  test.skipIf(browser.document === undefined)(
    "are the edges of the pixels",
    { timeout: 60_000 },
    async () => {
      const { document, Image } = browser;
      if (document === undefined || Image === undefined) return;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = side;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context === null) throw new Error("No canvas");
      const half = side / scale / 2;
      await fc.assert(
        fc.property(drawing, async (root) => {
          const content = root.children
            .map((c) => (c.type === "element" ? write(c) : ""))
            .join("");
          const image = new Image();
          image.src = `data:image/svg+xml,${encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${String(side)}" height="${String(side)}" viewBox="${[-half, -half, 2 * half, 2 * half].join(" ")}">${content}</svg>`,
          )}`;
          await image.decode();
          context.clearRect(0, 0, side, side);
          context.drawImage(image, 0, 0, side, side);
          const pixels = context.getImageData(0, 0, side, side).data;
          let [left, top, right, bottom] = [side, side, 0, 0];
          for (let y = 0; y < side; y++) {
            for (let x = 0; x < side; x++) {
              if ((pixels[(y * side + x) * 4 + 3] ?? 0) <= 8) continue;
              left = Math.min(left, x);
              right = Math.max(right, x + 1);
              top = Math.min(top, y);
              bottom = Math.max(bottom, y + 1);
            }
          }
          const measure = (factor: number) => {
            const drawn = scaleLimit(root, factor);
            return getElementBounds(drawn, drawn, { painted: true });
          };
          const [most, least] = [measure(1.01), measure(0.99)];
          if (most === undefined || least === undefined) {
            expect(right, content).toBe(0);
            return;
          }
          const clamp = (value: number) =>
            Math.min(side, Math.max(0, (value + half) * scale));
          const beyond = (bounds: SvgBounds) => [
            clamp(bounds.x) - left,
            clamp(bounds.y) - top,
            right - clamp(bounds.x + bounds.width),
            bottom - clamp(bounds.y + bounds.height),
          ];
          const outside = beyond(most);
          const inside = beyond(least);
          const message = `${content} ${JSON.stringify({ outside, inside, most })}`;
          // Nothing is painted outside, and something is near each edge: the
          // tip of a sharp corner is too thin to see, and browsers simplify a
          // bend much tighter than the stroke. Of 45,000 strokes, the browsers
          // drew the worst 1.7 pixels outside. For a few cubic curves that lie
          // on a line and turn back, such as M2 -3L2 1C2 -1 2 -3 2 -2, a
          // rounding error of theirs rounds the corner before the curve.
          expect(Math.max(...outside), message).toBeLessThan(2);
          if (!content.includes("dasharray")) {
            // The transforms stretch the stroke by less than 1.5.
            const { d = "", "stroke-width": width } =
              findPath(root)?.attributes ?? {};
            const round = hasCusp(d) ? (Number(width) / 2) * scale * 1.5 : 0;
            expect(Math.min(...inside), message).toBeGreaterThan(-5 - round);
          }
        }),
        {
          numRuns: 300,
          examples: [...turningBack, nearLimit, flatCusp, straightCurve],
        },
      );
    },
  );
});
