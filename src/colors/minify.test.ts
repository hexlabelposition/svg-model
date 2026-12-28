import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import type { SvgElement, SvgNode } from "../ast";
import { parseColor, stringifyColor, type SvgColor } from "./color";
import { minifyColor, minifyAllColors } from "./minify";
import { normalizeColor } from "./normalize";

function element(
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement {
  return { type: "element", name, attributes, children };
}

function minify(text: string): string | undefined {
  const color = parseColor(text);
  if (color === undefined) throw new Error(`Not a color: ${text}`);
  return minifyColor(color);
}

describe("minifyColor", () => {
  test.each<[string, string]>([
    ["#FF0000", "red"],
    ["rgb(0, 0, 0)", "#000"],
    ["black", "#000"],
    ["white", "#fff"],
    ["#d2b48c", "tan"],
    ["hsl(0, 100%, 50%)", "red"],
    ["#ff0000ff", "red"],
    ["rgb(127.5, 0, 0)", "maroon"],
    ["rgb(300, 0, 0)", "red"],
    ["#123456", "#123456"],
    ["aliceblue", "#f0f8ff"],
    ["hwb(0 0% 0%)", "red"],
  ])("writes %s as %s", (input, output) => {
    expect(minify(input)).toBe(output);
  });

  test("does not write names that SVG 1.1 does not define", () => {
    expect(minify("rebeccapurple")).toBe("#639");
  });

  test.each([
    "rgba(0, 0, 0, 0.5)",
    "#f008",
    "transparent",
    "currentColor",
    "lab(50% 0 0)",
    "lch(50% 0 0)",
    "oklab(0.5 0 0)",
    "oklch(0.5 0 0)",
  ])("has no spelling for %s", (input) => {
    expect(minify(input)).toBe(undefined);
  });

  test("throws a TypeError for a value that is not finite", () => {
    const color: SvgColor = {
      type: "rgb",
      red: Number.NaN,
      green: 0,
      blue: 0,
      alpha: 1,
    };
    expect(() => minifyColor(color)).toThrow(TypeError);
  });

  test("gives the same color, no longer than its hex form", async () => {
    const byte = fc.integer({ min: 0, max: 255 });
    await fc.assert(
      fc.property(byte, byte, byte, (red, green, blue) => {
        const color: SvgColor = { type: "hex", red, green, blue, alpha: 1 };
        const hex = stringifyColor(color);
        const minified = minifyColor(color) ?? "";
        expect(minified.length).toBeLessThanOrEqual(hex.length);
        const parsed = parseColor(minified);
        expect(parsed && stringifyColor(normalizeColor(parsed))).toBe(hex);
      }),
    );
  });
});

describe("minifyAllColors", () => {
  test("rewrites attributes, style attributes and style sheets", () => {
    const svg = element("svg", { fill: "#FFFFFF" }, [
      element("style", {}, [{ type: "text", value: ".a { fill: #FF0000 }" }]),
      element("path", {
        stroke: "url(#g) rgb(0, 0, 0)",
        style: "fill: #000000 !important; stroke: none",
      }),
    ]);
    minifyAllColors(svg);
    expect(svg).toEqual(
      element("svg", { fill: "#fff" }, [
        element("style", {}, [{ type: "text", value: ".a { fill: red }" }]),
        element("path", {
          stroke: "url(#g) #000",
          style: "fill: #000 !important; stroke: none",
        }),
      ]),
    );
  });

  test("rewrites the values of animations", () => {
    const animate = element("animate", {
      attributeName: "fill",
      values: "#FF0000; url(#g) #000000 ;#123;none",
      to: "#FFFFFF",
    });
    minifyAllColors(animate);
    expect(animate.attributes).toEqual({
      attributeName: "fill",
      values: "red; url(#g) #000 ;#123;none",
      to: "#fff",
    });
  });

  test("leaves colors that are already as short", () => {
    const path = element("path", {
      fill: "red",
      stroke: "#123",
      color: "currentColor",
      "stop-color": "rgba(0,0,0,.5)",
    });
    const before = structuredClone(path);
    minifyAllColors(path);
    expect(path).toEqual(before);
  });
});
