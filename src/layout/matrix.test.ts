import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  find,
  isElement,
  type SvgChild,
  type SvgElement,
  type SvgNode,
} from "../ast";
import { transformPoint, type SvgMatrix } from "../transforms";
import { getAllElementMatrices, getElementMatrix } from "./matrix";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement => ({ type: "element", name, attributes, children });

const style = (value: string) =>
  element("style", {}, [{ type: "text", value }]);

const target = (attributes: Record<string, string> = {}) =>
  element("rect", { id: "t", ...attributes });

const isTarget = (node: SvgChild): node is SvgElement =>
  isElement(node) && node.attributes.id === "t";

/** The matrix of the target in a root, as a list; both functions agree. */
function matrixOf(root: SvgElement): number[] | undefined {
  const node = find(root, isTarget);
  if (node === undefined) throw new Error("No target");
  const matrix = getElementMatrix(root, node);
  expect(getAllElementMatrices(root).get(node)).toEqual(matrix);
  return matrix && Object.values(matrix);
}

const svg = (...children: SvgNode[]) => element("svg", {}, children);

describe("getElementMatrix", () => {
  test("multiplies the transforms of the ancestors and the element", () => {
    const root = svg(
      element("g", { transform: "translate(5 6)" }, [
        element("a", { transform: "scale(3)" }, [
          element("switch", {}, [target({ transform: "translate(1 2)" })]),
        ]),
      ]),
    );
    expect(matrixOf(root)).toEqual([3, 0, 0, 3, 8, 12]);
  });

  test("leaves out the transform and viewBox of the root", () => {
    const attributes = { transform: "scale(2)", viewBox: "5 5 10 10" };
    expect(matrixOf(element("svg", attributes, [target()]))).toEqual([
      1, 0, 0, 1, 0, 0,
    ]);
    const group = element("g", { transform: "foo" }, [
      target({ transform: "scale(2)" }),
    ]);
    expect(matrixOf(group)).toEqual([2, 0, 0, 2, 0, 0]);
  });

  test("gives the identity for the root and undefined outside of it", () => {
    const root = svg();
    const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    expect(getElementMatrix(root, root)).toEqual(identity);
    expect(getAllElementMatrices(root)).toEqual(new Map([[root, identity]]));
    expect(getElementMatrix(root, target())).toBeUndefined();
  });

  test("gives each element a matrix of its own", () => {
    const text = element("text", {}, [element("tspan")]);
    const matrices = [
      ...getAllElementMatrices(svg(element("g"), text)).values(),
    ];
    expect(matrices).toHaveLength(4);
    expect(new Set(matrices).size).toBe(4);
  });

  test("ignores a transform on a part of a text", () => {
    const root = svg(
      element("text", { transform: "scale(2)" }, [
        element("tspan", { id: "t", transform: "scale(5)" }),
      ]),
    );
    expect(matrixOf(root)).toEqual([2, 0, 0, 2, 0, 0]);
  });

  test("leaves out the x and y of <use>", () => {
    const root = svg(
      element("use", { id: "t", x: "10", transform: "scale(2)" }),
    );
    expect(matrixOf(root)).toEqual([2, 0, 0, 2, 0, 0]);
  });
});

