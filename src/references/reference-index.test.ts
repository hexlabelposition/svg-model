import { describe, expect, test } from "vitest";
import type { SvgElement, SvgNode } from "../ast";
import { findReferences } from "./find";
import { indexReferences } from "./reference-index";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement => ({ type: "element", name, attributes, children });

const style = (value: string) =>
  element("style", {}, [{ type: "text", value }]);

describe("indexReferences", () => {
  test("lists ids and references in document order", () => {
    const gradient = element("linearGradient", { id: "a", href: "#b" });
    const path = element("path", { fill: "url(#a)", mask: "url(#m)" });
    const sheet = style("#a{}");
    const svg = element("svg", { id: "root" }, [gradient, path, sheet]);
    const index = indexReferences(svg);
    expect(index).toStrictEqual({
      targets: new Map([
        ["root", [svg]],
        ["a", [gradient]],
      ]),
      references: new Map([
        ["b", [{ element: gradient, attribute: "href" }]],
        ["a", [{ element: path, attribute: "fill" }, { element: sheet }]],
        ["m", [{ element: path, attribute: "mask" }]],
      ]),
      complete: true,
    });
    // The nodes of the tree, not copies.
    expect(index.targets.get("a")?.[0]).toBe(gradient);
  });

  test("lists every element with a repeated id, and no empty id", () => {
    const [a, b] = [element("g", { id: "x" }), element("g", { id: "x" })];
    const svg = element("svg", {}, [a, element("g", { id: "" }), b]);
    expect(indexReferences(svg).targets).toStrictEqual(
      new Map([["x", [a, b]]]),
    );
  });

  test("agrees with findReferences for each id", () => {
    const svg = element("svg", { "aria-labelledby": "a b a" }, [
      element("g", { id: "a", style: "fill:url(#b);stroke:url(#b)" }),
      element("g", { id: "b" }),
      element("g", { id: "a b" }),
      element("g", { id: "a%20b" }),
      element("g", { id: "c.d" }),
      element("g", { id: "constructor" }),
      element("use", { "xlink:href": "#a%20b" }),
      element("use", { href: "#constructor" }),
      element("animate", {
        attributeName: "href",
        values: "#a;#b;#a",
        begin: "a.click;c\\.d.end",
      }),
      style("#a,#b{fill:url(#a)}#c\\.d{}"),
    ]);
    const { targets, references } = indexReferences(svg);
    expect(targets.size).toBe(6);
    for (const id of targets.keys()) {
      expect(references.get(id)).toStrictEqual(
        findReferences(svg, id).references,
      );
    }
  });

  test.each<[string, Record<string, string>]>([
    ["a b", { href: "#a%20b" }],
    ["a.b", { fill: "url(#a\\.b)" }],
    ["a.b", { begin: "a\\.b.click" }],
  ])("lists the missing id %j once for %j", (id, attributes) => {
    const svg = element("svg", attributes);
    expect([...indexReferences(svg).references.keys()]).toEqual([id]);
  });

  test("is not complete with a <script>, but lists what it can read", () => {
    const use = element("use", { href: "#a" });
    const svg = element("svg", {}, [element("script"), use]);
    expect(indexReferences(svg)).toStrictEqual({
      targets: new Map(),
      references: new Map([["a", [{ element: use, attribute: "href" }]]]),
      complete: false,
    });
  });
});
