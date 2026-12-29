import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { prefixClasses } from "./classes";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement => ({ type: "element", name, attributes, children });

const style = (value: string) =>
  element("style", {}, [{ type: "cdata", value }]);

/** Prefixes an <svg> with these children and returns them. */
function prefix(...children: SvgNode[]): SvgNode[] {
  const svg = element("svg", {}, children);
  expect(prefixClasses(svg, "x_")).toBe(true);
  return svg.children;
}

describe("prefixClasses", () => {
  test.each<[string, string]>([
    [".a{fill:red}", ".x_a{fill:red}"],
    ["g.a.b > .c:not(.d, #e){}", "g.x_a.x_b > .x_c:not(.x_d, #e){}"],
    [".\\31 a, .é, .-b, .a\\.b {}", ".x_\\31 a, .x_é, .x_-b, .x_a\\.b {}"],
    [
      "@media (width > 1.5px){.a{r:.5px}}",
      "@media (width > 1.5px){.x_a{r:.5px}}",
    ],
    ["@scope (.a) to (.b){.c{}}", "@scope (.x_a) to (.x_b){.x_c{}}"],
    ["@layer a.b{.c{}}", "@layer a.b{.x_c{}}"],
    ["@layer a.b;.c{}", "@layer a.b;.x_c{}"],
    [
      ".a{fill:red;& .b{r:1}.c &{r:2}}",
      ".x_a{fill:red;& .x_b{r:1}.x_c &{r:2}}",
    ],
    ["/* .a{} */ .b{d:url(a.b)}", "/* .a{} */ .x_b{d:url(a.b)}"],
    [".a{content:'.b{'}", ".x_a{content:'.b{'}"],
    ["<!-- .a{} -->", "<!-- .x_a{} -->"],
    ["[class] .a, [d='.b'] {}", "[class] .x_a, [d='.b'] {}"],
    ["path, #a, * {fill: #abc}", "path, #a, * {fill: #abc}"],
  ])("changes the selectors of %j", (sheet, expected) => {
    expect(prefix(style(sheet))).toEqual([style(expected)]);
  });

  test.each<[string, string]>([
    ["animation:a 1s", "animation:x_a 1s"],
    ["animation: 1.5s ease a, b, c 2s", "animation: 1.5s ease x_a, x_b, c 2s"],
    [
      "animation:cubic-bezier(.1,0,1,1) 1s a!important",
      "animation:cubic-bezier(.1,0,1,1) 1s x_a!important",
    ],
    ["animation:'a' 1s steps(2, end)", "animation:'x_a' 1s steps(2, end)"],
    ["-webkit-animation-name : a", "-webkit-animation-name : x_a"],
    ["ANIMATION-NAME:a;fill:a", "ANIMATION-NAME:x_a;fill:a"],
    ["animation-name:A", "animation-name:A"],
    [
      "fill:var(--a);animation-delay:var(--a)",
      "fill:var(--a);animation-delay:var(--a)",
    ],
  ])("changes the animation names of %j", (value, expected) => {
    const rules = (name: string) =>
      `@keyframes ${name}a{50.5%{r:1}}@-webkit-keyframes "${name}b"{to{r:1}}`;
    expect(
      prefix(style(`${rules("")}g{${value}}`), element("g", { style: value })),
    ).toEqual([
      style(`${rules("x_")}g{${expected}}`),
      element("g", { style: expected }),
    ]);
  });

  test("changes only the classes that a style sheet selects", () => {
    expect(
      prefix(
        style(".a{} .a\\.b{}"),
        element("g", { class: " a icon\ta.b A " }),
        element("g", { class: "icon", id: "a", "data-class": "a" }),
      ),
    ).toEqual([
      style(".x_a{} .x_a\\.b{}"),
      element("g", { class: " x_a icon\tx_a.b A " }),
      element("g", { class: "icon", id: "a", "data-class": "a" }),
    ]);
  });

  test("changes the classes an animation sets", () => {
    const set = { attributeName: "class", to: "a c" };
    const animate = { attributeName: "class", values: "a;b c; a" };
    const other = { attributeName: "id", to: "a" };
    expect(
      prefix(
        style(".a{}.b{}"),
        element("set", set),
        element("animate", animate),
        element("set", other),
      ),
    ).toEqual([
      style(".x_a{}.x_b{}"),
      element("set", { ...set, to: "x_a c" }),
      element("animate", { ...animate, values: "x_a;x_b c; x_a" }),
      element("set", other),
    ]);
  });

  test("reads a style sheet split over nodes", () => {
    const [sheet] = prefix(
      element("style", {}, [
        { type: "text", value: ".a" },
        { type: "cdata", value: ".b{}" },
      ]),
    );
    expect(sheet).toEqual(
      element("style", {}, [
        { type: "text", value: ".x_a" },
        { type: "cdata", value: ".x_b{}" },
      ]),
    );
  });

  test.each<[string, SvgNode[]]>([
    ["a <script>", [element("script")]],
    ["an event handler", [element("g", { onclick: "go()" })]],
    ["an imported style sheet", [style("@import 'a.css';")]],
    ["a selector that compares classes", [style("[class^='a'] {}")]],
    ["a selector that compares styles", [style("[style*='a'] {}")]],
    [
      "a variable that may name an animation",
      [style("@keyframes a{}g{animation:var(--a) 1s}")],
    ],
    [
      "a variable in a style attribute",
      [style("@keyframes a{}"), element("g", { style: "animation:var(--a)" })],
    ],
    ["an animation named like a keyword", [style("@keyframes ease{}")]],
  ])("changes nothing with %s", (_, nodes) => {
    const svg = element("svg", { class: "a" }, [style(".a{}"), ...nodes]);
    const before = structuredClone(svg);
    expect(prefixClasses(svg, "x_")).toBe(false);
    expect(svg).toEqual(before);
  });

  test.each<SvgNode>([
    element("path", { class: "b x_a" }),
    element("set", { attributeName: "class", to: "x_a" }),
    element("path", { style: "animation: x_k 1s" }),
  ])("changes nothing when a name outside would be a new one: %j", (node) => {
    const svg = element("svg", { class: "a" }, [
      style(".a{}@keyframes k{}"),
      node,
    ]);
    const before = structuredClone(svg);
    expect(prefixClasses(svg, "x_")).toBe(false);
    expect(svg).toEqual(before);
    expect(prefixClasses(svg, "y_")).toBe(true);
    expect(svg.attributes.class).toBe("y_a");
    expect(svg.children[1]).toEqual(node);
  });

  test("changes nothing with a linked style sheet", () => {
    const document: SvgDocument = {
      type: "document",
      children: [
        { type: "instruction", target: "xml-stylesheet", value: "" },
        element("svg", { class: "a" }, [style(".a{}")]),
      ],
    };
    const before = structuredClone(document);
    expect(prefixClasses(document, "x_")).toBe(false);
    expect(document).toEqual(before);
  });

  test("allows a variable without @keyframes", () => {
    const sheet = style("g{animation:var(--a)}");
    expect(prefix(sheet)).toEqual([style("g{animation:var(--a)}")]);
  });

  test("throws for a prefix that is not valid", () => {
    expect(() => prefixClasses(element("svg"), "1a")).toThrow(TypeError);
  });
});

