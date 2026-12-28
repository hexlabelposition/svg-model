import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement, SvgNode, SvgText } from "../ast";
import { removeFormattingWhitespace } from "./whitespace";

function element(
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement {
  return { type: "element", name, attributes, children };
}

const text = (value: string): SvgText => ({ type: "text", value });
const indent = text("\n  ");

/** Runs the pass on an element and returns it. */
function trimmed(root: SvgElement): SvgElement {
  removeFormattingWhitespace(root);
  return root;
}

describe("removeFormattingWhitespace", () => {
  test("removes whitespace between elements at every level", () => {
    const root = element("svg", {}, [
      indent,
      element("g", {}, [text("\n\t\t"), element("path"), text("\r\n ")]),
      text("\n"),
    ]);
    expect(trimmed(root)).toEqual(
      element("svg", {}, [element("g", {}, [element("path")])]),
    );
  });

  test("removes whitespace around the root element", () => {
    const document: SvgDocument = {
      type: "document",
      children: [
        { type: "comment", value: " a " },
        text("\n"),
        element("svg", {}, [text(" ")]),
        text("\n"),
      ],
    };
    removeFormattingWhitespace(document);
    expect(document.children).toEqual([
      { type: "comment", value: " a " },
      element("svg"),
    ]);
  });

  test.each([
    "text",
    "tspan",
    "textPath",
    "style",
    "script",
    "title",
    "desc",
    "metadata",
    "foreignObject",
  ])("keeps whitespace in <%s> and below it", (name) => {
    const inner = element("g", {}, [indent, element("rect"), text(" ")]);
    const container = element(name, {}, [indent, inner, text(" ")]);
    // A <script> leaves the whole document alone; wrap it so the test still
    // reads its content.
    const root = trimmed(element("svg", {}, [indent, container]));
    if (name === "script") {
      expect(root.children).toHaveLength(2);
    } else {
      expect(root.children).toEqual([container]);
    }
    expect(container.children).toEqual([indent, inner, text(" ")]);
    expect(inner.children).toHaveLength(3);
  });

  test("keeps a space between inline elements in <text>", () => {
    const words = element("text", {}, [
      element("a", {}, [
        element("tspan", {}, [text("a")]),
        text(" "),
        element("tspan", {}, [text("b")]),
      ]),
    ]);
    const before = structuredClone(words);
    trimmed(element("svg", {}, [words]));
    expect(words).toEqual(before);
  });

  test('keeps whitespace under xml:space="preserve"', () => {
    const g = element("g", { "xml:space": "preserve" }, [
      indent,
      element("g", {}, [indent, element("rect")]),
    ]);
    const before = structuredClone(g);
    trimmed(element("svg", {}, [g]));
    expect(g).toEqual(before);
  });

  test("keeps whitespace next to other text and CDATA", () => {
    const mixed = element("g", {}, [text("a"), indent, element("rect")]);
    const cdata = element("g", {}, [
      { type: "cdata", value: "x" },
      indent,
      element("rect"),
    ]);
    trimmed(element("svg", {}, [mixed, cdata]));
    expect(mixed.children).toHaveLength(3);
    expect(cdata.children).toHaveLength(3);
  });

  test("keeps whitespace in prefixed elements", () => {
    const editor = element("sodipodi:namedview", {}, [
      indent,
      element("inkscape:grid"),
    ]);
    const root = trimmed(element("svg", {}, [indent, editor]));
    expect(root.children).toEqual([editor]);
    expect(editor.children).toHaveLength(2);
  });

  test("keeps non-breaking spaces", () => {
    const root = trimmed(element("svg", {}, [text("\u00A0"), element("g")]));
    expect(root.children).toHaveLength(2);
  });

  test.each([
    ["a script", element("script")],
    ["a prefixed script", element("svg:script")],
    ["an event handler", element("g", { onclick: "f()" })],
  ])("leaves a document with %s alone", (_name, node) => {
    const root = element("svg", {}, [indent, node, text("\n")]);
    expect(trimmed(root).children).toHaveLength(3);
  });

  test.each([":empty", ":blank", "@import url(a.css)"])(
    "keeps the only whitespace of an element when a style sheet has %s",
    (rule) => {
      const g = element("g", {}, [text(" ")]);
      const root = element("svg", {}, [
        indent,
        element("style", {}, [text(`${rule} {}`)]),
        g,
      ]);
      trimmed(root);
      expect(g.children).toEqual([text(" ")]);
      expect(root.children).toHaveLength(2);
    },
  );

  test("keeps the only whitespace of an element with a prefixed style", () => {
    const g = element("g", {}, [text(" ")]);
    trimmed(
      element("svg", {}, [element("svg:style", {}, [text(":empty {}")]), g]),
    );
    expect(g.children).toEqual([text(" ")]);
  });

  test("keeps the only whitespace of an element with xml-stylesheet", () => {
    const g = element("g", {}, [text(" ")]);
    const document: SvgDocument = {
      type: "document",
      children: [
        { type: "instruction", target: "xml-stylesheet", value: 'href="a"' },
        element("svg", {}, [indent, g]),
      ],
    };
    removeFormattingWhitespace(document);
    expect(g.children).toEqual([text(" ")]);
  });

  test("empties elements with only whitespace otherwise", () => {
    expect(
      trimmed(element("svg", {}, [element("g", {}, [text(" ")])])),
    ).toEqual(element("svg", {}, [element("g")]));
  });
});
