import { describe, expect, expectTypeOf, test } from "vitest";
import { createElement, findAll, type SvgElement } from "../ast";
import { isShape, type SvgShape } from "./is-shape";
import { shapeToPath } from "./shape-to-path";

describe("isShape", () => {
  test.each([
    "circle",
    "ellipse",
    "line",
    "path",
    "polygon",
    "polyline",
    "rect",
  ])("takes %s, as shapeToPath does", (name) => {
    expect(isShape(createElement(name))).toBe(true);
    expect(shapeToPath(createElement(name))).toBeDefined();
  });

  test.each(["g", "text", "image", "use", "svg", "Rect", "svg:rect", ""])(
    "does not take %j",
    (name) => {
      expect(isShape(createElement(name))).toBe(false);
      expect(shapeToPath(createElement(name))).toBeUndefined();
    },
  );

  test("does not take other nodes", () => {
    expect(isShape({ type: "text", value: "rect" })).toBe(false);
    expect(isShape({ type: "comment", value: "rect" })).toBe(false);
  });

  test("narrows the type", () => {
    const root = createElement("svg", {}, ["a", createElement("path")]);
    const shapes = findAll(root, isShape);
    expect(shapes).toEqual([createElement("path")]);
    expectTypeOf(shapes).toEqualTypeOf<SvgShape[]>();
    // An element that is not a shape is still an element.
    const element = createElement("g");
    if (!isShape(element)) expectTypeOf(element).toEqualTypeOf<SvgElement>();
  });
});