// A browser matches the same elements by the new names. The globals are typed
// here, because the library and its tests have no DOM types.
interface Dom {
  textContent: string;
  append(...nodes: Dom[]): void;
  remove(): void;
  setAttribute(name: string, value: string): void;
}
const { document, CSS, getComputedStyle } = globalThis as {
  document?: {
    createElementNS(namespace: string, name: string): Dom;
    body: Dom;
  };
  CSS?: { escape(text: string): string };
  getComputedStyle?: (node: Dom) => {
    animationName: string;
    strokeWidth: string;
  };
};

describe.skipIf(document === undefined)("prefixClasses in a browser", () => {
  test("keeps the styles and animations of an element", async () => {
    if (!document || !CSS || !getComputedStyle) return;
    const { body } = document;
    const create = (name: string) =>
      document.createElementNS("http://www.w3.org/2000/svg", name);
    await fc.assert(
      fc.property(
        fc.string({ unit: "grapheme", minLength: 1, maxLength: 6 }),
        (name) => {
          // CSS and XML have no NUL, and a class has no whitespace.
          fc.pre(!/[\0\s]/.test(name));
          const escaped = CSS.escape(name);
          const [sheet, g] = prefix(
            style(
              `@keyframes ${escaped}-k{to{opacity:.5}}.${escaped}{stroke-width:7px;animation:1s ${escaped}-k}`,
            ),
            element("g", { class: `icon ${name}` }),
          );
          if (sheet?.type !== "element" || g?.type !== "element") return;
          const [text] = sheet.children;
          const svg = create("svg");
          const styleNode = create("style");
          const group = create("g");
          styleNode.textContent = text && "value" in text ? text.value : "";
          group.setAttribute("class", g.attributes.class ?? "");
          svg.append(styleNode, group);
          body.append(svg);
          try {
            const computed = getComputedStyle(group);
            expect(g.attributes.class).toBe(`icon x_${name}`);
            expect(computed.strokeWidth, styleNode.textContent).toBe("7px");
            expect(computed.animationName).toContain("x_");
          } finally {
            svg.remove();
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
