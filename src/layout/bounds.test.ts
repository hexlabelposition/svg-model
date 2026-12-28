import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  find,
  findAll,
  isElement,
  type SvgChild,
  type SvgElement,
  type SvgNode,
} from "../ast";
import { getElementBounds, getAllElementBounds } from "./bounds";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  ...children: SvgNode[]
): SvgElement => ({ type: "element", name, attributes, children });
const text = (value: string): SvgNode => ({ type: "text", value });
const svg = (...children: SvgNode[]) => element("svg", {}, ...children);
const t = (name: string, attributes: Record<string, string>) =>
  element(name, { id: "t", ...attributes });
const group = (...children: SvgNode[]) =>
  element("g", { id: "t" }, ...children);
const rect = (
  x: number,
  y: number,
  width: number,
  height: number,
  attributes: Record<string, string> = {},
) =>
  element("rect", {
    x: String(x),
    y: String(y),
    width: String(width),
    height: String(height),
    ...attributes,
  });
const unit = rect(0, 0, 1, 1);
const far = (attributes: Record<string, string> = {}) =>
  rect(50, 0, 5, 5, attributes);

const isTarget = (node: SvgChild): node is SvgElement =>
  isElement(node) && node.attributes.id === "t";

/** Checks that the map agrees with the function on every element. */
function agree(root: SvgElement): void {
  const map = getAllElementBounds(root);
  for (const node of [root, ...findAll(root, isElement)]) {
    expect(map.get(node), node.name).toEqual(getElementBounds(root, node));
  }
}

/** The bounds of the target as a list. */
function boundsOf(root: SvgElement): number[] | undefined {
  const node = find(root, isTarget);
  if (node === undefined) throw new Error("No target");
  agree(root);
  const bounds = getElementBounds(root, node);
  return bounds && Object.values(bounds);
}

