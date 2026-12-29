import { describe, expect, test } from "vitest";
import { createElement, type SvgElement } from "../ast";
import { canReplaceShapeWithPath, replaceShapeWithPath } from "./replace";

/** The element after the call, which has to return `true`. */
function replaced(element: SvgElement): SvgElement {
  expect(canReplaceShapeWithPath(element)).toBe(true);
  expect(replaceShapeWithPath(element)).toBe(true);
  return element;
}

describe("replaceShapeWithPath", () => {
  test.each<[string, Record<string, string | number>, string]>([
    [
      "rect",
      { x: 1, y: 2, width: 10, height: 6, rx: 0, ry: 0 },
      "M1 2 L11 2 L11 8 L1 8 Z",
    ],
    [
      "circle",
      { cx: 5, cy: 5, r: 3 },
      "M8 5 A3 3 0 0 1 5 8 A3 3 0 0 1 2 5 A3 3 0 0 1 5 2 A3 3 0 0 1 8 5 Z",
    ],
    [
      "ellipse",
      { cx: 0, cy: 0, rx: 4, ry: 2 },
      "M4 0 A4 2 0 0 1 0 2 A4 2 0 0 1 -4 0 A4 2 0 0 1 0 -2 A4 2 0 0 1 4 0 Z",
    ],
    ["line", { x1: 1, y1: 2, x2: 3, y2: 4 }, "M1 2 L3 4"],
    ["polyline", { points: "0,0 10,0 10,5" }, "M0 0 L10 0 L10 5"],
    ["polygon", { points: "0,0 10,0 10,5" }, "M0 0 L10 0 L10 5 Z"],
    ["rect", { width: 0, height: 5 }, ""],
  ])("replaces %s %o", (name, attributes, d) => {
    expect(replaced(createElement(name, attributes))).toEqual(
      createElement("path", { d }),
    );
  });

  test("keeps the other attributes and the children", () => {
    const title = createElement("title", {}, ["Dot"]);
    const animate = createElement("animate", { attributeName: "fill" });
    const line = createElement(
      "line",
      { id: "a", x2: 9, stroke: "red", pathLength: 1 },
      [title, animate],
    );
    const { attributes, children } = line;
    replaced(line);
    expect(line.attributes).toBe(attributes);
    expect(line.children).toBe(children);
    expect(line).toEqual(
      createElement(
        "path",
        { id: "a", stroke: "red", pathLength: 1, d: "M0 0 L9 0" },
        [title, animate],
      ),
    );
  });

  test("moves the outline out of style", () => {
    const rect = createElement("rect", {
      width: 1,
      style: "width:4px;fill:red;height:2px;d:path('M0 0h1')",
    });
    expect(replaced(rect).attributes).toEqual({
      style: "fill:red;",
      d: "M0 0 L4 0 L4 2 L0 2 Z",
    });
    const circle = createElement("circle", { style: "r:0" });
    expect(replaced(circle).attributes).toEqual({ d: "" });
  });

  test("leaves a path as it is", () => {
    const path = createElement("path", { d: "m0 0h1", width: 5 });
    expect(replaced(path)).toEqual(
      createElement("path", { d: "m0 0h1", width: 5 }),
    );
  });

  test.each([
    createElement("g", { width: 1 }),
    createElement("svg:rect", { width: 1, height: 1 }),
    createElement("rect", { width: "50%", height: 1 }),
    createElement("circle", { r: "x" }),
    createElement("polygon", { points: "1 2 3" }),
    createElement("circle", { r: 1 }, [
      createElement("animate", { attributeName: "r", to: 5 }),
    ]),
    createElement("rect", { width: 1, height: 1 }, [
      createElement("svg:set", { attributeName: " width ", to: 5 }),
    ]),
  ])("changes nothing of %j", (element) => {
    const before = structuredClone(element);
    expect(replaceShapeWithPath(element)).toBe(false);
    expect(element).toEqual(before);
  });
});

describe("canReplaceShapeWithPath", () => {
  test.each([
    createElement("path"),
    createElement("circle", { r: 8 }),
    createElement("rect"),
    createElement("circle", { r: "50%" }),
    createElement("circle", { r: 8 }, [
      createElement("animate", { attributeName: "r" }),
    ]),
    createElement("circle", { r: 8 }, [
      createElement("animate", { attributeName: "fill" }),
    ]),
    createElement("g"),
    createElement("svg:rect"),
    createElement("path", { d: "M1" }),
    createElement("rect", { x: 1e308, width: 1e308, height: 1 }),
    createElement("rect", { y: 1e308, width: 1, height: 1e308, rx: 1 }),
    createElement("circle", { cx: 1e308, r: 1e308 }),
    createElement("ellipse", { cy: -1e308, rx: 1, ry: 1e308 }),
  ])("tells what replaceShapeWithPath returns for %j", (element) => {
    const before = structuredClone(element);
    const can = canReplaceShapeWithPath(element);
    expect(element).toEqual(before);
    expect(can).toBe(replaceShapeWithPath(element));
    if (!can) expect(element).toEqual(before);
  });
});
