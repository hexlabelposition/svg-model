import { describe, expect, test, vi } from "vitest";
import { findAll, isElement, type SvgElement, type SvgNode } from "../ast";
import type { SvgBounds } from "../geometry";
import {
  getElementBounds,
  getElementBoundsMap,
  type ElementBoundsOptions,
} from "./bounds";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  ...children: SvgNode[]
): SvgElement => ({ type: "element", name, attributes, children });
const characters = (value: string): SvgNode => ({ type: "text", value });
const svg = (...children: SvgNode[]) => element("svg", {}, ...children);
const text = (
  attributes: Record<string, string> = {},
  ...children: SvgNode[]
) => element("text", attributes, characters("a"), ...children);
const tspan = (attributes: Record<string, string> = {}) =>
  element("tspan", attributes, characters("b"));
const unit = element("rect", { width: "1", height: "1" });

const box: SvgBounds = { x: 10, y: -8, width: 20, height: 10 };

/** The bounds of a root as a list, with `box` for each text. */
function boundsOf(
  root: SvgElement,
  options: ElementBoundsOptions = {},
): number[] | undefined {
  const all = { measureText: () => box, ...options };
  const map = getElementBoundsMap(root, all);
  for (const node of [root, ...findAll(root, isElement)]) {
    expect(map.get(node), node.name).toEqual(getElementBounds(root, node, all));
  }
  const bounds = map.get(root);
  return bounds && Object.values(bounds);
}

describe("measureText", () => {
  test.each<[string, SvgElement, number[]]>([
    ["a text", svg(text()), [10, -8, 20, 10]],
    ["a group with a text", svg(unit, text()), [0, -8, 30, 10]],
    [
      "a transformed text",
      svg(
        element(
          "g",
          { transform: "scale(2)" },
          text({ transform: "translate(1 9)" }),
        ),
      ),
      [22, 2, 40, 20],
    ],
    [
      "a rotated text",
      svg(text({ transform: "rotate(90)" })),
      [-2, 10, 10, 20],
    ],
    [
      "a text in a <tspan>",
      svg(element("text", {}, tspan())),
      [10, -8, 20, 10],
    ],
    [
      "a text sized by a style sheet",
      svg(
        element("style", {}, characters("text { width: 5px; x: 3px }")),
        text(),
      ),
      [10, -8, 20, 10],
    ],
  ])("gives the box of %s", (_, root, expected) => {
    expect(boundsOf(root)).toEqual(expected);
  });

  test("is called with each text that may be drawn", () => {
    const shown = text();
    const measureText = vi.fn(() => box);
    const root = svg(
      shown,
      element("text", {}, characters(" ")),
      text({ display: "none" }),
      element("defs", {}, text()),
    );
    getElementBoundsMap(root, { measureText });
    expect(measureText.mock.calls).toEqual([[shown]]);
  });

  test("measures the text itself as the root", () => {
    const node = text({ transform: "scale(3)" });
    expect(getElementBounds(node, node, { measureText: () => box })).toEqual(
      box,
    );
  });

  test.each<[string, SvgBounds | undefined]>([
    ["nothing", undefined],
    [
      "zeros, as for a node that is not rendered",
      { x: 0, y: 0, width: 0, height: 0 },
    ],
    ["a negative size", { ...box, width: -1 }],
    ["a number that is not finite", { ...box, x: NaN }],
  ])("leaves the bounds unknown for %s", (_, result) => {
    expect(boundsOf(svg(unit, text()), { measureText: () => result })).toBe(
      undefined,
    );
  });

  test("gives the fill box a text is turned around", () => {
    const style = "transform-box:fill-box;transform-origin:center;rotate:90deg";
    const root = svg(text({ stroke: "red", style }));
    // The center of the box is at 20 -3.
    expect(boundsOf(root)).toEqual([15, -13, 10, 20]);
    expect(boundsOf(root, { painted: true })).toEqual([14.5, -13.5, 11, 21]);
  });

  test("leaves a text in a <use> unknown", () => {
    const use = element("use", { href: "#a" });
    const measureText = vi.fn(() => box);
    const root = svg(element("defs", {}, text({ id: "a" })), use);
    expect(boundsOf(root, { measureText })).toBeUndefined();
    expect(measureText).not.toHaveBeenCalled();
  });
});