describe("getElementMatrix with a nested <svg>", () => {
  const nested = (attributes: Record<string, string>) =>
    matrixOf(svg(element("svg", attributes, [target()])));
  const size = { width: "40", height: "20", viewBox: "1 2 10 10" };

  test.each<[Record<string, string>, number[]]>([
    [{}, [1, 0, 0, 1, 0, 0]],
    [{ x: "10", y: "1in", width: "50%" }, [1, 0, 0, 1, 10, 96]],
    [{ x: "1", style: "x: 5px" }, [1, 0, 0, 1, 5, 0]],
    [{ x: "10", transform: "scale(2)" }, [2, 0, 0, 2, 20, 0]],
    [size, [2, 0, 0, 2, 8, -4]],
    [{ ...size, preserveAspectRatio: "xMinYMin" }, [2, 0, 0, 2, -2, -4]],
    [{ ...size, preserveAspectRatio: "xMaxYMid" }, [2, 0, 0, 2, 18, -4]],
    [{ ...size, preserveAspectRatio: "xMidYMin slice" }, [4, 0, 0, 4, -4, -8]],
    [{ ...size, preserveAspectRatio: "xMidYMax slice" }, [4, 0, 0, 4, -4, -28]],
    [{ ...size, preserveAspectRatio: "none" }, [4, 0, 0, 2, -4, -4]],
  ])("places the content of <svg> with %j", (attributes, expected) => {
    expect(nested(attributes)).toEqual(expected);
  });

  test.each<Record<string, string>>([
    { x: "10%" },
    { y: "foo" },
    { viewBox: "0 0 10 10" },
    { ...size, width: "100%" },
    { ...size, height: "auto" },
    { ...size, width: "0" },
    { ...size, viewBox: "0 0 0 10" },
    { ...size, viewBox: "0 0 10" },
    { ...size, preserveAspectRatio: "middle" },
  ])("is unknown in <svg> with %j", (attributes) => {
    expect(nested(attributes)).toBeUndefined();
  });

  test("is unknown when a style sheet may size it", () => {
    const root = (css: string) =>
      svg(style(css), element("svg", {}, [target()]));
    expect(matrixOf(root("svg { width: 5px }"))).toBeUndefined();
    expect(matrixOf(root("* { stroke-width: 5px }"))).toBeDefined();
  });

  test("is unknown when a prefixed style sheet may move it", () => {
    const sheet = { ...style("rect { scale: 2 }"), name: "svg:style" };
    expect(matrixOf(svg(sheet, target()))).toBeUndefined();
  });
});

describe("getElementMatrix with an origin", () => {
  const scale = { transform: "scale(2)" };

  test.each<[Record<string, string>, number[]]>([
    [{ "transform-origin": "10 1in" }, [2, 0, 0, 2, -10, -96]],
    [{ "transform-origin": "10 20 0" }, [2, 0, 0, 2, -10, -20]],
    [{ style: "transform-origin: 10px 0" }, [2, 0, 0, 2, -10, 0]],
    [
      { "transform-origin": "center", style: "transform-origin: 1px 2px" },
      [2, 0, 0, 2, -1, -2],
    ],
    [{ "transform-box": "view-box" }, [2, 0, 0, 2, 0, 0]],
  ])("applies the transform around the origin with %j", (origin, expected) => {
    expect(matrixOf(svg(target({ ...scale, ...origin })))).toEqual(expected);
  });

  test.each<Record<string, string>>([
    { "transform-origin": "center" },
    { "transform-origin": "10" },
    { "transform-origin": "50% 50%" },
    { "transform-origin": "1 2 3 4" },
    { style: "transform-origin: 10 10" },
    { style: "transform-box: fill-box" },
  ])("is unknown with %j", (origin) => {
    expect(matrixOf(svg(target({ ...scale, ...origin })))).toBeUndefined();
    // Without a transform, there is nothing to apply around it.
    expect(matrixOf(svg(target(origin)))).toEqual([1, 0, 0, 1, 0, 0]);
  });
});

