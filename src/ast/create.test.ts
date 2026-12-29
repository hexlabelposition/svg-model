import { describe, expect, test } from "vitest";
import { createElement } from "./create";
import type { SvgNode } from "./types";

describe("createElement", () => {
  test("creates an element without attributes and children", () => {
    expect(createElement("g")).toEqual({
      type: "element",
      name: "g",
      attributes: {},
      children: [],
    });
  });

  test("writes numbers as strings and keeps the order", () => {
    const { attributes } = createElement("rect", {
      y: -0.5,
      x: 0,
      width: 1e-7,
      fill: "red",
    });
    expect(Object.entries(attributes)).toEqual([
      ["y", "-0.5"],
      ["x", "0"],
      ["width", "1e-7"],
      ["fill", "red"],
    ]);
  });

  test("makes text nodes of strings and keeps other nodes", () => {
    const child = createElement("tspan");
    const { children } = createElement("text", {}, ["a < b", child, ""]);
    expect(children).toEqual([
      { type: "text", value: "a < b" },
      child,
      { type: "text", value: "" },
    ]);
    expect(children[1]).toBe(child);
  });

  test("does not share what it is given", () => {
    const attributes = { fill: "red" };
    const children: SvgNode[] = [];
    const a = createElement("a", attributes, children);
    a.attributes.fill = "blue";
    a.children.push(createElement("b"));
    expect(attributes).toEqual({ fill: "red" });
    expect(children).toEqual([]);
    expect(createElement("a").children).not.toBe(createElement("a").children);
  });

  test.each([NaN, Infinity, -Infinity])("throws for the number %d", (r) => {
    expect(() => createElement("circle", { r })).toThrow(TypeError);
  });
});