describe("measureText with painted", () => {
  const stroke = { stroke: "red", "stroke-width": "4" };

  test.each<[string, SvgElement, number[] | undefined]>([
    ["a fill", svg(text()), [10, -8, 20, 10]],
    ["a stroke", svg(text(stroke)), [8, -10, 24, 14]],
    [
      "a stroke through a matrix",
      svg(text({ ...stroke, transform: "scale(2)" })),
      [16, -20, 48, 28],
    ],
    [
      "an inherited stroke",
      svg(element("g", stroke, text())),
      [8, -10, 24, 14],
    ],
    ["the stroke of a <tspan>", svg(text({}, tspan(stroke))), [8, -10, 24, 14]],
    [
      "a hidden <tspan>",
      svg(text({}, tspan({ ...stroke, display: "none" }))),
      [10, -8, 20, 10],
    ],
    [
      "a stroke without a width",
      svg(text({ ...stroke, "stroke-width": "0" })),
      [10, -8, 20, 10],
    ],
    ["no paint", svg(unit, text({ fill: "none" })), [0, 0, 1, 1]],
    ["no visibility", svg(unit, text({ visibility: "hidden" })), [0, 0, 1, 1]],
    [
      "a visible <tspan> of a hidden text",
      svg(text({ visibility: "hidden" }, tspan({ visibility: "visible" }))),
      [10, -8, 20, 10],
    ],
    [
      "a flat matrix",
      svg(unit, text({ transform: "scale(0 1)" })),
      [0, 0, 1, 1],
    ],
    [
      "a relative stroke",
      svg(text({ ...stroke, "stroke-width": "5%" })),
      undefined,
    ],
    [
      "a stroke that does not scale",
      svg(text({ ...stroke, "vector-effect": "non-scaling-stroke" }, tspan())),
      undefined,
    ],
    ["a paint in a variable", svg(text({ fill: "var(--a)" })), undefined],
    [
      "a stroke in a style sheet",
      svg(element("style", {}, characters("text { stroke: red }")), text()),
      undefined,
    ],
    [
      "a fill in a style sheet",
      svg(
        element("style", {}, characters("text { fill: red }")),
        text({ fill: "none" }),
      ),
      [10, -8, 20, 10],
    ],
  ])("counts %s", (_, root, expected) => {
    expect(boundsOf(root, { painted: true })).toEqual(expected);
  });
});

// The global is typed here, because the library and its tests have no DOM types.
interface Dom {
  setAttribute(name: string, value: string): void;
  append(node: Dom | string): void;
  remove(): void;
  getBBox(): SvgBounds;
}
const { document } = globalThis as {
  document?: {
    createElementNS(namespace: string, name: string): Dom;
    body: Dom;
  };
};

test.skipIf(document === undefined)(
  "gives the box of getBBox() for a group with texts",
  () => {
    if (document === undefined) return;
    const nodes = new Map<SvgElement, Dom>();
    const create = (source: SvgElement): Dom => {
      const node = document.createElementNS(
        "http://www.w3.org/2000/svg",
        source.name,
      );
      nodes.set(source, node);
      for (const [key, value] of Object.entries(source.attributes)) {
        node.setAttribute(key, value);
      }
      for (const child of source.children) {
        if (child.type === "element") node.append(create(child));
        else if (child.type === "text") node.append(child.value);
      }
      return node;
    };
    const root = element(
      "svg",
      { width: "200", height: "200" },
      element(
        "g",
        { transform: "translate(20 30) scale(2)" },
        element("rect", { x: "4", width: "3", height: "3" }),
        text({ x: "5", y: "20", "font-size": "9" }, tspan({ dy: "7" })),
        text({ x: "30", transform: "scale(-1 3)" }),
      ),
    );
    const node = create(root);
    document.body.append(node);
    try {
      const expected = node.getBBox();
      const actual = getElementBounds(root, root, {
        measureText: (source) => nodes.get(source)?.getBBox(),
      });
      for (const key of ["x", "y", "width", "height"] as const) {
        expect(
          Math.abs((actual?.[key] ?? NaN) - expected[key]),
          key,
        ).toBeLessThan(0.1);
      }
    } finally {
      node.remove();
    }
  },
);