describe("getElementMatrix with CSS", () => {
  const tan = Math.tan(Math.PI / 6);

  test.each<[string, number[]]>([
    ["transform: scale(2)", [2, 0, 0, 2, 0, 0]],
    ["TRANSFORM: Scale(2, 3) !important", [2, 0, 0, 3, 0, 0]],
    ["transform: translate(1in, 5px) scaleX(2)", [2, 0, 0, 1, 96, 5]],
    ["transform:translateX(3pt)translateY(-1PC)", [1, 0, 0, 1, 4, -16]],
    ["transform: translate(5px) scaleY(-2)", [1, 0, 0, -2, 5, 0]],
    ["transform: matrix(1, 2, 3, 4, 5, 6)", [1, 2, 3, 4, 5, 6]],
    ["transform: rotate(0)", [1, 0, 0, 1, 0, 0]],
    ["transform: rotate(.25turn)", [0, 1, -1, 0, 0, 0]],
    ["transform: rotate(100grad)", [0, 1, -1, 0, 0, 0]],
    ["transform: rotate(3.141592653589793rad)", [-1, 0, 0, -1, 0, 0]],
    ["transform: skew(45deg)", [1, 0, 1, 1, 0, 0]],
    ["transform: skew(45deg, 45deg)", [1, 1, 1, 1, 0, 0]],
    ["transform: skewX(30deg)", [1, 0, tan, 1, 0, 0]],
    ["transform: skewY(45deg)", [1, 1, 0, 1, 0, 0]],
    ["translate: 5px", [1, 0, 0, 1, 5, 0]],
    ["translate: 5px 1in", [1, 0, 0, 1, 5, 96]],
    ["rotate: 90deg", [0, 1, -1, 0, 0, 0]],
    ["scale: 2", [2, 0, 0, 2, 0, 0]],
    // Always in this order, however they are written.
    [
      "transform: translate(1px); scale: 2 3; rotate: 90deg; translate: 5px",
      [0, 2, -3, 0, 5, 2],
    ],
    ["scale: 2; transform-origin: 10px 5px", [2, 0, 0, 2, -10, -5]],
  ])("reads style=%j", (css, expected) => {
    const actual = matrixOf(svg(target({ style: css }))) ?? [];
    expect(actual).toHaveLength(6);
    for (const [index, value] of expected.entries()) {
      expect(actual[index]).toBeCloseTo(value, 12);
    }
    expect(matrixOf(svg(element("g", { style: css }, [target()])))).toEqual(
      actual,
    );
  });

  test("takes transform over the attribute, and the others with it", () => {
    const of = (css: string, transform = "translate(1 0)") =>
      matrixOf(svg(target({ style: css, transform })));
    expect(of("transform: scale(2)")).toEqual([2, 0, 0, 2, 0, 0]);
    expect(of("transform: scale(2)", "foo")).toEqual([2, 0, 0, 2, 0, 0]);
    expect(of("scale: 2")).toEqual([2, 0, 0, 2, 2, 0]);
    expect(of("scale: 2; transform: none")).toEqual([2, 0, 0, 2, 0, 0]);
    expect(of("scale: 2", "foo")).toBeUndefined();
  });

  test.each([
    // Not valid in CSS.
    "transform: foo",
    "transform: rotate(45)",
    "transform: translate(5)",
    "transform: translate(5px 5px)",
    "transform: scale(2), scale(2)",
    "transform: scale (2)",
    "transform: scale(2) foo",
    "transform: scale()",
    "transform: scale(1, 2, 3)",
    "transform: constructor(1)",
    "rotate: 45",
    // Not known here.
    "transform: translate(50%)",
    "transform: translate(1em, 0)",
    "transform: translate(calc(1px + 2px))",
    "transform: scale(var(--a))",
    "transform: translate3d(1px, 2px, 0)",
    "transform: rotateX(5deg)",
    "transform: inherit",
    "translate: 1px 2px 3px",
    "rotate: x 5deg",
    "scale: 50%",
    "scale: 2; transform-origin: center",
    "zoom: 2",
    "offset-path: path('M0 0')",
    "-webkit-transform: scale(2)",
  ])("is unknown with style=%j", (css) => {
    expect(matrixOf(svg(target({ style: css })))).toBeUndefined();
    expect(matrixOf(svg(element("g", { style: css }, [target()])))).toBe(
      undefined,
    );
  });

  test("takes transform: none over the attribute", () => {
    const none = { transform: "scale(2)", style: "transform:none;scale:none" };
    expect(matrixOf(svg(target(none)))).toEqual([1, 0, 0, 1, 0, 0]);
  });

  test.each([
    "rect:hover { transform: scale(2) }",
    "a { fill: red; & b { translate : 1px } }",
    "@import 'a.css';",
  ])("is unknown with the style sheet %j", (css) => {
    expect(matrixOf(svg(style(css), target()))).toBeUndefined();
  });

  test.each([
    "a { fill: red; text-transform: none; filter: grayscale(1) }",
    "/* transform: none */ a { transition: transform 1s }",
  ])("is known with the style sheet %j", (css) => {
    expect(matrixOf(svg(style(css), target()))).toBeDefined();
  });
});

