import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { canAddToSprite, createSprite } from "./sprite";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement => ({ type: "element", name, attributes, children });

const style = (value: string) =>
  element("style", {}, [{ type: "cdata", value }]);

const icon = (
  attributes: Record<string, string>,
  ...children: SvgNode[]
): SvgDocument => ({
  type: "document",
  children: [element("svg", attributes, children)],
});

const xmlns = "http://www.w3.org/2000/svg";
const box = { viewBox: "0 0 24 24" };

/** The symbols of a sprite of these icons. */
function symbols(icons: Record<string, SvgDocument>): SvgNode[] {
  const list = Object.entries(icons).map(([id, document]) => ({
    id,
    document,
  }));
  const before = structuredClone(list);
  const sprite = createSprite(list);
  expect(list).toEqual(before);
  const [root] = sprite.children;
  if (root?.type !== "element") throw new Error("No root");
  expect(root).toMatchObject({ name: "svg", attributes: { xmlns } });
  return root.children;
}

const gradient = (id: string) => [
  element("linearGradient", { id }),
  element("path", { fill: `url(#${id})` }),
];

describe("createSprite", () => {
  test("moves the attributes of the root, but not its size", () => {
    const path = element("path", { d: "M3 9h18" });
    const root = {
      xmlns,
      "xmlns:xlink": "http://www.w3.org/1999/xlink",
      id: "Layer_1",
      x: "0px",
      width: "24",
      height: "24",
      version: "1.1",
      ...box,
      fill: "none",
      class: "icon",
      style: "width:1em;color:red;height:1em",
    };
    expect(symbols({ home: icon(root, path) })).toEqual([
      element(
        "symbol",
        {
          id: "home",
          "xmlns:xlink": "http://www.w3.org/1999/xlink",
          ...box,
          fill: "none",
          class: "icon",
          style: "color:red;",
        },
        [path],
      ),
    ]);
  });

  test.each<[Record<string, string>, string | undefined]>([
    [{ width: "24", height: "1in" }, "0 0 24 96"],
    [{ style: "width:10px;height:20px" }, "0 0 10 20"],
    [{ width: "100%", height: "24" }, undefined],
    [{ width: "24" }, undefined],
    [{ width: "0", height: "24" }, undefined],
  ])("gives a root with %j the viewBox %j", (attributes, viewBox) => {
    const [symbol] = symbols({ a: icon(attributes) });
    expect(symbol).toMatchObject({ name: "symbol" });
    expect(symbol?.type === "element" && symbol.attributes.viewBox).toBe(
      viewBox,
    );
  });

  test("keeps the ids, classes and animations of icons apart", () => {
    const one = () =>
      icon(
        box,
        style("@keyframes k{to{r:1}}.a{fill:red;animation:k 1s}"),
        element("g", { class: "a" }, gradient("g")),
      );
    const expected = (id: string) =>
      element("symbol", { id, ...box }, [
        style(
          `@keyframes ${id}_k{to{r:1}}.${id}_a{fill:red;animation:${id}_k 1s}`,
        ),
        element("g", { class: `${id}_a` }, gradient(`${id}_g`)),
      ]);
    expect(symbols({ x: one(), y: one() })).toEqual([
      expected("x"),
      expected("y"),
    ]);
  });

  test("keeps the id of a root that something refers to", () => {
    const set = element("set", { begin: "r.click" });
    expect(symbols({ "a-b": icon({ id: "r" }, set) })).toEqual([
      element("symbol", { id: "a-b" }, [
        element("g", { id: "a_b_r" }, [
          element("set", { begin: "a_b_r.click" }),
        ]),
      ]),
    ]);
  });

  test("gives different ids for any ids of icons", () => {
    const names = [
      "a",
      "a_b",
      "a-b",
      "a_",
      "a__b",
      "0",
      "_0",
      "-a",
      "a_1",
      "a_1_b",
      "a_b_1_b",
      "a_b_1",
    ];
    const inner = ["b", "_b", "b_1_b", "1_b", "_", "a", "b_b"];
    const all = symbols(
      Object.fromEntries(
        names.map((name) => [
          name,
          icon(box, ...inner.map((id) => element("g", { id }))),
        ]),
      ),
    ).flatMap((symbol) =>
      symbol.type === "element" ? [symbol, ...symbol.children] : [],
    );
    const ids = all.map((node) =>
      node.type === "element" ? node.attributes.id : "",
    );
    expect(ids).toHaveLength(names.length * (inner.length + 1));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("keeps names that are not in the icon from meeting those of others", () => {
    const styled = icon(
      box,
      style("@keyframes k{to{r:1}}.x{animation:k 1s}"),
      element("path", { id: "g", class: "x" }),
    );
    const outside = icon(
      { class: "a_x" },
      style(".own{animation:a_k 1s ease}"),
      element("path", { class: "own a_x page" }),
      element("use", { href: "#a_g" }),
      element("path", { fill: "url(#a_1_g)" }),
    );
    const expected = [
      element("symbol", { id: "a", ...box }, [
        style("@keyframes a_2_k{to{r:1}}.a_2_x{animation:a_2_k 1s}"),
        element("path", { id: "a_2_g", class: "a_2_x" }),
      ]),
      element("symbol", { id: "b", class: "a_x" }, [
        style(".b_own{animation:a_k 1s ease}"),
        element("path", { class: "b_own a_x page" }),
        element("use", { href: "#a_g" }),
        element("path", { fill: "url(#a_1_g)" }),
      ]),
    ];
    expect(symbols({ a: styled, b: outside })).toEqual(expected);
    expect(symbols({ b: outside, a: styled })).toEqual(expected.reverse());
  });

  test("keeps a class without a rule from meeting one of its own icon", () => {
    const one = icon(
      {},
      style(".x{fill:red}"),
      element("path", { class: "x a_x" }),
    );
    expect(canAddToSprite(one)).toBe(true);
    expect(symbols({ a: one })).toEqual([
      element("symbol", { id: "a" }, [
        style(".a_1_x{fill:red}"),
        element("path", { class: "a_1_x a_x" }),
      ]),
    ]);
  });

  test.each([element("use", { href: "#a" }), style("#a{fill:red}")])(
    "throws for a reference to another icon: %j",
    (node) => {
      const icons = [
        { id: "a", document: icon(box) },
        { id: "b", document: icon(box, node) },
      ];
      expect(() => createSprite(icons)).toThrow(
        /^The icon "b" cannot be in a sprite: it refers to the id "a"/,
      );
      // The id is not taken here.
      expect(createSprite(icons.slice(1)).children).toHaveLength(1);
    },
  );

  test("keeps a namespace prefix", () => {
    const document: SvgDocument = {
      type: "document",
      children: [element("svg:svg", { "xmlns:svg": xmlns })],
    };
    expect(symbols({ a: document })).toEqual([
      element("svg:symbol", { id: "a", "xmlns:svg": xmlns }),
    ]);
  });

  test("of no icons is empty", () => {
    expect(symbols({})).toEqual([]);
  });

  test.each([
    ".a{}",
    "#a{} .a path, path.a{}",
    "@media (width > 1px){.a{}}",
    "@keyframes a{0%{r:1}to{r:2}}",
    "@font-face{font-family:a}",
    ".a{fill:red;path{r:1}&:hover{r:2}}",
    ".a:not(path, svg-x){}",
    ".svg #svg{}",
    "/* path{} */",
    "",
  ])("takes the style sheet %j", (sheet) => {
    expect(symbols({ one: icon(box, style(sheet)) })).toHaveLength(1);
  });

  test.each([
    { transform: "scale(2)" },
    { mask: "url(#a)" },
    { style: "filter:blur(1px)" },
  ])("throws for a root with %j", (attributes) => {
    const document = icon(attributes);
    expect(() => createSprite([{ id: "a", document }])).toThrow(/its root has/);
    expect(canAddToSprite(document)).toBe(false);
    expect(symbols({ a: icon({ mask: "none" }) })).toHaveLength(1);
  });

  test.each<[string, SvgNode]>([
    ["path{}", style("path{}")],
    ["*", style("*{}")],
    [".a, path", style(".a, path{}")],
    [":not(.a)", style(":not(.a){}")],
    ["a rule in @media", style("@media print{path{}}")],
    ["a rule after others", style(".a{path{}}@keyframes a{to{}}g{}")],
    ["the root", style("svg .a{}")],
    ["the root as :root", style(":root > .a{}")],
    ["a part of a class", style(".a[class^='a']{}")],
    ["a part of an id", style(".a[id^='a']{}")],
    ["an imported style sheet", style("@import 'a.css';")],
    ["a <script>", element("script")],
    ["an event handler", element("g", { onclick: "go()" })],
  ])("throws for %s", (_, node) => {
    const icons = [
      { id: "fine", document: icon(box) },
      { id: "bad", document: icon(box, node) },
    ];
    const before = structuredClone(icons);
    expect(icons.map(({ document }) => canAddToSprite(document))).toEqual([
      true,
      false,
    ]);
    expect(icons).toEqual(before);
    expect(() => createSprite(icons)).toThrow(
      /^The icon "bad" cannot be in a sprite: /,
    );
  });

  test.each(["", "a b", "é", "a.b", "#a"])("throws for the id %j", (id) => {
    expect(() => createSprite([{ id, document: icon(box) }])).toThrow(
      TypeError,
    );
  });

  test("throws for a repeated id and for another root", () => {
    const one = { id: "a", document: icon(box) };
    expect(() => createSprite([one, one])).toThrow(TypeError);
    const document: SvgDocument = {
      type: "document",
      children: [element("g")],
    };
    expect(() => createSprite([{ id: "a", document }])).toThrow(TypeError);
    expect(canAddToSprite(document)).toBe(false);
  });
});
