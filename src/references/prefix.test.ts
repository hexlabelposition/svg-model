import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { prefixIds } from "./prefix";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement => ({ type: "element", name, attributes, children });

const style = (value: string) =>
  element("style", {}, [{ type: "cdata", value }]);

/** Prefixes an <svg> with elements of the ids and one more element. */
function prefix(ids: string[], node: SvgElement, by = "x_"): SvgNode[] {
  const svg = element("svg", {}, [
    ...ids.map((id) => element("g", { id })),
    node,
  ]);
  expect(prefixIds(svg, by)).toBe(true);
  expect(svg.children.slice(0, -1)).toEqual(
    ids.map((id) => element("g", { id: by + id })),
  );
  return svg.children.slice(-1);
}

describe("prefixIds", () => {
  test.each<[string, string, string]>([
    ["href", "#a", "#x_a"],
    ["xlink:href", "#a%2Eb", "#x_a%2Eb"],
    ["fill", "url( '#a' ) red", "url( '#x_a' ) red"],
    [
      "style",
      "fill:url(#a);mask:url(#c);stroke:url(#a\\.b)",
      "fill:url(#x_a);mask:url(#c);stroke:url(#x_a\\.b)",
    ],
    ["begin", "1.5s;a.click+1s; a\\.b.end", "1.5s;x_a.click+1s; x_a\\.b.end"],
    ["aria-labelledby", "a  c a.b", "x_a  c x_a.b"],
    ["href", "sprite.svg#a", "sprite.svg#a"],
    ["href", "#c", "#c"],
    ["data-id", "a", "a"],
  ])("changes %s=%j to %j", (name, value, expected) => {
    expect(prefix(["a", "a.b"], element("x", { [name]: value }))).toEqual([
      element("x", { [name]: expected }),
    ]);
  });

  test("changes the links an animation sets", () => {
    const set = { attributeName: "href", to: "#a" };
    expect(prefix(["a"], element("set", set))).toEqual([
      element("set", { ...set, to: "#x_a" }),
    ]);
    const animate = { attributeName: "xlink:href", values: "#a; #c;#b" };
    expect(prefix(["a", "b"], element("animate", animate))).toEqual([
      element("animate", { ...animate, values: "#x_a; #c;#x_b" }),
    ]);
  });

  test("changes selectors and url() in a style sheet, not colors", () => {
    expect(
      prefix(
        ["abc", "1a", "é"],
        style("#abc, #\\31 a > #é, #no { fill: #abc; mask: url(#abc) }"),
      ),
    ).toEqual([
      style("#x_abc, #x_\\31 a > #x_é, #no { fill: #abc; mask: url(#x_abc) }"),
    ]);
  });

  test("includes the element passed in and leaves references outside", () => {
    const g = element("g", { id: "a", fill: "url(#b)" }, [
      element("use", { href: "#a" }),
    ]);
    const svg = element("svg", {}, [element("pattern", { id: "b" }), g]);
    expect(prefixIds(g, "x_")).toBe(true);
    expect(svg).toEqual(
      element("svg", {}, [
        element("pattern", { id: "b" }),
        element("g", { id: "x_a", fill: "url(#b)" }, [
          element("use", { href: "#x_a" }),
        ]),
      ]),
    );
  });

  test("adds the prefix again, so different ids stay different", () => {
    expect(prefix(["a", "x_a"], element("use", { href: "#x_a" }))).toEqual([
      element("use", { href: "#x_x_a" }),
    ]);
  });

  test("leaves an empty id", () => {
    const svg = element("svg", { id: "" });
    expect(prefixIds(svg, "x_")).toBe(true);
    expect(svg.attributes.id).toBe("");
  });

  test.each<[string, SvgNode]>([
    ["a <script>", element("script")],
    ["an event handler", element("g", { onclick: "go()" })],
    ["an imported style sheet", style("@import 'a.css';")],
    ["a selector on ids", style("[id^='a'] {}")],
  ])("changes nothing with %s", (_, node) => {
    const svg = element("svg", { id: "a", fill: "url(#a)" }, [node]);
    const before = structuredClone(svg);
    expect(prefixIds(svg, "x_")).toBe(false);
    expect(svg).toEqual(before);
  });

  test.each<SvgNode>([
    element("use", { href: "#x_a" }),
    element("path", { fill: "url(#x_a)" }),
    element("g", { "aria-labelledby": "b x_a" }),
    element("set", { begin: "x_a.click" }),
    style("#x_a { fill: red }"),
  ])("changes nothing when a reference would find a new id: %j", (node) => {
    const svg = element("svg", { id: "a", fill: "url(#a)" }, [node]);
    const before = structuredClone(svg);
    expect(prefixIds(svg, "x_")).toBe(false);
    expect(svg).toEqual(before);
    expect(prefixIds(svg, "y_")).toBe(true);
    expect(svg.attributes).toEqual({ id: "y_a", fill: "url(#y_a)" });
    expect(svg.children).toEqual(before.children);
  });

  test("is not stopped by a text that looks like code", () => {
    const svg = element("svg", { id: "a", "data-note": "javascript:b" });
    expect(prefixIds(svg, "x_")).toBe(true);
    expect(svg.attributes.id).toBe("x_a");
  });

  test("changes nothing with a linked style sheet", () => {
    const document: SvgDocument = {
      type: "document",
      children: [
        { type: "instruction", target: "xml-stylesheet", value: "" },
        element("svg", { id: "a" }),
      ],
    };
    expect(prefixIds(document, "x_")).toBe(false);
    expect(document.children[1]).toEqual(element("svg", { id: "a" }));
  });

  test("takes a hyphen unless an animation waits for an id", () => {
    const use = element("use", { href: "#a" });
    expect(prefix(["a"], use, "x-")).toEqual([
      element("use", { href: "#x-a" }),
    ]);
    const other = element("set", { begin: "b.click" });
    expect(prefix(["a"], other, "x-")).toEqual([other]);
    const svg = element("svg", { id: "a" }, [
      element("set", { begin: "a.click" }),
    ]);
    const before = structuredClone(svg);
    expect(prefixIds(svg, "x-")).toBe(false);
    expect(svg).toEqual(before);
  });

  test.each(["", "1a", "-a", "a b", "a.", "é", "a\n"])(
    "throws for the prefix %j",
    (value) => {
      expect(() => prefixIds(element("svg"), value)).toThrow(TypeError);
    },
  );
});

