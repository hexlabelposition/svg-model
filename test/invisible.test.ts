import { describe, expect, test } from "vitest";
import { getRoot, parse, removeInvisibleElements, stringify } from "../src";

const run = (content: string): string => {
  const document = parse(`<svg>${content}</svg>`);
  removeInvisibleElements(document);
  return stringify(document).replace(/^<svg>|<\/svg>$|^<svg\/>$/g, "");
};
const shape = '<path d="M2 2h9v9"/>';
const blank = '<path fill="none" d="M0 0h24v24H0z"/>';

describe("removeInvisibleElements", () => {
  test.each([
    ["no fill and no stroke", blank],
    ["none in style", '<rect width="9" height="9" style="fill: none"/>'],
    ["a relative size", '<rect width="100%" height="100%" fill="none"/>'],
    [
      "a stroke without a width",
      '<path fill="none" stroke="red" stroke-width="0" d="M0 0h9"/>',
    ],
    ["a line without a stroke", '<line x2="9"/>'],
    ["no size", '<rect width="0" height="9"/><path/><circle/>'],
    [
      "display",
      '<g display="none"><text>a</text></g><use href="#a" style="display:none"/>',
    ],
    [
      "visibility",
      '<g visibility="hidden"><path d="M0 0h9v9"/><image href="a.png"/><text>a</text></g>',
    ],
    ["empty containers", '<defs/><g fill="red"><g> </g></g><clipPath id="a"/>'],
    ["an unused id", '<path id="a" fill="none" d="M0 0h9v9"/>'],
    ["an inherited paint", '<g fill="none"><path d="M0 0h9v9"/></g>'],
    [
      "a hidden shape in a clip path that is not used",
      '<g clip-path="none"><path fill="none" d="M0 0h9v9"/></g>',
    ],
  ])("removes %s", (_, content) => {
    expect(run(content + shape)).toBe(shape);
  });

  test("removes the background of an icon", () => {
    const input = parse(
      '<svg fill="none" stroke="red"><path stroke="none" d="M0 0h24v24H0z" fill="none"/><path d="M2 2h9"/></svg>',
    );
    removeInvisibleElements(input);
    expect(stringify(input)).toBe(
      '<svg fill="none" stroke="red"><path d="M2 2h9"/></svg>',
    );
  });

  test.each([
    ["a transparent shape", '<path opacity="0" d="M0 0h9v9"/>'],
    ["a transparent fill", '<path fill="transparent" d="M0 0h9v9"/>'],
    [
      "a visible part of a hidden group",
      `<g visibility="hidden"><path visibility="visible" d="M0 0h9v9"/></g>`,
    ],
    [
      "a visible part of a hidden text",
      '<text visibility="hidden">a<tspan visibility="visible">b</tspan></text>',
    ],
    [
      "a referenced shape",
      `<path id="a" fill="none" d="M0 0h9v9"/><use href="#a" stroke="red"/>`,
    ],
    [
      "the shapes of a group that a <use> may stroke",
      '<g id="a"><path fill="none" d="M0 0h9v9"/></g><use href="#a" stroke="red"/>',
    ],
    [
      "a definition in a hidden group",
      '<g display="none"><mask id="a"/></g><path mask="url(#a)" d="M0 0h9v9"/>',
    ],
    [
      "an animated shape",
      '<path fill="none" d="M0 0h9v9"><set attributeName="fill" to="red"/></path>',
    ],
    [
      "the shapes of an animated group",
      '<g visibility="hidden"><set attributeName="visibility" to="visible"/><path d="M0 0h9v9"/></g>',
    ],
    [
      "an animation of another element",
      `<g display="none"><animate href="#a"/></g><path id="a" d="M0 0h9v9"/>`,
    ],
    ["markers", '<g marker-end="url(#m)"><path fill="none" d="M0 0h9v9"/></g>'],
    [
      "a clickable shape",
      '<rect width="9" height="9" fill="none" pointer-events="all"/>',
    ],
    [
      "a described shape",
      '<path fill="none" d="M0 0h9v9"><title>a</title></path><g aria-label="a"/>',
    ],
    [
      "a filter that draws",
      '<g filter="url(#f)"/><path fill="none" filter="url(#f)" d="M0 0h9v9"/>',
    ],
    [
      "what a clip path is sized by",
      '<g clip-path="url(#c)"><path fill="none" d="M0 0h9v9"/></g>',
    ],
    [
      "what a clip path clips to",
      '<clipPath id="c"><path fill="none" d="M0 0h9v9"/></clipPath>',
    ],
    ["the children of a switch", '<switch><g/><path d="M0 0h9v9"/></switch>'],
    [
      "what a sprite is drawn with",
      '<symbol id="a"><path fill="none" d="M0 0h9v9"/></symbol><defs><g id="b"><path fill="none" d="M0 0h9v9"/></g></defs>',
    ],
    ["an unknown paint", '<path fill="none" stroke="var(--a)" d="M0 0h9v9"/>'],
    ["a license", '<g display="none"><!--! license --></g>'],
    ["a prefixed element", '<svg:g xmlns:svg="http://www.w3.org/2000/svg"/>'],
    ["a title", "<title/><desc/>"],
  ])("keeps %s", (_, content) => {
    expect(run(content)).toBe(content);
  });

  test.each([
    ["path { stroke: red }", '<path fill="none" d="M0 0h9v9"/>'],
    ["path { fill: red }", '<path fill="none" d="M0 0h9v9"/>'],
    ["g { display: block }", '<g display="none"><path d="M0 0h9v9"/></g>'],
    ["rect { width: 5px }", '<rect height="9"/>'],
    ["g { filter: blur(1px) }", "<g/>"],
    ["path:nth-child(3) { opacity: 1 }", '<path display="none"/>'],
    ["g + path { opacity: 1 }", "<g/>"],
    ["@import 'a.css';", '<path display="none"/>'],
  ])("keeps what the style sheet %j may show", (css, content) => {
    const input = `<style>${css}</style>${content}`;
    expect(run(input)).toBe(input);
  });

  test("removes beside a style sheet that does not matter", () => {
    const style = "<style>.a path { opacity: calc(1 + 0); }</style>";
    expect(run(style + blank + shape)).toBe(style + shape);
  });

  test.each([
    ["a prefixed style sheet", "<s:style>path{stroke:red}</s:style>", blank],
    [
      "a prefixed animation",
      "",
      '<path fill="none" d="M0 0h9v9"><s:set attributeName="fill" to="red"/></path>',
    ],
    [
      "a prefixed title",
      "",
      '<path fill="none" d="M0 0h9v9"><s:title>a</s:title></path>',
    ],
    [
      "an effect in a sheet after a comment that is not closed",
      "<style>/* a</style><style>path{filter:url(#f)}</style>",
      blank,
    ],
  ])("keeps a shape with %s", (_, sheets, shape) => {
    const input = parse(
      `<svg xmlns:s="http://www.w3.org/2000/svg">${sheets}${shape}</svg>`,
    );
    const before = stringify(input);
    removeInvisibleElements(input);
    expect(stringify(input)).toBe(before);
  });

  test("leaves a document with a script alone", () => {
    for (const script of ["<script/>", '<path onclick="a()"/>']) {
      expect(run(blank + script)).toBe(blank + script);
    }
  });

  test("removes less from an element, whose ancestors are not known", () => {
    const root = getRoot(parse(`<svg>${blank}<g display="none"/></svg>`));
    removeInvisibleElements(root);
    expect(stringify(root)).toBe(`<svg>${blank}</svg>`);
  });

  test("joins the texts around a removed element", () => {
    const document = parse("<svg> <g/> </svg>");
    removeInvisibleElements(document);
    expect(getRoot(document).children).toHaveLength(1);
  });
});
