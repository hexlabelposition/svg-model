import { describe, expect, test } from "vitest";
import type { SvgElement, SvgNode } from "../ast";
import { findReferences } from "./find";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement => ({ type: "element", name, attributes, children });

const style = (...values: string[]) =>
  element(
    "style",
    {},
    values.map((value) => ({ type: "cdata", value })),
  );

describe("findReferences", () => {
  test("lists elements and attributes in document order", () => {
    const use = element("use", { "xlink:href": "#a" });
    const path = element("path", { fill: "url(#a)", mask: "url('#a')" });
    const sheet = style("#a{}");
    const set = element("set", { begin: "b.end;a.click" });
    const title = element("g", { "aria-labelledby": "b a" }, [path]);
    const svg = element("svg", {}, [
      element("mask", { id: "a" }),
      use,
      title,
      sheet,
      set,
      element("path", { fill: "url(#b)", "data-id": "a", stroke: "#a" }),
    ]);
    const { references, complete } = findReferences(svg, "a");
    expect(complete).toBe(true);
    expect(references).toStrictEqual([
      { element: use, attribute: "xlink:href" },
      { element: title, attribute: "aria-labelledby" },
      { element: path, attribute: "fill" },
      { element: path, attribute: "mask" },
      { element: sheet },
      { element: set, attribute: "begin" },
    ]);
    // The nodes of the tree, not copies.
    expect(references[0]?.element).toBe(use);
  });

  test("lists an attribute or a <style> once", () => {
    const path = element("path", { style: "fill:url(#a);stroke:url(#a)" });
    const sheets = [style("#a{}", "#a g{fill:url(#a)}"), style("#a{}")];
    const svg = element("svg", {}, [path, ...sheets]);
    expect(findReferences(svg, "a").references).toStrictEqual([
      { element: path, attribute: "style" },
      { element: sheets[0] },
      { element: sheets[1] },
    ]);
  });

  test.each<[string, Record<string, string>]>([
    ["a b", { href: "#a%20b" }],
    ["a%20b", { href: "#a%20b" }],
    ["a.b", { fill: "url(#a\\.b)" }],
  ])("finds the id %j escaped in %j", (id, attributes) => {
    const use = element("use", attributes);
    expect(findReferences(use, id).references).toHaveLength(1);
  });

  test.each(["", "b", "A", "#a"])("finds nothing for %j", (id) => {
    const svg = element("svg", { href: "#a", fill: "url(#)", mask: "" });
    expect(findReferences(svg, id)).toEqual({ references: [], complete: true });
  });

  test("does not follow references", () => {
    const b = element("linearGradient", { id: "b", href: "#a" });
    const svg = element("svg", {}, [b, element("path", { fill: "url(#b)" })]);
    expect(findReferences(svg, "a").references).toEqual([
      { element: b, attribute: "href" },
    ]);
  });

  test.each<[string, SvgNode]>([
    ["a <script>", element("script")],
    ["an event handler", element("g", { onclick: "go()" })],
    ["an imported style sheet", style("@import 'a.css';")],
    ["a selector on ids", style("[id^='a'] {}")],
  ])("is not complete with %s, but lists what it can read", (_, node) => {
    const use = element("use", { href: "#a" });
    const sheet = style("#a{}");
    const svg = element("svg", {}, [use, node, sheet]);
    expect(findReferences(svg, "a")).toEqual({
      references: [{ element: use, attribute: "href" }, { element: sheet }],
      complete: false,
    });
  });

  test("reads the rest of a style sheet that is not complete", () => {
    const sheet = style("@import 'a.css';[id='b'] #c{}#a{}");
    expect(findReferences(sheet, "a").references).toHaveLength(1);
    expect(findReferences(sheet, "c").references).toHaveLength(1);
  });

  test("is not complete with a linked style sheet", () => {
    expect(
      findReferences(
        {
          type: "document",
          children: [
            { type: "instruction", target: "xml-stylesheet", value: "" },
            element("svg"),
          ],
        },
        "a",
      ),
    ).toEqual({ references: [], complete: false });
  });
});
