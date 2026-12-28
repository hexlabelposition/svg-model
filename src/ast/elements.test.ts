import { describe, expect, test } from "vitest";
import { listElements, localName, styleTexts } from "./elements";
import type { SvgElement, SvgNode } from "./types";

const element = (name: string, children: SvgNode[] = []): SvgElement => ({
  type: "element",
  name,
  attributes: {},
  children,
});

describe("listElements", () => {
  const path = element("path");
  const group = element("g", [{ type: "text", value: "a" }, path]);
  const svg = element("svg", [group]);

  test("starts with the element itself", () => {
    expect(listElements(svg)).toEqual([svg, group, path]);
  });

  test("lists the elements of a document", () => {
    const comment = { type: "comment", value: "c" } as const;
    expect(
      listElements({ type: "document", children: [comment, svg] }),
    ).toEqual([svg, group, path]);
  });
});

test.each([
  ["style", "style"],
  ["svg:style", "style"],
])("localName of <%s> is %s", (name, local) => {
  expect(localName(element(name))).toBe(local);
});

test("styleTexts joins the nodes of each sheet, whatever its prefix", () => {
  expect(
    styleTexts([
      element("style", [
        { type: "text", value: "a{" },
        { type: "cdata", value: "}" },
      ]),
      element("path", [{ type: "text", value: "b" }]),
      element("svg:style", [{ type: "text", value: "c{}" }]),
    ]),
  ).toEqual(["a{}", "c{}"]);
});
