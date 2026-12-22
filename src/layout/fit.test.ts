import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { fitViewBox } from "./fit";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  ...children: SvgNode[]
): SvgElement => ({ type: "element", name, attributes, children });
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
const shape = rect(4, 6, 16, 12);

/** Fits a root with these attributes and children, and returns its viewBox. */
function fit(
  attributes: Record<string, string>,
  children: SvgNode[],
  padding?: number,
): string | undefined | false {
  const root = element("svg", { ...attributes }, ...children);
  const document: SvgDocument = { type: "document", children: [root] };
  const before = JSON.stringify(document);
  const options = padding === undefined ? undefined : { padding };
  if (!fitViewBox(document, options)) {
    expect(JSON.stringify(document)).toBe(before);
    return false;
  }
  const { viewBox } = root.attributes;
  // A second call finds it fitted, unless something was cut.
  if (padding === undefined) {
    expect(fitViewBox(document)).toBe(true);
    expect(root.attributes.viewBox).toBe(viewBox);
  }
  return viewBox;
}
const icon = { viewBox: "0 0 24 24" };

describe("fitViewBox", () => {
  test("removes the empty space", () => {
    expect(fit(icon, [shape])).toBe("4 6 16 12");
    expect(fit(icon, [shape], 1)).toBe("3 5 18 14");
    expect(fit(icon, [rect(4, 6, 16, 12, { stroke: "red" })])).toBe(
      "3.5 5.5 17 13",
    );
    expect(fit(icon, [rect(0, 0, 24, 24, { fill: "none" }), shape])).toBe(
      "4 6 16 12",
    );
  });

  test("keeps the other attributes and a viewBox that fits", () => {
    const root = element(
      "svg",
      { width: "24", height: "24", viewBox: "4,6 16,12" },
      shape,
    );
    expect(fitViewBox({ type: "document", children: [root] })).toBe(true);
    expect(root.attributes).toEqual({
      width: "24",
      height: "24",
      viewBox: "4,6 16,12",
    });
  });

  test("makes a viewBox around the whole drawing", () => {
    expect(fit({}, [rect(-5, 0, 10, 10)])).toBe("-5 0 10 10");
    expect(fit({ width: "4", height: "4" }, [rect(-5, 0, 10, 10)])).toBe(
      "-5 0 10 10",
    );
  });

  test("rounds outwards", () => {
    expect(fit(icon, [rect(1.00001, 1, 9.12341, 9)])).toBe("1 1 9.1235 9");
    expect(fit({}, [rect(0.1, 0.2, 0.2, 0.1)])).toBe("0.1 0.2 0.2 0.1");
    expect(fit({}, [rect(1234.56, 0, 5000, 10.55)])).toBe(
      "1234.5 0 5000.1 10.6",
    );
  });

  test("leaves what was cut out of sight", () => {
    // Cut at the left: as wide as it is high, so there is no space beside it.
    expect(fit(icon, [rect(-3, 4, 9, 12)])).toBe("0 4 12 12");
    expect(fit(icon, [rect(18, 4, 9, 12)])).toBe("12 4 12 12");
    expect(fit(icon, [rect(4, -3, 12, 9)])).toBe("4 0 12 12");
    expect(fit(icon, [rect(4, 18, 12, 9)])).toBe("4 12 12 12");
    expect(fit(icon, [rect(-3, 4, 20, 12)])).toBe("0 4 17 12");
    expect(fit(icon, [rect(-3, 4, 40, 12)])).toBe("0 4 24 12");
    expect(fit(icon, [rect(-9, -9, 99, 99)])).toBe("0 0 24 24");
    expect(fit(icon, [rect(30, 0, 5, 5)])).toBe(false);
    // Too little to see.
    expect(fit(icon, [rect(-0.02, 4, 9, 12)])).toBe("0 4 8.98 12");
  });

  const box = { gradientUnits: "userSpaceOnUse" };
  test.each<[string, SvgNode[]]>([
    [
      "a gradient of the box",
      [element("linearGradient", { x1: "0%", x2: "50%" })],
    ],
    [
      "a gradient in user space",
      [element("linearGradient", { ...box, x1: "0%", x2: "5" })],
    ],
    ["the offset of a stop", [element("stop", { offset: "50%" })]],
    ["no filter", [element("g", { filter: "none" })]],
    [
      "a symbol with a size",
      [element("symbol"), element("use", { width: "5", height: "5" })],
    ],
    [
      "a style sheet",
      [element("style", {}, { type: "text", value: "rect{fill:red}" })],
    ],
  ])("allows %s", (_, others) => {
    expect(fit(icon, [...others, shape])).toBe("4 6 16 12");
  });

  test.each<[string, SvgNode[]]>([
    ["a text", [element("text", {}, { type: "text", value: "a" })]],
    ["a filter", [element("g", { filter: "url(#a)" })]],
    ["a filter in style", [element("g", { style: "filter: blur(1px)" })]],
    ["a marker", [element("g", { "marker-end": "url(#a)" })]],
    ["an animation", [element("animate")]],
    ["a script", [element("script")]],
    [
      "keyframes",
      [element("style", {}, { type: "text", value: "@keyframes a{}" })],
    ],
    ["a gradient over the viewBox", [element("linearGradient", box)]],
    ["a radial one", [element("radialGradient", { ...box, cx: "5", cy: "5" })]],
    [
      "a percentage with inherited units",
      [
        element("linearGradient", { ...box, x2: "5" }),
        element("linearGradient", { x2: "50%" }),
      ],
    ],
    [
      "a percentage in a clip path",
      [element("clipPath", {}, element("rect", { width: "50%" }))],
    ],
    [
      "a percentage in style",
      [element("clipPath", {}, element("rect", { style: "width: 50%" }))],
    ],
    ["a nested <svg> without a size", [element("svg", {}, shape)]],
    [
      "a symbol without a size",
      [element("symbol", { id: "s" }), element("use", { href: "#s" })],
    ],
  ])("changes nothing with %s", (_, others) => {
    expect(fit(icon, [...others, shape])).toBe(false);
  });

  test("changes nothing for a root it cannot fit", () => {
    expect(fit(icon, [])).toBe(false);
    expect(fit({ viewBox: "0 0 24" }, [shape])).toBe(false);
    expect(fit({ viewBox: "0 0 0 24" }, [shape])).toBe(false);
    expect(fit({ ...icon, preserveAspectRatio: "none" }, [shape])).toBe(false);
    expect(
      fit({ ...icon, preserveAspectRatio: "xMidYMid slice" }, [shape]),
    ).toBe(false);
    expect(fit({ ...icon, preserveAspectRatio: "xMinYMin" }, [shape])).toBe(
      "4 6 16 12",
    );
    expect(
      fitViewBox({ type: "document", children: [element("g", {}, shape)] }),
    ).toBe(false);
  });

  test("checks the padding", () => {
    for (const padding of [-1, NaN, Infinity]) {
      expect(() => fit(icon, [shape], padding)).toThrow(RangeError);
    }
  });
});
