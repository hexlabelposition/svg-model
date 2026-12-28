import { describe, expect, test } from "vitest";
import type { SvgElement, SvgNode } from "../ast";
import { minifyAllPaths } from "./paths";

function element(
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement {
  return { type: "element", name, attributes, children };
}

describe("minifyAllPaths", () => {
  test("minifies the path data of paths and glyphs", () => {
    const svg = element("svg", {}, [
      element("path", { d: "M 10 20 L 10 30 L 15.5 30 Z" }),
      element("font", {}, [
        element("glyph", { d: "M 0 0 L 0.5 0.5" }),
        element("missing-glyph", { d: "M 0 0 L 0.5 0.5" }),
      ]),
    ]);
    minifyAllPaths(svg);
    expect(svg).toEqual(
      element("svg", {}, [
        element("path", { d: "m10 20v10h5.5z" }),
        element("font", {}, [
          element("glyph", { d: "m0 0 .5.5" }),
          element("missing-glyph", { d: "m0 0 .5.5" }),
        ]),
      ]),
    );
  });

  test("minifies the element itself", () => {
    const path = element("path", { d: "M 1 2 L 3 4" });
    minifyAllPaths(path);
    expect(path.attributes.d).toBe("m1 2 2 2");
  });

  test.each<[string, SvgElement]>([
    ["invalid path data", element("path", { d: "M 1 2 X" })],
    ["path data that is as short", element("path", { d: "m1 2 2 2" })],
    ["a prefixed element", element("svg:path", { d: "M 1 2 L 3 4" })],
    ["another element", element("animateMotion", { d: "M 1 2 L 3 4" })],
  ])("leaves %s", (_, node) => {
    const before = structuredClone(node);
    minifyAllPaths(node);
    expect(node).toEqual(before);
  });
});
