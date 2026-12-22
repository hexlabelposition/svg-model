import { describe, expect, test } from "vitest";
import type { SvgElement, SvgNode } from "../ast";
import { findIdReferences } from "./scan";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement => ({ type: "element", name, attributes, children });

const style = (...values: string[]) =>
  element(
    "style",
    {},
    values.map((value) => ({ type: "text", value })),
  );

/** The decoded ids, each with the text from where it is written. */
const scan = (node: SvgElement) =>
  findIdReferences(node)?.map((reference) => {
    const value =
      "node" in reference
        ? reference.node.value
        : (reference.element.attributes[reference.attribute] ?? "");
    return [reference.ids.at(-1), value.slice(reference.index)];
  });

describe("findIdReferences in attributes", () => {
  test.each<[Record<string, string>, string[][]]>([
    [{ href: "#a" }, [["a", "a"]]],
    [{ "xlink:href": " #a " }, [["a", "a "]]],
    [{ href: "#a%20b" }, [["a b", "a%20b"]]],
    [{ href: "#100%" }, [["100%", "100%"]]],
    [{ href: "#ab#ab" }, [["ab#ab", "ab#ab"]]],
    [{ href: "a.svg#a" }, []],
    [{ href: "#" }, []],
    [{ fill: "url(#a)" }, [["a", "a)"]]],
    [{ fill: 'URL( "#a b" ) red' }, [["a b", 'a b" ) red']]],
    [{ fill: "url(#a\\.b)" }, [["a.b", "a\\.b)"]]],
    [{ fill: "url('#\\61  b')" }, [["a b", "\\61  b')"]]],
    [{ fill: "url(a.svg#a) #abc" }, []],
    [
      { style: "fill:url(#a);mask:url('#b')" },
      [
        ["a", "a);mask:url('#b')"],
        ["b", "b')"],
      ],
    ],
    [
      { begin: "0.5s; a.click+1.5s;b\\-c\\.d.end" },
      [
        ["a", "a.click+1.5s;b\\-c\\.d.end"],
        ["b-c.d", "b\\-c\\.d.end"],
      ],
    ],
    [{ end: "1.5s;-.5s;wallclock(2000-01-01T00:00:00.5Z);indefinite" }, []],
    [
      { "aria-labelledby": " a  b.c" },
      [
        ["a", "a  b.c"],
        ["b.c", "b.c"],
      ],
    ],
    [
      { attributeName: "href", values: "#a; #b ;c" },
      [
        ["a", "a; #b ;c"],
        ["b", "b ;c"],
      ],
    ],
    [{ attributeName: "fill", values: "#abc;url(#a)" }, [["a", "a)"]]],
    [{ d: "M0 0", class: "a", "data-id": "#a" }, []],
  ])("reads %j", (attributes, expected) => {
    expect(scan(element("x", attributes))).toEqual(expected);
  });
});

describe("findIdReferences in style sheets", () => {
  test.each<[string, string[]]>([
    ["#a{fill:#abc;stroke:#def}", ["a"]],
    ["#a, g > #b:not(#c) { }", ["a", "b", "c"]],
    [
      "@media (width > 1px) { #a { fill: #abc } #b { fill: url(#c) } }",
      ["a", "b", "c"],
    ],
    [".a { fill: #abc; #b & { fill: #def } }", ["b"]],
    ["#a\\.b #\\31 a #é {}", ["a.b", "1a", "é"]],
    ["/* #a { */ .a { content: '#b {' } /* url(#c)", []],
    [".a { cursor: curl(#a) } .b\\#c {}", []],
    ["@font-face { src: url(a.woff#b) } @namespace url(#c);", ["c"]],
    ["[href] [class='id'] [data-id='a'] { grid-area: [id] }", []],
  ])("reads %s", (css, expected) => {
    expect(scan(style(css))?.map(([id]) => id)).toEqual(expected);
  });

  test("reads a sheet split over several nodes", () => {
    expect(scan(style(".a { fill: ", "url(#a) } #", "b {", "}"))).toEqual([
      ["a", "a) } #"],
      ["b", "b {"],
    ]);
  });

  test.each([
    "@import 'a.css';",
    "@IMPORT url(a.css);",
    "[id] {}",
    "g[ID='a'] {}",
    "[id|='a'] {}",
    "[xlink|href='#a'] {}",
    "[xlink\\:href*=a] {}",
    "[*|href] [begin='a.click'] {}",
    "[fill='url(#a)'] {}",
    ".a { [aria-labelledby~=a] & {} }",
  ])("gives up on %s", (css) => {
    expect(scan(style(css))).toBeUndefined();
  });

  test("reads the end of a long sheet without backtracking", () => {
    const noise = `${"[a".repeat(20_000)}${"\\".repeat(20_001)}${"url(".repeat(20_000)}`;
    expect(scan(style(`${noise} {} #a {}`))?.at(-1)?.[0]).toBe("a");
  });
});

test.each<[string, SvgElement]>([
  ["a script", element("script")],
  ["a prefixed script", element("svg:script")],
  ["an event handler", element("g", { onclick: "go()" })],
  ["a script link", element("a", { href: "javascript:go()" })],
])("findIdReferences gives up on %s", (_, node) => {
  expect(findIdReferences(element("svg", {}, [node]))).toBeUndefined();
});