describe("getElementBounds", () => {
  test.each<[string, SvgElement, number[]]>([
    ["a shape", t("circle", { cx: "5", cy: "5", r: "3" }), [2, 2, 6, 6]],
    [
      "a transformed shape",
      t("ellipse", { rx: "2", ry: "1", transform: "translate(5) rotate(90)" }),
      [4, -2, 2, 4],
    ],
    [
      "a shape transformed in style",
      group(rect(1, 0, 2, 4, { style: "transform: translateX(5px) scale(2)" })),
      [7, 0, 4, 8],
    ],
    ["a path", t("path", { d: "M0 0C0 10 10 10 10 0" }), [0, 0, 10, 7.5]],
    ["a line", t("line", { x1: "5", y1: "5", x2: "9", y2: "5" }), [5, 5, 4, 0]],
    [
      "an image",
      t("image", {
        x: "1",
        y: "2",
        width: "3",
        height: "4",
        transform: "scale(2)",
      }),
      [2, 4, 6, 8],
    ],
    [
      "a foreign object",
      t("foreignObject", { width: "3", height: "4" }),
      [0, 0, 3, 4],
    ],
    [
      "a stroke, without it",
      t("path", { d: "M0 0H5", stroke: "red" }),
      [0, 0, 5, 0],
    ],
    [
      "a group",
      group(rect(0.1, 0, 0.2, 1), rect(-1, 3, 1, 1)),
      [-1, 0, 1.3, 4],
    ],
    [
      "a hidden shape",
      group(unit, far({ visibility: "hidden" })),
      [0, 0, 55, 5],
    ],
    [
      "a shape without paint",
      group(unit, far({ fill: "none" })),
      [0, 0, 55, 5],
    ],
    ["a clipped shape", group(far({ "clip-path": "url(#c)" })), [50, 0, 5, 5]],
    [
      "a nested <svg>, also outside of it",
      group(
        element(
          "svg",
          { x: "5", width: "20", height: "20", viewBox: "0 0 10 10" },
          rect(0, 0, 50, 5),
        ),
      ),
      [5, 0, 100, 10],
    ],
    // What draws nothing.
    ["no display", group(unit, far({ display: "none" })), [0, 0, 1, 1]],
    [
      "no display in style",
      group(unit, far({ style: "display:none" })),
      [0, 0, 1, 1],
    ],
    ["<defs>", group(unit, element("defs", {}, far())), [0, 0, 1, 1]],
    ["<symbol>", group(unit, element("symbol", {}, far())), [0, 0, 1, 1]],
    ["an empty size", group(unit, rect(50, 50, 0, 5)), [0, 0, 1, 1]],
    [
      "movetos",
      group(unit, element("path", { d: "M50 50m1 1" })),
      [0, 0, 1, 1],
    ],
    [
      "an empty text",
      group(unit, element("text", { x: "50" }, text(" \n"))),
      [0, 0, 1, 1],
    ],
    [
      "editor data",
      group(unit, element("sodipodi:guide", {}, far())),
      [0, 0, 1, 1],
    ],
    [
      "a child of a shape",
      group(element("rect", unit.attributes, far())),
      [0, 0, 1, 1],
    ],
    [
      "the others in a <switch>",
      element("switch", { id: "t" }, element("inkscape:grid"), unit, far()),
      [0, 0, 1, 1],
    ],
    [
      "an extension",
      element(
        "switch",
        { id: "t" },
        element("foreignObject", {
          requiredExtensions: "http://ns.adobe.com/AdobeIllustrator/10.0/",
        }),
        far(),
        unit,
      ),
      [50, 0, 5, 5],
    ],
  ])("measures %s", (_, target, expected) => {
    expect(boundsOf(svg(target))).toEqual(expected);
  });

  test("gives them in the coordinates of the root", () => {
    const shape = t("rect", {
      x: "5",
      width: "10",
      height: "10",
      transform: "scale(3)",
    });
    const g = element("g", { transform: "scale(2)" }, shape);
    const root = element("svg", { viewBox: "9 9 9 9" }, g);
    const of = (from: SvgElement) => getElementBounds(from, shape);
    expect(of(root)).toEqual({ x: 30, y: 0, width: 60, height: 60 });
    expect(of(g)).toEqual({ x: 15, y: 0, width: 30, height: 30 });
    expect(of(shape)).toEqual({ x: 5, y: 0, width: 10, height: 10 });
    expect(getElementBounds(shape, root)).toBeUndefined();
  });

  test("measures the content of a <symbol> as the root", () => {
    const symbol = element("symbol", { viewBox: "0 0 1 1" }, unit, far());
    agree(symbol);
    expect(getElementBounds(symbol, symbol)?.width).toBe(55);
  });

  test("is tight around a rotated curve in a group", () => {
    const circle = element("circle", { r: "10", transform: "rotate(45)" });
    const [x, y, width] = boundsOf(svg(group(circle))) ?? [];
    expect(x).toBeCloseTo(-10, 9);
    expect(y).toBeCloseTo(-10, 9);
    expect(width).toBeCloseTo(20, 9);
  });

  test.each<[string, SvgElement]>([
    ["an empty group", group()],
    ["a shape without a size", t("rect", {})],
    ["no display", t("rect", { ...unit.attributes, display: "none" })],
    ["a gradient", t("linearGradient", {})],
    ["a text", element("text", { id: "t" }, element("tspan", {}, text("a")))],
    ["a group with a text", group(unit, element("text", {}, text("a")))],
    [
      "a relative size",
      group(unit, element("rect", { width: "5%", height: "1" })),
    ],
    ["an image without a size", group(unit, element("image", { width: "1" }))],
    ["an invalid transform", group(unit, far({ transform: "foo" }))],
    ["a language", group(unit, far({ systemLanguage: "en" }))],
    [
      "a <switch> with <defs> first",
      element("switch", { id: "t" }, element("defs"), unit),
    ],
    [
      "a <switch> where browsers differ",
      element("switch", { id: "t" }, element("title"), unit),
    ],
    ["a prefixed group", group(unit, element("svg:g", {}, far()))],
  ])("is undefined for %s", (_, target) => {
    expect(boundsOf(svg(target))).toBeUndefined();
  });

  test("still measures the others when one is unknown", () => {
    const known = t("rect", unit.attributes);
    expect(boundsOf(svg(element("text", {}, text("a")), known))).toEqual([
      0, 0, 1, 1,
    ]);
  });

  test.each<[string, boolean]>([
    ["rect { fill: red; stroke-width: 5 }", true],
    ["rect { width: 5px }", false],
    ["rect { r: 5px }", false],
    [".a { display: none }", false],
    [".a { transform: none }", false],
  ])("with the style sheet %j is known: %s", (css, known) => {
    const root = svg(
      element("style", {}, text(css)),
      t("rect", unit.attributes),
    );
    expect(boundsOf(root) !== undefined).toBe(known);
  });

  test("is undefined inside something that is not drawn", () => {
    const target = t("rect", unit.attributes);
    for (const parent of [
      element("defs", {}, target),
      element("g", { display: "none" }, target),
      element("switch", {}, unit, target),
      element("rect", {}, target),
    ]) {
      expect(boundsOf(svg(parent))).toBeUndefined();
    }
  });
});