describe("getElementMatrix with a fill box", () => {
  const box = { x: "10", y: "20", width: "40", height: "10" };
  const fill = "transform-box: fill-box; ";
  const of = (css: string, attributes: Record<string, string> = {}) =>
    matrixOf(svg(target({ ...box, ...attributes, style: fill + css })));

  // scale(2) around a point (x, y) moves by (-x, -y).
  test.each<[string, number[]]>([
    ["", [10, 20]],
    ["center", [30, 25]],
    ["top", [30, 20]],
    ["right", [50, 25]],
    ["left bottom", [10, 30]],
    ["bottom left", [10, 30]],
    ["center right", [50, 25]],
    ["center top", [30, 20]],
    ["50% 100%", [30, 30]],
    ["25%", [20, 25]],
    ["5px 10%", [15, 21]],
    ["left 5px 3px", [10, 25]],
  ])("applies the transform around %j", (origin, [x = 0, y = 0]) => {
    const css = `transform: scale(2)${origin && `; transform-origin: ${origin}`}`;
    expect(of(css)).toEqual([2, 0, 0, 2, -x, -y]);
  });

  test.each([
    "5px left",
    "top 5px",
    "top bottom",
    "left right",
    "constructor",
    "center center foo",
    "center center 5%",
    "1em 0",
    "a b c d",
  ])("is unknown with the origin %j", (origin) => {
    expect(of(`scale: 2; transform-origin: ${origin}`)).toBeUndefined();
  });

  test("takes percentages of a translation from it", () => {
    expect(of("translate: 50% 10%")).toEqual([1, 0, 0, 1, 20, 1]);
    expect(of("transform: translate(100%, -100%)")).toEqual([
      1, 0, 0, 1, 40, -10,
    ]);
    expect(of("transform: translateX(10%) translateY(10%)")).toEqual([
      1, 0, 0, 1, 4, 1,
    ]);
    expect(of("transform: scale(50%)")).toBeUndefined();
  });

  test("applies to the attributes too", () => {
    const attributes = {
      transform: "scale(2)",
      "transform-origin": "center",
      "stroke-width": "9",
      stroke: "red",
    };
    expect(of("", attributes)).toEqual([2, 0, 0, 2, -30, -25]);
  });

  test("is unknown as an attribute, and for other boxes", () => {
    const attributes = { transform: "scale(2)", "transform-box": "fill-box" };
    expect(matrixOf(svg(target({ ...box, ...attributes })))).toBeUndefined();
    for (const name of ["stroke-box", "content-box", "border-box"]) {
      const css = `transform-box: ${name}; scale: 2`;
      expect(matrixOf(svg(target({ ...box, style: css })))).toBeUndefined();
    }
  });

  const turned = `${fill}transform-origin: center; scale: 2`;

  test("measures the elements in a group with their own transforms", () => {
    // The inner one covers -10 15 80 20, with its center at 30 25.
    const inner = target({ ...box, style: turned });
    const outer = element("g", { style: turned }, [
      inner,
      element("rect", { x: "70", y: "15", width: "20", height: "20" }),
    ]);
    const root = svg(outer);
    expect(getElementMatrix(root, outer)).toMatchObject({ a: 2, e: -40 });
    expect(matrixOf(root)).toEqual([4, 0, 0, 4, -100, -75]);
  });

  test.each<[string, SvgElement]>([
    [
      "a text",
      element("text", { style: turned }, [{ type: "text", value: "a" }]),
    ],
    ["nothing", element("g", { style: turned })],
    ["a relative size", element("rect", { width: "5%", style: turned })],
    [
      "a nested <svg>",
      element("svg", { style: turned }, [element("rect", box)]),
    ],
  ])("is unknown around %s", (_, node) => {
    const root = svg(node);
    expect(getElementMatrix(root, node)).toBeUndefined();
    expect(getAllElementMatrices(root).has(node)).toBe(false);
  });

  test("measures nested groups, up to a limit", () => {
    const nest = (count: number) => {
      let node = target(box);
      for (let index = 0; index < count; index++) {
        const css = `${fill}transform-origin: center; rotate: 180deg`;
        node = element("g", { style: css }, [node]);
      }
      return matrixOf(svg(node));
    };
    expect(nest(200)).toEqual([1, 0, 0, 1, 0, 0]);
    expect(nest(1000)).toBeUndefined();
  });
});

