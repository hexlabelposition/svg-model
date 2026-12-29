import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { removeEditorData } from "./editor";
import { removeUnusedIds } from "./ids";
import { removeMetadata } from "./metadata";
import { removeUnusedNamespaces } from "./namespaces";

function element(
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement {
  return { type: "element", name, attributes, children };
}

const text = (value: string): SvgNode => ({ type: "text", value });

const inkscape = "http://www.inkscape.org/namespaces/inkscape";
const sodipodi = "http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd";

describe("removeMetadata", () => {
  test("removes <metadata> at every level and joins texts", () => {
    const svg = element("svg", {}, [
      text("\n  "),
      element("metadata", {}, [element("rdf:RDF")]),
      text("\n  "),
      element("g", {}, [
        element("metadata"),
        element("title", {}, [text("A")]),
      ]),
    ]);
    removeMetadata(svg);
    expect(svg).toEqual(
      element("svg", {}, [
        text("\n  \n  "),
        element("g", {}, [element("title", {}, [text("A")])]),
      ]),
    );
  });

  test("keeps <title> and <desc>", () => {
    const svg = element("svg", {}, [element("title"), element("desc")]);
    removeMetadata(svg);
    expect(svg.children).toHaveLength(2);
  });
});

describe("removeEditorData", () => {
  test("removes elements, attributes and declarations of editors", () => {
    const svg = element(
      "svg",
      {
        xmlns: "http://www.w3.org/2000/svg",
        "xmlns:inkscape": inkscape,
        "xmlns:sodipodi": sodipodi,
        "inkscape:version": "1.3",
      },
      [
        element("sodipodi:namedview", { pagecolor: "#fff" }, [
          element("inkscape:grid"),
        ]),
        element("g", { "inkscape:label": "Layer 1", id: "layer1" }, [
          element("path", { d: "M0 0", "sodipodi:nodetypes": "cc" }),
        ]),
      ],
    );
    removeEditorData(svg);
    expect(svg).toEqual(
      element("svg", { xmlns: "http://www.w3.org/2000/svg" }, [
        element("g", { id: "layer1" }, [element("path", { d: "M0 0" })]),
      ]),
    );
  });

  test("recognizes a namespace by its URI, whatever its prefix", () => {
    const svg = element(
      "svg",
      { "xmlns:ai": "http://ns.adobe.com/AdobeIllustrator/10.0/" },
      [element("g", { "ai:knockout": "Off" }), element("ai:pgf")],
    );
    removeEditorData(svg);
    expect(svg).toEqual(element("svg", {}, [element("g")]));
  });

  test("keeps other namespaces, and editor prefixes declared otherwise", () => {
    const svg = element(
      "svg",
      {
        "xmlns:xlink": "http://www.w3.org/1999/xlink",
        "xmlns:i": "http://example.com/",
      },
      [element("use", { "xlink:href": "#a", "i:x": "1" })],
    );
    const before = structuredClone(svg);
    removeEditorData(svg);
    expect(svg).toEqual(before);
  });

  test("follows a prefix declared again on a descendant", () => {
    const svg = element("svg", { "xmlns:x": inkscape }, [
      element("g", { "xmlns:x": "http://example.com/", "x:a": "1" }),
      element("g", { "x:b": "1" }),
    ]);
    removeEditorData(svg);
    expect(svg).toEqual(
      element("svg", {}, [
        element("g", { "xmlns:x": "http://example.com/", "x:a": "1" }),
        element("g"),
      ]),
    );
  });

  test.each(["style", "svg:style"])("keeps a prefix a <%s> uses", (name) => {
    const svg = element("svg", { "xmlns:inkscape": inkscape }, [
      element(name, {}, [text("[inkscape\\:label] { fill: red }")]),
      element("g", { "inkscape:label": "A" }),
    ]);
    const before = structuredClone(svg);
    removeEditorData(svg);
    expect(svg).toEqual(before);
  });

  test("cleans a document", () => {
    const document: SvgDocument = {
      type: "document",
      children: [
        element("svg", { "xmlns:inkscape": inkscape, "inkscape:version": "1" }),
      ],
    };
    removeEditorData(document);
    expect(document.children).toEqual([element("svg")]);
  });
});

describe("removeUnusedNamespaces", () => {
  test("removes declarations nothing uses", () => {
    const svg = element(
      "svg",
      {
        xmlns: "http://www.w3.org/2000/svg",
        "xmlns:dc": "http://purl.org/dc/elements/1.1/",
        "xmlns:xlink": "http://www.w3.org/1999/xlink",
        "xmlns:svg": "http://www.w3.org/2000/svg",
      },
      [element("g", {}, [element("use", { "xlink:href": "#a" })])],
    );
    removeUnusedNamespaces(svg);
    expect(svg.attributes).toEqual({
      xmlns: "http://www.w3.org/2000/svg",
      "xmlns:xlink": "http://www.w3.org/1999/xlink",
    });
  });

  test("keeps a declaration used in an element name", () => {
    const svg = element("svg", { "xmlns:rdf": "r" }, [element("rdf:RDF")]);
    removeUnusedNamespaces(svg);
    expect(svg.attributes).toEqual({ "xmlns:rdf": "r" });
  });

  test("does not count uses of a prefix declared again below", () => {
    const svg = element("svg", { "xmlns:a": "1" }, [
      element("g", { "xmlns:a": "2", "a:x": "1" }),
    ]);
    removeUnusedNamespaces(svg);
    expect(svg).toEqual(
      element("svg", {}, [element("g", { "xmlns:a": "2", "a:x": "1" })]),
    );
  });
});

describe("removeUnusedIds", () => {
  test("removes ids nothing refers to", () => {
    const svg = element("svg", { id: "root" }, [
      element("linearGradient", { id: "a" }),
      element("path", { id: "path12", fill: "url(#a)" }),
    ]);
    removeUnusedIds(svg);
    expect(svg).toEqual(
      element("svg", {}, [
        element("linearGradient", { id: "a" }),
        element("path", { fill: "url(#a)" }),
      ]),
    );
  });

  test.each<[string, SvgElement]>([
    ["href", element("use", { href: "#x" })],
    ["xlink:href", element("use", { "xlink:href": "#x" })],
    ["url() in style", element("path", { style: "clip-path: url('#x')" })],
    ["begin", element("animate", { begin: "0s; x.end+1s" })],
    ["aria-labelledby", element("g", { "aria-labelledby": "t x" })],
    ["for", element("label", { for: "x" })],
    ["a selector", element("style", {}, [text("#x { fill: red }")])],
    [
      "url() in a style sheet",
      element("style", {}, [text(".a { fill: url(#x) }")]),
    ],
    [
      "an animated href",
      element("set", { attributeName: "href", to: "#x", begin: "1s" }),
    ],
    [
      "one of the values of an animated xlink:href",
      element("animate", { attributeName: "xlink:href", values: "#a; #x" }),
    ],
    ["an encoded href", element("use", { href: "#%78" })],
    ["an escaped selector", element("style", {}, [text("#\\78 {}")])],
  ])("keeps an id that %s refers to", (_, referrer) => {
    const svg = element("svg", {}, [element("g", { id: "x" }), referrer]);
    removeUnusedIds(svg);
    expect(svg.children[0]).toEqual(element("g", { id: "x" }));
  });

  test("keeps an id with an escaped hyphen in begin", () => {
    const svg = element("svg", {}, [
      element("g", { id: "a-b" }),
      element("set", { begin: "a\\-b.click" }),
    ]);
    removeUnusedIds(svg);
    expect(svg.children[0]).toEqual(element("g", { id: "a-b" }));
  });

  test("removes an id that is only spelled like a color", () => {
    const svg = element("svg", {}, [
      element("g", { id: "fff" }),
      element("style", {}, [text(".a { fill: #fff }")]),
    ]);
    removeUnusedIds(svg);
    expect(svg.children[0]).toEqual(element("g"));
  });

  test.each(["view", "symbol", "svg:view", "svg:symbol"])(
    "keeps the id of <%s>",
    (name) => {
      const svg = element("svg", {}, [element(name, { id: "x" })]);
      removeUnusedIds(svg);
      expect(svg.children[0]).toEqual(element(name, { id: "x" }));
    },
  );

  test.each(["a.b", "a:b", "1a", "a b"])("keeps the id %j", (id) => {
    const svg = element("svg", {}, [element("g", { id })]);
    removeUnusedIds(svg);
    expect(svg.children[0]).toEqual(element("g", { id }));
  });

  test.each<[string, SvgNode]>([
    ["a <script>", element("script")],
    ["an event handler", element("g", { onclick: "go()" })],
    [
      "an imported style sheet",
      element("style", {}, [text("@import url(a.css);")]),
    ],
    [
      "an attribute selector on ids",
      element("style", {}, [text("[id^='x'] { fill: red }")]),
    ],
  ])("keeps every id with %s", (_, node) => {
    const svg = element("svg", {}, [element("g", { id: "x" }), node]);
    removeUnusedIds(svg);
    expect(svg.children[0]).toEqual(element("g", { id: "x" }));
  });

  test("keeps every id of a document that links a style sheet", () => {
    const document: SvgDocument = {
      type: "document",
      children: [
        {
          type: "instruction",
          target: "xml-stylesheet",
          value: 'href="a.css"',
        },
        element("svg", {}, [element("g", { id: "x" })]),
      ],
    };
    removeUnusedIds(document);
    expect(document.children[1]).toEqual(
      element("svg", {}, [element("g", { id: "x" })]),
    );
  });
});