describe("getElementBounds of <use>", () => {
  const defs = element(
    "defs",
    {},
    rect(1, 0, 5, 5, { id: "r", transform: "scale(2)" }),
  );
  const viewBox = "0 0 10 10";

  test.each<[string, SvgNode, SvgElement, number[]]>([
    [
      "a shape",
      defs,
      t("use", { href: "#r", x: "10", y: "20" }),
      [12, 20, 10, 10],
    ],
    [
      "with a transform",
      defs,
      group(
        element("use", { "xlink:href": "#r", x: "10", transform: "scale(3)" }),
      ),
      [36, 0, 30, 30],
    ],
    [
      "a symbol with the size of the use",
      element(
        "symbol",
        { id: "r", viewBox, width: "1", height: "1" },
        rect(1, 0, 50, 5),
      ),
      t("use", { href: "#r", x: "10", width: "20", height: "20" }),
      [12, 0, 100, 10],
    ],
    [
      "an <svg> with its own size",
      element(
        "defs",
        {},
        element("svg", { id: "r", viewBox, width: "20", height: "20" }, unit),
      ),
      t("use", { href: "#r", x: "10" }),
      [10, 0, 2, 2],
    ],
    [
      "a shape turned around its center",
      element(
        "defs",
        {},
        rect(0, 0, 4, 2, {
          id: "r",
          style: "transform-box:fill-box;transform-origin:center;rotate:90deg",
        }),
      ),
      t("use", { href: "#r", x: "10" }),
      [11, -1, 2, 4],
    ],
    [
      "a missing element",
      unit,
      group(unit, element("use", { href: "#no" })),
      [0, 0, 1, 1],
    ],
    ["nothing", unit, group(unit, element("use")), [0, 0, 1, 1]],
    [
      "a gradient",
      element("linearGradient", { id: "r" }),
      group(unit, element("use", { href: "#r" })),
      [0, 0, 1, 1],
    ],
    [
      "the group it is in",
      unit,
      group(unit, element("use", { href: "#t", x: "50" })),
      [0, 0, 1, 1],
    ],
    [
      "an encoded id",
      rect(0, 0, 1, 1, { id: "a b" }),
      t("use", { href: "#a%20b" }),
      [0, 0, 1, 1],
    ],
  ])("measures %s", (_, other, target, expected) => {
    expect(boundsOf(svg(other, target))).toEqual(expected);
  });

  test.each<[string, SvgNode, Record<string, string>]>([
    ["another file", unit, { href: "a.svg#b" }],
    [
      "a symbol without a size",
      element("symbol", { id: "r", viewBox }, unit),
      { href: "#r" },
    ],
    [
      "a symbol with refX",
      element("symbol", { id: "r", refX: "5" }, unit),
      { href: "#r" },
    ],
    ["a relative position", defs, { href: "#r", x: "5%" }],
  ])("is undefined for %s", (_, other, attributes) => {
    expect(boundsOf(svg(other, t("use", attributes)))).toBeUndefined();
  });

  test("is undefined when a partial root does not have the element", () => {
    expect(
      boundsOf(element("g", {}, group(unit, element("use", { href: "#r" })))),
    ).toBe(undefined);
  });

  test("stops at cycles, billions of copies and long chains", () => {
    const pair = svg(
      element("g", { id: "a" }, unit, element("use", { href: "#b", x: "2" })),
      element("g", { id: "b" }, unit, element("use", { href: "#a", x: "2" })),
    );
    agree(pair);
    expect(getElementBounds(pair, pair)).toEqual({
      x: 0,
      y: 0,
      width: 3,
      height: 1,
    });

    const chain = (length: number, copies: number) =>
      svg(
        element(
          "defs",
          {},
          rect(0, 0, 1, 1, { id: "u0" }),
          ...Array.from({ length }, (_, index) =>
            element(
              "g",
              { id: `u${String(index + 1)}` },
              ...Array.from({ length: copies }, () =>
                element("use", { href: `#u${String(index)}` }),
              ),
            ),
          ),
        ),
        t("use", { href: `#u${String(length)}` }),
      );
    expect(boundsOf(chain(10, 2))).toEqual([0, 0, 1, 1]);
    expect(getAllElementBounds(chain(40, 10)).size).toBe(0);
    expect(getAllElementBounds(chain(20_000, 1)).size).toBe(0);
    let deep = unit;
    for (let index = 0; index < 1000; index++) deep = element("g", {}, deep);
    expect(getElementBounds(svg(deep), deep)?.width).toBe(1);
  });
});

