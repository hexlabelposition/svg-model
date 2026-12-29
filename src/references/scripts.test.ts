import { describe, expect, test } from "vitest";
import { createElement as element, type SvgDocument } from "../ast";
import { hasScripts } from "./scripts";

describe("hasScripts", () => {
  test.each([
    element("script"),
    element("svg:script"),
    element("SCRIPT"),
    element("path", { onclick: "go()" }),
    element("path", { onLoad: "" }),
    element("a", { href: "javascript:go()" }),
    element("a", { "xlink:href": " \u0001JavaScript:go()" }),
    element("a", { href: "java\nscr\tipt:go()" }),
    element("animate", {
      attributeName: "href",
      values: "#a; javascript:go()",
    }),
    element("set", { attributeName: "href", to: "javascript:go()" }),
    element("set", { attributeName: "xlink:href", to: "javascript:go()" }),
    element("iframe", { src: "javascript:go()" }),
    element("button", { formAction: "javascript:go()" }),
  ])("finds the code in %j", (node) => {
    expect(hasScripts(node)).toBe(true);
    const document: SvgDocument = {
      type: "document",
      children: [element("svg", {}, [element("g", {}, [node])])],
    };
    expect(hasScripts(document)).toBe(true);
  });

  test.each([
    element("svg"),
    element("path", { d: "M0 0h9", style: "fill:red;stroke:blue" }),
    element("a", { href: "https://example.com/javascript:a" }),
    element("text", { "font-family": "a" }, ["<script> onclick"]),
    element("path", { "data-on": "1" }),
    element("path", { "data-note": "javascript:example" }),
    element("path", { "aria-label": "a; javascript: b" }),
    element("a", { href: "a;javascript:go()" }),
    element("animate", { attributeName: "class", to: "javascript:a" }),
  ])("finds none in %j", (node) => {
    expect(hasScripts(node)).toBe(false);
  });
});
