import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  extractSvgs,
  getRoot,
  parse,
  stringify,
  SvgParseError,
  type SvgElement,
  type SvgRepair,
} from "../src";

const xmlns = 'xmlns="http://www.w3.org/2000/svg"';
const xhtml = 'xmlns="http://www.w3.org/1999/xhtml"';

/** The drawings of a page, as XML without the namespace of the root. */
const extract = (html: string): string[] =>
  extractSvgs(html).map(({ document }) =>
    stringify(document).replace(` ${xmlns}`, ""),
  );

/** Each repair as its code, offset and name. */
function repairsOf(html: string): string[] {
  const repairs: SvgRepair[] = [];
  extractSvgs(html, { onRepair: (repair) => repairs.push(repair) });
  return repairs.map(({ code, offset, name }) =>
    [code, offset, ...(name === undefined ? [] : [name])].join(" "),
  );
}

describe("extractSvgs", () => {
  test("finds each <svg> with its place", () => {
    const html =
      '<!doctype html>\n<body>a<svg id="a"/>\n<p><SVG id=b><svg/></SVG>b';
    const found = extractSvgs(html);
    expect(
      found.map(({ position: { start, end } }) =>
        html.slice(start.offset, end.offset),
      ),
    ).toEqual(['<svg id="a"/>', "<SVG id=b><svg/></SVG>"]);
    expect(found[1]?.position.start).toEqual({
      line: 3,
      column: 4,
      offset: html.indexOf("<SVG"),
    });
    expect(found.map(({ document }) => stringify(document))).toEqual([
      `<svg ${xmlns} id="a"/>`,
      `<svg ${xmlns} id="b"><svg/></svg>`,
    ]);
  });

  test("gives the tree of parse() for well-formed markup", () => {
    const source = `<svg viewBox="0 0 9 9" ${xmlns}><!--a--><g><path d="M0 0"/>a &amp; b</g><![CDATA[<c>]]></svg>`;
    expect(extractSvgs(`<div>${source}</div>`)[0]?.document).toEqual(
      parse(source),
    );
    expect(repairsOf(source)).toEqual([]);
  });

  test.each([
    "",
    "text",
    "<p>a < b</p>",
    "<!-- <svg></svg> -->",
    "<!-- <svg></svg>",
    "<script>'<svg></svg>'</script>",
    "<STYLE>a{b:'<svg/>'}</style>",
    "<textarea><svg/></textarea>",
    "<title><svg/></title>",
    '<img alt="<svg/>" title=<svg/>>',
    "<svgs></svgs>",
    "</svg>",
    "<svg",
    '<svg a="></svg>',
  ])("finds none in %j", (html) => {
    expect(extractSvgs(html)).toEqual([]);
  });

  test.each<[string, string, string]>([
    [
      "the case of names",
      '<svg VIEWBOX="0 0 1 1"><LinearGradient GRADIENTunits=a /><Foreignobject/></svg>',
      '<svg viewBox="0 0 1 1"><linearGradient gradientUnits="a"/><foreignObject/></svg>',
    ],
    [
      "attributes",
      "<svg a b=1/2 c='3'd=\"4\" e = 5></svg>",
      '<svg a="" b="1/2" c="3" d="4" e="5"/>',
    ],
    [
      "references",
      "<svg a='?b=1&copy=2&amp;c&lt'>&nbsp;&copy;&copy2 &ampx &#65;&#66 &#x43;&#151; & &x</svg>",
      '<svg a="?b=1&amp;copy=2&amp;c&lt;">\u00A0©©2 &amp;x AB C— &amp; &amp;x</svg>'.replace(
        "AB C",
        "AB C",
      ),
    ],
    [
      "xlink without its namespace",
      "<svg><use xlink:href=#a /></svg>",
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"/></svg>',
    ],
    [
      "comments",
      "<svg><!--a--!><!--><!--->b</svg>",
      "<svg><!--a--><!----><!---->b</svg>",
    ],
    [
      "HTML in <foreignObject>",
      "<svg><foreignObject><div VIEWBOX=a>a<br>b<img src=c><p>c<p>d<ul><li>e<li>f</ul></div></foreignObject><g/></svg>",
      `<svg><foreignObject><div ${xhtml} viewbox="a">a<br/>b<img src="c"/><p>c</p><p>d</p><ul><li>e</li><li>f</li></ul></div></foreignObject><g/></svg>`,
    ],
    [
      "an <svg> in HTML in an <svg>",
      "<svg><foreignObject><p><svg><lineargradient/></svg></p></foreignObject></svg>",
      `<svg><foreignObject><p ${xhtml}><svg ${xmlns}><linearGradient/></svg></p></foreignObject></svg>`,
    ],
    [
      "elements that are text in HTML only",
      "<svg><style>a<c/></style><title>c</title><desc><style>d<b></style></desc></svg>",
      `<svg><style>a<c/></style><title>c</title><desc><style ${xhtml}>d&lt;b&gt;</style></desc></svg>`,
    ],
  ])("reads %s", (_, html, expected) => {
    const actual = extractSvgs(html).map(({ document }) => stringify(document));
    expect(actual.map((text) => text.replace(` ${xmlns}`, ""))).toEqual([
      expected,
    ]);
  });

  test.each<[string, string[]]>([
    ["<svg><g></svg>a", ["<svg><g/></svg>"]],
    ["<svg><g><div>a</div><svg/>", ["<svg><g/></svg>", "<svg/>"]],
    ["<div><svg><g></div><svg/>", ["<svg><g/></svg>", "<svg/>"]],
    ["<svg><g></body></html>\n", ["<svg><g/></svg>"]],
    ["<svg></div><g/></svg>", ["<svg><g/></svg>"]],
    // An end tag of an item closes none around the list it is in.
    ["<li><svg></li><g/>", ["<svg/>"]],
    ["<li><ul><svg></li><g/>", ["<svg><g/></svg>"]],
    ["<li><ol><b><svg></li><g/>", ["<svg><g/></svg>"]],
    ["<li><ul><li><svg></li><g/>", ["<svg/>"]],
    ["<li><ul></li><svg></ul><g/>", ["<svg/>"]],
    ["<li><ul></ul></li><svg></li><g/>", ["<svg><g/></svg>"]],
    [
      "<svg><desc><li><ul></li>a</ul></li></desc>",
      [`<svg><desc><li ${xhtml}><ul>a</ul></li></desc></svg>`],
    ],
    ["<svg><g>a", ["<svg><g>a</g></svg>"]],
    ["<svg><font/><font size=1>", ["<svg><font/></svg>"]],
  ])("ends an <svg> that is not closed in %j", (html, expected) => {
    expect(extract(html)).toEqual(expected);
  });

  test("reports repairs, but not what HTML allows", () => {
    expect(
      repairsOf(
        "<b>&x;</i><svg viewbox=a><use xlink:href=#a /><foreignObject><p>a & b<br>?a=1&b<ul><li>c</ul></foreignObject></svg>",
      ),
    ).toEqual([]);
    expect(repairsOf("<svg><g a=1 a=2 @b=3></h>&foo;")).toEqual([
      "UNCLOSED_ELEMENT 0 svg",
      "UNCLOSED_ELEMENT 5 g",
      "DROPPED_ATTRIBUTE 12 a",
      "DROPPED_ATTRIBUTE 16 @b",
      "UNMATCHED_END_TAG 21 h",
      "UNDEFINED_ENTITY 25 foo",
    ]);
    expect(
      repairsOf("<svg>< &#0;\u0001<?a?><!doctype b><a$><c></a$></svg>\u0001"),
    ).toEqual([
      "INVALID_TEXT 5",
      "INVALID_REFERENCE 7",
      "INVALID_CHARACTER 11",
      "INVALID_MARKUP 12",
      "DROPPED_MARKUP 17",
      "DROPPED_CONTENT 29 a$",
    ]);
  });

  test("keeps the limits of parse()", () => {
    const html = `<p>${"<svg>".repeat(1025)}`;
    expect(() => extractSvgs(html)).toThrow(SvgParseError);
    expect(() => extractSvgs(1 as unknown as string)).toThrow(TypeError);
  });

  test("reads long pages in linear time", () => {
    const count = 100_000;
    for (const html of [
      "<b>".repeat(count) + "<i><div><svg>" + "</b>".repeat(count),
      "<div>".repeat(count) + "</p>".repeat(count),
      "<li><ul>" + "<b>".repeat(count) + "</li>".repeat(count),
      "<!--".repeat(count),
      "<svg>" + "<!--->&".repeat(count),
      "<svg>" + '<a b="'.repeat(count),
    ]) {
      const start = performance.now();
      extractSvgs(html);
      expect(performance.now() - start).toBeLessThan(2000);
    }
  });
});

