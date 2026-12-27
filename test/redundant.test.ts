import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  findAll,
  isElement,
  parse,
  removeRedundantAttributes,
  stringify,
} from "../src";
import { properties, styledContent } from "./documents";

const run = (content: string): string => {
  const document = parse(`<svg>${content}</svg>`);
  removeRedundantAttributes(document);
  return stringify(document).replace(/^<svg>|<\/svg>$/g, "");
};

describe("removeRedundantAttributes", () => {
  test.each([
    [
      "initial values",
      '<path fill="black" opacity="1.0" stroke="none"/>',
      "<path/>",
    ],
    [
      "initial values in style",
      '<path style="fill:red;fill-opacity:1;display:inline;stroke-dasharray:none"/>',
      '<path style="fill:red"/>',
    ],
    [
      "a whole style",
      '<g style="opacity: 1; marker: none"><path/></g>',
      "<g><path/></g>",
    ],
    ["a value set twice", '<path fill="red" style="fill:#000000"/>', "<path/>"],
    [
      "inherited values",
      '<g fill="none" stroke="#123"><path fill="none" stroke="#123" stroke-width="2"/></g>',
      '<g fill="none" stroke="#123"><path stroke-width="2"/></g>',
    ],
    [
      "inherit",
      '<g stroke-linecap="round"><path stroke="red" stroke-linecap="inherit"/></g>',
      '<g stroke-linecap="round"><path stroke="red"/></g>',
    ],
    [
      "what a missing stroke or fill does not need",
      '<path stroke-width="3" stroke-linejoin="round"/><path fill="none" fill-rule="evenodd" stroke="red"/>',
      '<path/><path fill="none" stroke="red"/>',
    ],
    ["clip-rule outside a clip path", '<path clip-rule="evenodd"/>', "<path/>"],
    [
      "default attributes",
      '<rect x="0" y="0px" width="9" height="9"/><mask maskUnits="objectBoundingBox"/>',
      '<rect width="9" height="9"/><mask/>',
    ],
    [
      "obsolete properties",
      '<g enable-background="new 0 0 9 9" style="solid-color:#000;fill:red"><path/></g>',
      '<g style="fill:red"><path/></g>',
    ],
    ["xml:space without text", '<g xml:space="preserve"/>', "<g/>"],
    [
      "properties that are not inherited under a <use>",
      '<path id="a" opacity="1" fill="#000"/><use href="#a" x="0"/>',
      '<path id="a" fill="#000"/><use href="#a"/>',
    ],
    [
      "what the reused element sets for its children",
      '<g id="a" fill="none"><path fill="none"/></g><use href="#a"/>',
      '<g id="a" fill="none"><path/></g><use href="#a"/>',
    ],
    [
      "properties a style sheet does not set",
      '<style>.a{fill:red}</style><path stroke="none" fill="#000"/>',
      '<style>.a{fill:red}</style><path fill="#000"/>',
    ],
    [
      "properties an animation does not set",
      '<path fill="#000" opacity="1"><set attributeName="fill" to="red"/></path>',
      '<path fill="#000"><set attributeName="fill" to="red"/></path>',
    ],
  ])("removes %s", (_, content, expected) => {
    expect(run(content)).toBe(expected);
  });

  test("removes the version of the root", () => {
    const document = parse('<svg version="1.1" x="0px" viewBox="0 0 9 9"/>');
    removeRedundantAttributes(document);
    expect(stringify(document)).toBe('<svg viewBox="0 0 9 9"/>');
  });

  test.each([
    [
      "an initial value that overrides",
      '<g fill="red"><path fill="#000"/></g>',
    ],
    [
      "a value under one that is not valid",
      '<g fill="red"><g fill="oops"><path fill="red"/></g></g>',
    ],
    [
      "a value that may not be valid",
      '<g letter-spacing="2"><path style="letter-spacing:2"/></g>',
    ],
    [
      "a stroke width that a marker needs",
      '<path stroke-width="3" marker-end="url(#m)"/>',
    ],
    [
      "a stroke width that a child uses",
      '<g stroke-width="3"><path stroke="red"/></g>',
    ],
    [
      "a stroke that takes clicks",
      '<path stroke-width="3" pointer-events="all"/>',
    ],
    [
      "clip-rule in a clip path",
      '<clipPath id="c"><path clip-rule="evenodd"/></clipPath>',
    ],
    [
      "what a reused element may inherit",
      '<defs><path fill="#000" stroke-width="2" clip-rule="evenodd"/></defs>',
    ],
    ["the overflow of a marker", '<marker overflow="visible"/>'],
    [
      "the default of a gradient that another gives",
      '<linearGradient href="#a" x1="0"/>',
    ],
    [
      "the fill of an animation",
      '<path><set attributeName="x" fill="none"/></path>',
    ],
    ["the style of a font face", '<font-face font-style="normal"/>'],
    ["HTML", '<foreignObject><p style="opacity:1">a</p></foreignObject>'],
    ["xml:space with text", '<g xml:space="preserve"><text> a </text></g>'],
    [
      "a mask reset before its image",
      '<path style="mask:none;mask-image:url(#a)"/>',
    ],
    [
      "a font part after the shorthand",
      '<text style="font:bold 9px a;font-weight:normal">a</text>',
    ],
    ["an important value", '<path style="fill:#000 !important"/>'],
    ["a document with a script", '<script/><path fill="#000"/>'],
    ["an event handler", '<path fill="#000" onclick="a()"/>'],
    [
      "a document with an attribute selector",
      '<style>[fill]{opacity:.5}</style><path fill="#000"/>',
    ],
  ])("keeps %s", (_, content) => {
    expect(run(content)).toBe(content);
  });

  test("does not know what an element passed in inherits", () => {
    const group = findAll(
      parse(
        '<svg fill="red"><g opacity="1"><path fill="#000" stroke-width="2"/></g></svg>',
      ),
      isElement,
    ).find(({ name }) => name === "g");
    if (group === undefined) throw new Error("No group");
    removeRedundantAttributes(group);
    expect(stringify(group)).toBe(
      '<g><path fill="#000" stroke-width="2"/></g>',
    );
  });
});

