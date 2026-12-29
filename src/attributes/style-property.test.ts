import { describe, expect, test } from "vitest";
import type { SvgElement } from "../ast";
import {
  getStyleProperty,
  hasStyleProperty,
  readProperty,
  removeStyleProperty,
  setStyleProperty,
} from "./style-property";

function path(style?: string): SvgElement {
  return {
    type: "element",
    name: "path",
    attributes: style === undefined ? {} : { style },
    children: [],
  };
}

test.each([
  [{ style: "fill: red ! important", fill: "blue" }, "red", true],
  [{ style: "stroke: red", fill: " blue " }, " blue ", false],
  [{ fill: "none !important" }, "none !important", false],
])("readProperty reads fill in %j", (attributes, text, inStyle) => {
  expect(readProperty({ ...path(), attributes }, "fill")).toEqual({
    text,
    inStyle,
  });
});

test("readProperty returns undefined for a property that is not set", () => {
  expect(readProperty(path("stroke: red"), "fill")).toBeUndefined();
});

describe("getStyleProperty", () => {
  test("returns the value of the last declaration", () => {
    const element = path("fill: red; stroke: blue !important; fill: green");
    expect(getStyleProperty(element, "fill")).toBe("green");
    expect(getStyleProperty(element, "stroke")).toBe("blue !important");
  });

  test("lets an !important declaration win over later ones", () => {
    const element = path(
      "fill: red !important; fill: green; stroke: blue ! IMPORTANT; stroke: red !important",
    );
    expect(getStyleProperty(element, "fill")).toBe("red !important");
    expect(getStyleProperty(element, "stroke")).toBe("red !important");
  });

  test("compares names ASCII case-insensitively, except custom properties", () => {
    const element = path("Fill: red; --Color: blue");
    expect(getStyleProperty(element, "FILL")).toBe("red");
    expect(getStyleProperty(element, "--Color")).toBe("blue");
    expect(getStyleProperty(element, "--color")).toBeUndefined();
  });

  test("returns undefined without the property or the attribute", () => {
    expect(getStyleProperty(path("fill: red"), "stroke")).toBeUndefined();
    expect(getStyleProperty(path(), "fill")).toBeUndefined();
  });

  test("does not read presentation attributes", () => {
    const element = path();
    element.attributes.fill = "red";
    expect(getStyleProperty(element, "fill")).toBeUndefined();
  });
});

describe("setStyleProperty", () => {
  test.each([
    ["fill:red;stroke:blue", "fill:green;stroke:blue"],
    [
      "stroke: blue; /* c */ fill : red ; /* d */",
      "stroke: blue; /* c */ fill : green ; /* d */",
    ],
    ["FILL: red", "FILL: green"],
  ])("replaces the value in %j", (style, expected) => {
    const element = path(style);
    setStyleProperty(element, "fill", "green");
    expect(element.attributes.style).toBe(expected);
  });

  test("replaces the last declaration and removes earlier ones", () => {
    const element = path("fill: red; stroke: blue; fill: url(#a) red");
    setStyleProperty(element, "fill", "green");
    expect(element.attributes.style).toBe("stroke: blue; fill: green");
  });

  test.each([
    [undefined, "opacity: 0.5"],
    ["", "opacity: 0.5"],
    ["  ", "opacity: 0.5"],
    ["fill:red", "fill:red; opacity: 0.5"],
    ["fill: red;", "fill: red; opacity: 0.5"],
    ["fill: red;  ", "fill: red; opacity: 0.5"],
  ])("appends to %j", (style, expected) => {
    const element = path(style);
    setStyleProperty(element, "opacity", " 0.5 ");
    expect(element.attributes.style).toBe(expected);
  });

  test.each([
    ["", "empty value"],
    ["red; stroke: blue", "';' in the value"],
    ["'red", "unterminated string"],
  ])("rejects %j (%s) without changing the element", (value) => {
    const element = path("fill: red");
    expect(() => {
      setStyleProperty(element, "fill", value);
    }).toThrow(TypeError);
    expect(element.attributes.style).toBe("fill: red");
  });
});

describe("removeStyleProperty", () => {
  test.each([
    ["fill: red; stroke: blue", "stroke: blue"],
    ["stroke: blue; fill: red", "stroke: blue;"],
    ["stroke: blue; fill: red; opacity: 1", "stroke: blue; opacity: 1"],
    ["fill: red; stroke: blue; FILL: green;", "stroke: blue;"],
    ["/* a */ fill: red; stroke: blue", "/* a */ stroke: blue"],
  ])("removes the property from %j", (style, expected) => {
    const element = path(style);
    removeStyleProperty(element, "fill");
    expect(element.attributes.style).toBe(expected);
  });

  test("removes the attribute when no declaration is left", () => {
    const element = path("fill: red; /* note */ ;");
    removeStyleProperty(element, "fill");
    expect(element.attributes).toEqual({});
  });

  test("leaves the attribute as it is without the property", () => {
    const element = path("stroke:blue ;");
    removeStyleProperty(element, "fill");
    expect(element.attributes.style).toBe("stroke:blue ;");

    const empty = path("");
    removeStyleProperty(empty, "fill");
    expect(empty.attributes).toEqual({ style: "" });
  });
});

describe("hasStyleProperty", () => {
  test.each([
    ["fill: red", "fill", true],
    ["FILL: red", "fill", true],
    ["fill: none", "fill", true],
    ["--a: 1", "--a", true],
    ["--a: 1", "--A", false],
    ["fill:", "fill", false],
    ["stroke: fill", "fill", false],
    ["", "fill", false],
  ])("%j sets %s: %j", (style, name, expected) => {
    const attributes = { fill: "red", style };
    expect(
      hasStyleProperty(
        { type: "element", name: "path", attributes, children: [] },
        name,
      ),
    ).toBe(expected);
  });

  test("does not count an attribute", () => {
    const attributes = { fill: "red" };
    expect(
      hasStyleProperty(
        { type: "element", name: "path", attributes, children: [] },
        "fill",
      ),
    ).toBe(false);
  });
});