const word = fc.constantFrom("a", " ", "&amp;", "&nbsp", "&#x41;", "< ", "é");
const name = fc.constantFrom(
  "svg",
  "SVG",
  "g",
  "path",
  "foreignObject",
  "title",
  "desc",
  "style",
  "font",
  "div",
  "p",
  "span",
  "br",
  "img",
  "ul",
  "li",
);
const attribute = fc.constantFrom(
  " a",
  " b=1",
  " viewbox='0 0 1 1'",
  ' xlink:href="#a"',
  " GradientUnits = c",
  " color=red",
  "\nd='e\nf'",
  "/",
);
// Left out for the comparison: end tags of names Chromium spells as in SVG, which
// it does not find around an <svg>, and </br> and </p> right in a
// <foreignObject>, which ends the <svg> in Firefox.
const piece = fc.oneof(
  {
    weight: 5,
    arbitrary: fc
      .tuple(
        name,
        fc.array(attribute, { maxLength: 2 }),
        fc.constantFrom("", "", " /"),
      )
      .map(([tag, list, slash]) => `<${tag}${list.join("")}${slash}>`),
  },
  { weight: 4, arbitrary: name.map((tag) => `</${tag}>`) },
  { weight: 2, arbitrary: word },
  fc.constantFrom(
    "<!-- a -->",
    "<!-->",
    "<![CDATA[<a>]]>",
    "<!c>",
    "<LINEARgradient gradientunits=a>",
    "<lineargradient/>",
  ),
);
const page = fc
  .array(piece, { maxLength: 25 })
  .map((pieces) => pieces.join(""));

