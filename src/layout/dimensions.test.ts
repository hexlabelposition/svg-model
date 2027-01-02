import { describe, expect, test } from "vitest";
import {
  createElement as element,
  type SvgDocument,
  type SvgElement,
} from "../ast";
import { removeRootDimensions } from "./dimensions";

/** Returns the attributes of the root afterwards, or `false`. */
function remove(
  attributes: Record<string, string>,
  ...children: SvgElement[]
): Record<string, string> | false {
  const root = element("svg", attributes, children);
  const document: SvgDocument = { type: "document", children: [root] };
  const before = JSON.stringify(document);
  if (!removeRootDimensions(document)) {
    expect(JSON.stringify(document)).toBe(before);
    return false;
  }
  const after = JSON.stringify(document);
  expect(removeRootDimensions(document)).toBe(true);
  expect(JSON.stringify(document)).toBe(after);
  return root.attributes;
}
const size = { width: "24", height: "24" };
const viewBox = "0 0 24 24";

describe("removeRootDimensions", () => {
  test.each<[Record<string, string>, string]>([
    [size, viewBox],
    [{ width: "1in", height: "25.4mm" }, "0 0 96 96"],
    [{ width: "10%", height: "9", style: "width:24px" }, "0 0 24 9"],
  ])("makes a viewBox of the size %j", (attributes, expected) => {
    expect(remove(attributes)).toEqual({ viewBox: expected });
  });

  test("keeps a viewBox and the other attributes", () => {
    expect(
      remove({
        width: "100%",
        height: "1em",
        viewBox: "4,4 16 16",
        style: "width: 2em; fill: red; HEIGHT: 9px !important",
        "stroke-width": "2",
      }),
    ).toEqual({
      viewBox: "4,4 16 16",
      style: "fill: red;",
      "stroke-width": "2",
    });
    expect(remove({ viewBox })).toEqual({ viewBox });
  });

  test.each<Record<string, string>>([
    {},
    { width: "24" },
    { width: "100%", height: "24" },
    { width: "24", height: "2em" },
    { width: "24", height: "0" },
    { ...size, style: "width: auto" },
    { ...size, viewBox: "0 0 24" },
    { ...size, viewBox: "0 0 0 24" },
    { ...size, viewBox, preserveAspectRatio: "none" },
    { ...size, viewBox, preserveAspectRatio: "xMidYMid slice" },
  ])("changes nothing with %j", (attributes) => {
    expect(remove(attributes)).toBe(false);
  });

  test.each([
    ["svg { width: 9px }", false],
    [".a { HEIGHT : 9px }", false],
    ["@import 'a.css';", false],
    [".a { stroke-width: 2; line-height: 1 }", { viewBox }],
  ])("with the style sheet %j gives %j", (text, expected) => {
    expect(remove(size, element("style", {}, [text]))).toEqual(expected);
  });

  test("changes nothing with a linked style sheet", () => {
    const root = element("svg", size);
    const document: SvgDocument = {
      type: "document",
      children: [
        { type: "instruction", target: "xml-stylesheet", value: "" },
        root,
      ],
    };
    expect(removeRootDimensions(document)).toBe(false);
    expect(root.attributes).toEqual(size);
  });

  test("takes only an <svg> as the root, with any prefix", () => {
    const run = (name: string) =>
      removeRootDimensions({
        type: "document",
        children: [element(name, size)],
      });
    expect(run("svg:svg")).toBe(true);
    expect(run("symbol")).toBe(false);
  });
});