// The browser tests compare with getBBox(). The global is typed here, because
// the library and its tests have no DOM types.
interface Dom {
  setAttribute(name: string, value: string): void;
  append(node: Dom): void;
  remove(): void;
  getBBox(): { x: number; y: number; width: number; height: number };
}
const { document } = globalThis as {
  document?: {
    createElementNS(namespace: string, name: string): Dom;
    body: Dom;
  };
};

const integer = fc.integer({ min: -50, max: 50 });
const size = fc.integer({ min: 1, max: 60 });
// No rotations: around a rotated group, Chromium and WebKit measure the box of
// the box.
const transform = fc.constantFrom(
  "",
  "translate(5 -9)",
  "scale(2 0.5)",
  "scale(-1.5)",
);
const leaf = fc.oneof(
  fc
    .tuple(integer, integer, size, size, transform)
    .map(([x, y, w, h, by]) => rect(x, y, w, h, { transform: by })),
  fc
    .tuple(integer, integer, integer, integer)
    .map((points) => element("polygon", { points: points.join(" ") + " 0 0" })),
  fc.tuple(integer, integer, integer, integer).map(([a, b, c, d]) =>
    element("path", {
      d: `M${String(a)} ${String(b)}Q${String(c)} ${String(d)} 9 9`,
    }),
  ),
  fc
    .record({
      id: fc.constantFrom("shape", "group", "symbol", "none"),
      x: integer,
      y: integer,
      width: size,
      height: size,
      transform,
    })
    .map(({ id, x, y, width, height, ...rest }) =>
      element("use", {
        href: `#${id}`,
        x: String(x),
        y: String(y),
        width: String(width),
        height: String(height),
        ...rest,
      }),
    ),
);
const { tree } = fc.letrec<{ tree: SvgElement; node: SvgElement }>((tie) => ({
  node: fc.oneof({ maxDepth: 3 }, leaf, tie("tree")),
  tree: fc
    .tuple(
      fc.constantFrom("g", "svg", "switch", "defs"),
      transform,
      fc.array(tie("node"), { maxLength: 3 }),
    )
    .map(([name, by, children]) =>
      element(
        name,
        name === "svg"
          ? { x: "3", width: "30", height: "20", viewBox: "1 1 9 9" }
          : { transform: by },
        ...children,
      ),
    ),
}));
const library = element(
  "defs",
  {},
  rect(3, 4, 5, 6, { id: "shape", transform: "scale(2)" }),
  element(
    "g",
    { id: "group" },
    unit,
    element("use", { href: "#shape", x: "7" }),
  ),
  element(
    "symbol",
    { id: "symbol", viewBox: "0 0 10 5", preserveAspectRatio: "xMinYMax" },
    rect(-1, 2, 9, 9),
  ),
);
const drawing = fc
  .array(tree, { minLength: 1, maxLength: 3 })
  .map((children) =>
    element("svg", { width: "200", height: "200" }, library, ...children),
  );

describe("getElementBounds on random documents", () => {
  test("agrees with the map", async () => {
    await fc.assert(fc.property(drawing, agree), { numRuns: 300 });
  });

  test.skipIf(document === undefined)(
    "gives the box of getBBox()",
    async () => {
      if (document === undefined) return;
      const create = ({ name, attributes, children }: SvgElement): Dom => {
        const node = document.createElementNS(
          "http://www.w3.org/2000/svg",
          name,
        );
        for (const [key, value] of Object.entries(attributes)) {
          node.setAttribute(key, value);
        }
        for (const child of children) {
          if (child.type === "element") node.append(create(child));
        }
        return node;
      };
      await fc.assert(
        fc.property(drawing, (root) => {
          const node = create(root);
          document.body.append(node);
          try {
            const { x, y, width, height } = node.getBBox();
            const actual = getElementBounds(root, root);
            const {
              x: left,
              y: top,
              ...rest
            } = actual ?? {
              x: 0,
              y: 0,
              width: 0,
              height: 0,
            };
            const differences = [
              left - x,
              top - y,
              rest.width - width,
              rest.height - height,
            ].map(Math.abs);
            expect(
              Math.max(...differences),
              JSON.stringify([actual, { x, y, width, height }]),
            ).toBeLessThan(1e-3 * Math.max(100, width, height));
          } finally {
            node.remove();
          }
        }),
        { numRuns: 500 },
      );
    },
  );
});