// An end tag of the SVG around closes an open HTML element here, and does not in
// a browser, which reads the rest of the page into it. So for the comparison,
// HTML in an SVG has its end tags.
const { inSvg } = fc.letrec<{ inSvg: string; inHtml: string }>((tie) => {
  const list = (key: "inSvg" | "inHtml") =>
    fc.array(tie(key), { maxLength: 4 }).map((parts) => parts.join(""));
  return {
    inSvg: fc.oneof(
      { maxDepth: 4 },
      piece.filter((text) => !/foreignobject|title|desc/i.test(text)),
      fc
        .tuple(
          fc.constantFrom("foreignObject", "FOREIGNOBJECT", "title", "desc"),
          list("inHtml"),
        )
        .map(([tag, content]) => `<${tag}>${content}</${tag}>`),
    ),
    inHtml: fc.oneof(
      { maxDepth: 4 },
      word,
      fc.constantFrom(
        "<br>",
        "<img viewbox=a />",
        "<div></p></br></div>",
        "</span>",
        "</div>",
        "<p>a<p>b</p>",
        "<div><p>a<div>b</div></p></div>",
        "<ul><li>a<li>b</ul>",
        "<dl><dt>a<dd>b<dt>c</dl>",
        "<style>a<b></style>",
        "<table><tbody><tr><td>a<td>b<tr><td>c</table>",
        "<!--a-->",
        "<svg viewbox=a><g/><path></svg>",
      ),
      list("inHtml").map((content) => `<div a=1>${content}</div>`),
      list("inHtml").map((content) => `<span>${content}</span>`),
    ),
  };
});
const comparable = fc
  .array(inSvg, { maxLength: 20 })
  .map((parts) => parts.join(""));