// A browser finds the same elements by the new ids. The globals are typed
// here, because the library and its tests have no DOM types.
interface Dom {
  innerHTML: string;
  textContent: string;
  append(node: Dom): void;
  remove(): void;
  setAttribute(name: string, value: string): void;
  matches(selector: string): boolean;
}
const { document, CSS } = globalThis as {
  document?: {
    createElementNS(namespace: string, name: string): Dom;
    body: Dom;
  };
  CSS?: { escape(text: string): string };
};

describe.skipIf(document === undefined)("prefixIds in a browser", () => {
  test("gives selectors that match the new ids", async () => {
    if (document === undefined || CSS === undefined) return;
    const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
    await fc.assert(
      fc.property(
        fc.string({ unit: "grapheme", minLength: 1, maxLength: 6 }),
        (id) => {
          // CSS and XML have no NUL, and lone surrogates are not text.
          fc.pre(!id.includes("\0"));
          const sheet = style(`#${CSS.escape(id)} {}`);
          prefix([id], sheet);
          const [node] = sheet.children;
          const selector =
            node && "value" in node ? node.value.slice(0, -3) : "";
          g.setAttribute("id", `x_${id}`);
          expect(g.matches(selector), selector).toBe(true);
        },
      ),
      { numRuns: 500 },
    );
  });
});