const shapes = new Set(["path", "rect"]);
const names = Object.keys(properties).filter(
  // Not known to browsers, or read as their parts.
  (name) => name !== "enable-background" && name !== "marker",
);

// The project is typed without the DOM, so only what is used is declared.
interface PageStyle {
  fill: string;
  stroke: string;
  getPropertyValue: (name: string) => string;
}
interface PageElement {
  localName: string;
  querySelectorAll: (selector: string) => Iterable<PageElement>;
  remove: () => void;
}
interface Page {
  document?: {
    body: { append: (element: PageElement) => void };
    importNode: (element: PageElement, deep: boolean) => PageElement;
  };
  DOMParser: new () => {
    parseFromString: (
      text: string,
      type: string,
    ) => { documentElement: PageElement };
  };
  getComputedStyle: (element: PageElement) => PageStyle;
}
const browser = globalThis as unknown as Page;

/**
 * Lists the computed values of every element of a document shown in the page,
 * without those of a stroke or a fill that a shape does not have.
 */
function computed(input: string): string[] {
  const { document } = browser;
  if (document === undefined) return [];
  const parsed = new browser.DOMParser().parseFromString(
    input,
    "image/svg+xml",
  );
  const root = document.importNode(parsed.documentElement, true);
  document.body.append(root);
  try {
    return [root, ...root.querySelectorAll("*")].map((element) => {
      const style = browser.getComputedStyle(element);
      const shape = shapes.has(element.localName);
      const marked = style.getPropertyValue("marker-end") !== "none";
      const values = names
        .filter(
          (name) =>
            !shape ||
            !(
              (name.startsWith("stroke-") &&
                style.stroke === "none" &&
                !marked) ||
              (name.startsWith("fill-") && style.fill === "none") ||
              name === "clip-rule"
            ),
        )
        .map((name) => `${name}:${style.getPropertyValue(name)}`);
      return `${element.localName} ${values.join(";")}`;
    });
  } finally {
    root.remove();
  }
}

describe.skipIf(browser.document === undefined)(
  "removeRedundantAttributes in a browser",
  () => {
    test(
      "keeps the computed style of random documents",
      { timeout: 60_000 },
      async () => {
        let removed = 0;
        await fc.assert(
          fc.property(styledContent, (text) => {
            const input =
              `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
              `${text}</svg>`;
            const document = parse(input);
            removeRedundantAttributes(document);
            const output = stringify(document);
            removed += input.length - output.length;
            expect(computed(output), output).toEqual(computed(input));
          }),
          { numRuns: 500 },
        );
        expect(removed).toBeGreaterThan(1000);
      },
    );
  },
);