describe("getElementMatrix for elements without a place", () => {
  test("is unknown after a transform that does not parse", () => {
    const group = element("g", { transform: "scale(2) foo" }, [target()]);
    expect(matrixOf(svg(group))).toBeUndefined();
    expect(
      matrixOf(svg(element("g", { transform: "scale(1e999)" }, [target()]))),
    ).toBe(undefined);
  });

  test.each(["defs", "symbol", "clipPath", "mask", "pattern", "marker"])(
    "is unknown in <%s>, unless it is the root",
    (name) => {
      const container = element(name, { transform: "scale(2)" }, [
        element("g", { transform: "translate(1 0)" }, [target()]),
      ]);
      expect(matrixOf(svg(container))).toBeUndefined();
      expect(getAllElementMatrices(svg(container)).has(container)).toBe(false);
      expect(matrixOf(container)).toEqual([1, 0, 0, 1, 1, 0]);
    },
  );

  test("is known for <foreignObject>, not for what is in it", () => {
    const html = element("foreignObject", {}, [target()]);
    expect(matrixOf(svg(html))).toBeUndefined();
    expect(getAllElementMatrices(svg(html)).has(html)).toBe(true);
  });

  test("is unknown for a prefixed element", () => {
    expect(matrixOf(svg(element("svg:g", {}, [target()])))).toBeUndefined();
  });
});

// The browser tests compare with getScreenCTM(). The global is typed here,
// because the library and its tests have no DOM types.
interface DomMatrix extends SvgMatrix {
  inverse(): DomMatrix;
  multiply(other: DomMatrix): DomMatrix;
}
interface Dom {
  setAttribute(name: string, value: string): void;
  append(node: Dom): void;
  remove(): void;
  getScreenCTM(): DomMatrix | null;
  getBoundingClientRect(): Record<"x" | "y" | "width" | "height", number>;
}
const { document } = globalThis as {
  document?: {
    createElementNS(namespace: string, name: string): Dom;
    body: Dom;
  };
};

