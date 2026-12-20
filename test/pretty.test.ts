import { describe, expect, test } from "vitest";
import {
  getRoot,
  parse,
  removeFormattingWhitespace,
  stringify,
  type StringifyOptions,
} from "../src";

// Pretty printing (docs/ARCHITECTURE.md#serialization-stringify-module) adds
// indentation only where removeFormattingWhitespace would remove whitespace,
// so these tests read the output with parse().

function pretty(source: string, options: StringifyOptions = {}): string {
  return stringify(parse(source), { pretty: true, ...options });
}

describe("pretty", () => {
  test("indents element-only content", () => {
    expect(pretty('<svg><g id="a"><rect/><circle/></g><path/></svg>')).toBe(
      [
        "<svg>",
        '  <g id="a">',
        "    <rect/>",
        "    <circle/>",
        "  </g>",
        "  <path/>",
        "</svg>",
      ].join("\n"),
    );
  });

  test("replaces existing whitespace between elements", () => {
    expect(pretty("<svg>\n\t<g>   <rect/>\n</g>\n\n</svg>")).toBe(
      "<svg>\n  <g>\n    <rect/>\n  </g>\n</svg>",
    );
  });

  test("writes elements with only whitespace as self-closing", () => {
    expect(pretty("<svg><g>\n  </g></svg>")).toBe("<svg>\n  <g/>\n</svg>");
  });

  test("puts comments and processing instructions on their own lines", () => {
    expect(pretty("<svg><!-- a --><?pi b?><rect/></svg>")).toBe(
      "<svg>\n  <!-- a -->\n  <?pi b?>\n  <rect/>\n</svg>",
    );
  });

  test("uses the indent option", () => {
    expect(pretty("<svg><g><rect/></g></svg>", { indent: 4 })).toBe(
      "<svg>\n    <g>\n        <rect/>\n    </g>\n</svg>",
    );
    expect(pretty("<svg><g><rect/></g></svg>", { indent: 0 })).toBe(
      "<svg>\n<g>\n<rect/>\n</g>\n</svg>",
    );
  });

  test("ignores indent without pretty", () => {
    const document = parse("<svg> <rect/> </svg>");
    expect(stringify(document, { indent: 4 })).toBe("<svg> <rect/> </svg>");
    expect(stringify(document, { pretty: false })).toBe("<svg> <rect/> </svg>");
  });

  test.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects indent %d",
    (indent) => {
      expect(() => pretty("<svg/>", { indent })).toThrow(RangeError);
    },
  );

  test("puts top-level nodes on separate lines", () => {
    const source =
      '<?xml version="1.0"?>\n<!-- a -->\n\n<!DOCTYPE svg>  <svg><rect/></svg>\n<!-- b -->\n';
    expect(pretty(source)).toBe(
      [
        '<?xml version="1.0"?>',
        "<!-- a -->",
        "<!DOCTYPE svg>",
        "<svg>",
        "  <rect/>",
        "</svg>",
        "<!-- b -->",
      ].join("\n"),
    );
  });

  test("formats a single element", () => {
    const svg = getRoot(parse("<svg><g><rect/></g></svg>"));
    expect(stringify(svg, { pretty: true })).toBe(
      "<svg>\n  <g>\n    <rect/>\n  </g>\n</svg>",
    );
  });

  test("keeps mixed content and its descendants unchanged", () => {
    const source =
      "<svg><g><p>Hello <b> <i>world</i> </b></p></g><g> <![CDATA[a]]> </g></svg>";
    expect(pretty(source)).toBe(
      "<svg>\n  <g>\n    <p>Hello <b> <i>world</i> </b></p>\n  </g>\n  <g> <![CDATA[a]]> </g>\n</svg>",
    );
  });

  test.each([
    "text",
    "tspan",
    "textPath",
    "tref",
    "altGlyph",
    "style",
    "script",
    "title",
    "desc",
    "metadata",
    "foreignObject",
  ])("keeps the content of <%s> unchanged", (name) => {
    expect(pretty(`<svg><${name}> <g> <a/> </g> </${name}></svg>`)).toBe(
      `<svg>\n  <${name}> <g> <a/> </g> </${name}>\n</svg>`,
    );
  });

  test("keeps a space between inline elements in <foreignObject>", () => {
    const source =
      '<svg><foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><b>a</b> <i>b</i></div></foreignObject></svg>';
    expect(pretty(source)).toContain("<b>a</b> <i>b</i>");
  });

  test('keeps content with xml:space="preserve" unchanged', () => {
    const source = '<svg><g xml:space="preserve"> <g> <rect/> </g> </g></svg>';
    expect(pretty(source)).toBe(
      '<svg>\n  <g xml:space="preserve"> <g> <rect/> </g> </g>\n</svg>',
    );
  });

  test("keeps prefixed elements unchanged", () => {
    const source = '<svg xmlns:x="urn:x"><x:a> <x:b/> </x:a></svg>';
    expect(pretty(source)).toBe(
      '<svg xmlns:x="urn:x">\n  <x:a> <x:b/> </x:a>\n</svg>',
    );
  });

  test("is undone by removeFormattingWhitespace", () => {
    const source =
      '<?xml version="1.0"?><!-- a --><svg>\n  <g> <rect/> </g><text> a <tspan>b</tspan> </text>\n</svg>';
    const formatted = parse(pretty(source));
    const original = parse(source);
    removeFormattingWhitespace(formatted);
    removeFormattingWhitespace(original);
    expect(formatted).toEqual(original);
  });

  test("formats its own output the same way", () => {
    const output = pretty("<svg><g><rect/><text> a </text></g></svg>");
    expect(pretty(output)).toBe(output);
  });
});