describe("extractSvgs on any input", () => {
  const check = (html: string) => {
    for (const { document } of extractSvgs(html)) {
      const written = stringify(document);
      expect(parse(written)).toEqual(document);
      // Put back into a page, it is the same. HTML in it may not be: XML writes
      // an empty <div> as <div/>, which HTML takes for a start tag.
      if (written.includes("xhtml")) continue;
      const again = extractSvgs(written);
      expect(again.map((found) => found.document)).toEqual([document]);
      expect(repairsOf(written)).toEqual([]);
    }
  };

  test("gives documents that parse() reads", async () => {
    await fc.assert(fc.property(page, check), { numRuns: 2000 });
    const soup = fc.constantFrom(
      ..."< > </ /> <!-- --> --! <![CDATA[ ]]> <? & ; &# = \" ' : xmlns xmlns: xlink: svg <svg> p a:b 1 \u0000 \uD800 \r \f é".split(
        " ",
      ),
      " ",
    );
    await fc.assert(
      fc.property(fc.array(soup, { maxLength: 40 }), (pieces) => {
        check(`<svg>${pieces.join("")}`);
      }),
      { numRuns: 2000 },
    );
  });
});

// The global is typed here, because the library and its tests have no DOM types.
interface DomNode {
  nodeType: number;
  nodeName: string;
  nodeValue: string | null;
  namespaceURI: string | null;
  attributes: Iterable<{ name: string; value: string }>;
  childNodes: Iterable<DomNode>;
}
const { DOMParser } = globalThis as {
  DOMParser?: new () => {
    parseFromString(
      html: string,
      type: "text/html",
    ): { querySelectorAll(selector: string): Iterable<DomNode> };
  };
};

type Plain = string | [string, string[][], Plain[]];

/** Joins adjacent text, which a CDATA section is in HTML. */
function join(nodes: Plain[]): Plain[] {
  const result: Plain[] = [];
  for (const node of nodes) {
    const last = result.at(-1);
    if (typeof node === "string" && typeof last === "string") {
      result[result.length - 1] = last + node;
    } else result.push(node);
  }
  return result;
}

const sorted = (entries: [string, string][]): string[][] =>
  entries
    .filter(([key]) => !/^xmlns(?::|$)/.test(key))
    .sort(([a], [b]) => (a < b ? -1 : 1));

function ofElement(element: SvgElement, outer: string): Plain {
  const namespace = element.attributes.xmlns ?? outer;
  const children = element.children.map((child): Plain => {
    if (child.type === "element") return ofElement(child, namespace);
    if (child.type === "comment") return ["#comment", [[child.value]], []];
    return "value" in child ? child.value : "";
  });
  return [
    `${namespace} ${element.name}`,
    sorted(Object.entries(element.attributes)),
    join(children),
  ];
}

function ofNode(node: DomNode): Plain {
  if (node.nodeType === 8) return ["#comment", [[node.nodeValue ?? ""]], []];
  if (node.nodeType !== 1) return node.nodeValue ?? "";
  const namespace = node.namespaceURI ?? "";
  const isHtml = namespace.endsWith("xhtml");
  return [
    `${namespace} ${isHtml ? node.nodeName.toLowerCase() : node.nodeName}`,
    sorted([...node.attributes].map(({ name, value }) => [name, value])),
    join([...node.childNodes].map(ofNode)),
  ];
}

describe.skipIf(DOMParser === undefined)("extractSvgs in a browser", () => {
  test("gives the trees of the browser", async () => {
    if (DOMParser === undefined) return;
    const parser = new DOMParser();
    await fc.assert(
      fc.property(comparable, (html) => {
        const document = parser.parseFromString(html, "text/html");
        const expected = [...document.querySelectorAll("svg:not(svg svg)")].map(
          ofNode,
        );
        const actual = extractSvgs(html).map(({ document }) =>
          ofElement(getRoot(document), ""),
        );
        expect(actual).toEqual(expected);
      }),
      { numRuns: 2000 },
    );
  });
});