const number = fc.integer({ min: -50, max: 50 }).map(String);
const positive = fc.integer({ min: 5, max: 100 }).map(String);
const transform = fc.oneof(
  fc.tuple(number, number).map(([x, y]) => `translate(${x} ${y})`),
  number.map((angle) => `rotate(${angle})`),
  fc
    .tuple(fc.integer({ min: 5, max: 20 }), fc.integer({ min: 5, max: 20 }))
    .map(([x, y]) => `scale(${String(x / 10)} -${String(y / 10)})`),
  number.map((angle) => `skewX(${angle})`),
);
// Without `transform: none`, which WebKit does not take over the attribute.
const css = fc
  .record(
    {
      translate: fc.tuple(number, number).map(([x, y]) => `${x}px ${y}pt`),
      rotate: number.map((angle) => `${angle}grad`),
      scale: fc.constantFrom("2", "-1.5 0.5"),
      transform: fc
        .array(
          fc.oneof(
            fc
              .tuple(number, number)
              .map(([x, y]) => `translate(${x}px, ${y}mm)`),
            number.map((x) => `translateX(${x}px)`),
            number.map((y) => `translateY(${y}pc)`),
            number.map((angle) => `rotate(${angle}deg)`),
            fc
              // Together below 90 degrees, where the matrix has no inverse.
              .tuple(
                fc.integer({ min: -40, max: 40 }),
                fc.integer({ min: -40, max: 40 }),
              )
              .map(([x, y]) => `skew(${String(x)}deg, ${String(y)}deg)`),
            fc.constantFrom(
              "scale(2)",
              "scale(1.5, -1)",
              "scaleX(-0.5)",
              "scaleY(2)",
              "rotate(0.1turn)",
              "rotate(-2rad)",
              "skewX(20deg)",
              "skewY(0.1rad)",
              "matrix(1, 0.5, -0.5, 2, 7, 8)",
            ),
          ),
          { minLength: 1, maxLength: 3 },
        )
        .map((list) => list.join(" ")),
      "transform-origin": fc
        .tuple(number, number)
        .map(([x, y]) => `${x}px ${y}px`),
    },
    { requiredKeys: [] },
  )
  .map((values) =>
    Object.entries(values)
      .map((entry) => entry.join(": "))
      .join("; "),
  );
// Not <a>, which browsers do not draw inside another one.
const group = fc.record({
  name: fc.constantFrom("g", "switch"),
  attributes: fc.record(
    {
      transform: fc.array(transform, { maxLength: 2 }).map((l) => l.join(" ")),
      "transform-origin": fc.tuple(number, number).map((l) => l.join(" ")),
      style: css,
    },
    { requiredKeys: [] },
  ),
});
// Without a transform, which WebKit does not apply here.
const viewport = fc.record({
  name: fc.constant("svg"),
  attributes: fc.record(
    {
      x: number,
      y: number,
      width: positive,
      height: positive,
      viewBox: fc
        .tuple(number, number, positive, positive)
        .map((list) => list.join(" ")),
      preserveAspectRatio: fc
        .tuple(
          fc.constantFrom("xMin", "xMid", "xMax"),
          fc.constantFrom("YMin", "YMid", "YMax"),
          fc.constantFrom("", " meet", " slice"),
        )
        .map((parts) => parts.join(""))
        .chain((ratio) => fc.constantFrom(ratio, "none")),
    },
    { requiredKeys: ["width", "height"] },
  ),
});

const create = (name: string, attributes: Record<string, string>): Dom => {
  if (document === undefined) throw new Error("No document");
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, value);
  }
  return node;
};

const position = fc.oneof(
  fc.integer({ min: -50, max: 150 }).map((value) => `${String(value)}%`),
  number.map((value) => `${value}px`),
);
const filled = fc
  .tuple(
    css,
    fc.oneof(
      fc.constant("left top"),
      fc.constantFrom("center", "right", "bottom", "top left", "center top"),
      fc.tuple(position, position).map((list) => list.join(" ")),
    ),
    fc.tuple(position, position),
    fc.boolean(),
  )
  .map(([other, origin, [x, y], moves]) =>
    [
      other,
      "transform-box: fill-box",
      `transform-origin: ${origin}`,
      ...(moves ? [`translate: ${x} ${y}`] : []),
    ].join("; "),
  );
const rectangle = fc
  .tuple(number, number, positive, positive)
  .map(([x, y, width, height]) => element("rect", { x, y, width, height }));
const shape = fc.oneof(
  rectangle,
  fc
    .tuple(number, number, positive, positive)
    .map(([cx, cy, rx, ry]) => element("ellipse", { cx, cy, rx, ry })),
  fc
    .tuple(number, number, number, number)
    .map((list) => element("path", { d: `M0 0Q${list.join(" ")}L60 70` })),
);

