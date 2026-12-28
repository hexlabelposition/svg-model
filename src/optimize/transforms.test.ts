import { describe, expect, test } from "vitest";
import type { SvgElement, SvgNode } from "../ast";
import { minifyAllTransforms } from "./transforms";

function element(
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement {
  return { type: "element", name, attributes, children };
}

describe("minifyAllTransforms", () => {
  test("minifies every transform attribute", () => {
    const svg = element("svg", {}, [
      element("g", { transform: "matrix(1, 0, 0, 1, 10, 20)" }),
      element("linearGradient", { gradientTransform: "scale(2, 2)" }),
      element("pattern", { patternTransform: "rotate(45, 0, 0)" }),
    ]);
    minifyAllTransforms(svg);
    expect(svg).toEqual(
      element("svg", {}, [
        element("g", { transform: "translate(10 20)" }),
        element("linearGradient", { gradientTransform: "scale(2)" }),
        element("pattern", { patternTransform: "rotate(45)" }),
      ]),
    );
  });

  test("removes lists that do nothing, keeping the order of the others", () => {
    const path = element("path", {
      id: "a",
      transform: "translate(0 0)",
      d: "M0 0",
    });
    minifyAllTransforms(path);
    expect(Object.keys(path.attributes)).toEqual(["id", "d"]);
  });

  test.each(["href", "xlink:href"])(
    "keeps a gradient transform that does nothing with %s",
    (link) => {
      const gradient = element("linearGradient", {
        [link]: "#a",
        gradientTransform: "translate(0, 0)",
        patternTransform: "rotate(0)",
        transform: "rotate(0)",
      });
      minifyAllTransforms(gradient);
      expect(gradient.attributes).toEqual({
        [link]: "#a",
        gradientTransform: "scale(1)",
        patternTransform: "scale(1)",
      });
    },
  );

  test("leaves lists that do not parse or are as short", () => {
    const attributes = {
      transform: "rotate(45deg)",
      gradientTransform: "scale(2)",
    };
    const node = element("g", { ...attributes });
    minifyAllTransforms(node);
    expect(node.attributes).toEqual(attributes);
  });
});