describe.skipIf(document === undefined)("getElementMatrix in a browser", () => {
  // Not around transformed elements in a group: of these, Chromium and WebKit
  // measure the box around the transformed box. The place of a rectangle on the
  // page is compared, as getScreenCTM() is wrong with a fill box in Firefox.
  test("draws a rectangle where the matrix with a fill box puts it", async () => {
    await fc.assert(
      fc.property(
        rectangle,
        fc.option(fc.array(shape, { maxLength: 2 })),
        filled,
        (rect, others, style) => {
          const node =
            others === null
              ? { ...rect, attributes: { ...rect.attributes, style } }
              : element("g", { style }, [rect, ...others]);
          const size = { width: "200", height: "100", viewBox: "5 5 40 40" };
          const domRoot = create("svg", size);
          const domNode = create(node.name, node.attributes);
          const domRect =
            others === null ? domNode : create("rect", rect.attributes);
          if (others !== null) {
            domNode.append(domRect);
            for (const { name, attributes } of others) {
              domNode.append(create(name, attributes));
            }
          }
          domRoot.append(domNode);
          document?.body.append(domRoot);
          try {
            const matrix = getElementMatrix(element("svg", size, [node]), node);
            const outer = domRoot.getScreenCTM();
            if (!matrix || !outer) throw new Error("No matrix");
            const [x = 0, y = 0, width = 0, height = 0] = Object.values(
              rect.attributes,
            ).map(Number);
            const corners = [
              { x, y },
              { x: x + width, y },
              { x, y: y + height },
              { x: x + width, y: y + height },
            ].map((point) =>
              transformPoint(outer, transformPoint(matrix, point)),
            );
            const xs = corners.map((point) => point.x);
            const ys = corners.map((point) => point.y);
            const drawn = domRect.getBoundingClientRect();
            const differences = [
              Math.min(...xs) - drawn.x,
              Math.min(...ys) - drawn.y,
              Math.max(...xs) - drawn.x - drawn.width,
              Math.max(...ys) - drawn.y - drawn.height,
            ].map(Math.abs);
            const scale = Math.max(100, ...[...xs, ...ys].map(Math.abs));
            expect(Math.max(...differences)).toBeLessThan(1e-3 * scale);
          } finally {
            domRoot.remove();
          }
        },
      ),
      { numRuns: 500 },
    );
  });

  test("gives the matrix of getScreenCTM() from the root", async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.oneof(group, viewport), { minLength: 1, maxLength: 4 }),
        (levels) => {
          const size = { width: "200", height: "100", viewBox: "5 5 40 40" };
          const root = element("svg", size);
          const domRoot = create("svg", size);
          let last = root;
          let domLast = domRoot;
          for (const { name, attributes } of [
            ...levels,
            { name: "rect", attributes: {} },
          ]) {
            const next = element(name, attributes);
            const domNext = create(name, next.attributes);
            last.children.push(next);
            domLast.append(domNext);
            last = next;
            domLast = domNext;
          }
          document?.body.append(domRoot);
          try {
            const actual = getElementMatrix(root, last);
            const outer = domRoot.getScreenCTM();
            const inner = domLast.getScreenCTM();
            if (!actual || !outer || !inner) throw new Error("No matrix");
            const expected = outer.inverse().multiply(inner);
            // Where the corners of a square land, as DOM matrices have less
            // precision in some browsers.
            for (const point of [
              { x: 0, y: 0 },
              { x: 10, y: 0 },
              { x: 0, y: 10 },
            ]) {
              const a = transformPoint(actual, point);
              const b = transformPoint(expected, point);
              const scale = Math.max(100, Math.abs(b.x), Math.abs(b.y));
              expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(
                1e-3 * scale,
              );
            }
          } finally {
            domRoot.remove();
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});
