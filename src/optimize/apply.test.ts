import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { applyTransformsToPaths } from "./apply";

function element(
  name: string,
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
): SvgElement {
  return { type: "element", name, attributes, children };
}

const document = (root: SvgElement): SvgDocument => ({
  type: "document",
  children: [root],
});

const d = "M0 0 L10 10";
const transform = "translate(10 0)";
const applied = "m10 0 10 10";

/** Applies the transforms of a root and returns the first path under it. */
function apply(root: SvgElement): SvgElement | undefined {
  applyTransformsToPaths(document(root));
  const find = (node: SvgElement): SvgElement | undefined =>
    node.name === "path"
      ? node
      : node.children
          .map((child) => (child.type === "element" ? find(child) : undefined))
          .find((found) => found !== undefined);
  return find(root);
}

const path = (
  attributes: Record<string, string> = {},
  children: SvgNode[] = [],
) => element("path", { transform, d, ...attributes }, children);

describe("applyTransformsToPaths", () => {
  test("applies a translation and removes the attribute", () => {
    expect(apply(element("svg", {}, [path()]))?.attributes).toEqual({
      d: applied,
    });
  });

  test("applies a scale to arcs", () => {
    const root = element("svg", {}, [
      path({ transform: "scale(2)", d: "M0 0 A5 5 0 0 1 10 0" }),
    ]);
    expect(apply(root)?.attributes).toEqual({ d: "m0 0a10 10 0 0120 0" });
  });

  test("keeps the order of the other attributes", () => {
    const root = element("svg", {}, [
      element("path", { id: "a", transform, fill: "red", d }),
    ]);
    expect(Object.keys(apply(root)?.attributes ?? {})).toEqual([
      "id",
      "fill",
      "d",
    ]);
  });

  test("applies inside <g>, <a> and <switch>", () => {
    const root = element("svg", {}, [
      element("g", {}, [element("a", {}, [element("switch", {}, [path()])])]),
    ]);
    expect(apply(root)?.attributes.d).toBe(applied);
  });

  test("applies with a stroke set to none and a fill color", () => {
    const root = element("svg", { stroke: "red", fill: "url(#a)" }, [
      path({ stroke: "none", style: "fill: red" }),
    ]);
    expect(apply(root)?.attributes.d).toBe(applied);
  });

  test("applies with a <title> child", () => {
    const root = element("svg", {}, [path({}, [element("title")])]);
    expect(apply(root)?.attributes.d).toBe(applied);
  });

  test("keeps a transform that is shorter than the path data it changes", () => {
    const root = element("svg", {}, [path({ transform: "rotate(30)" })]);
    expect(apply(root)?.attributes.transform).toBe("rotate(30)");
  });

  describe("leaves paths alone", () => {
    test.each<[string, SvgElement]>([
      ["with a stroke", element("svg", {}, [path({ stroke: "red" })])],
      ["with an inherited stroke", element("svg", { stroke: "red" }, [path()])],
      [
        "with a stroke in style",
        element("svg", {}, [path({ style: "stroke: red !important" })]),
      ],
      [
        "with an inherited stroke that an invalid value does not remove",
        element("svg", { stroke: "red" }, [
          path({ stroke: "none !important" }),
        ]),
      ],
      [
        "with a stroke an ancestor gets back with inherit",
        element("svg", { stroke: "red" }, [
          element("g", { stroke: "inherit" }, [path()]),
        ]),
      ],
      [
        "with a fill with url()",
        element("svg", {}, [path({ fill: "url(#a)" })]),
      ],
      [
        "with an inherited fill with url()",
        element("svg", {}, [element("g", { fill: "url(#a) red" }, [path()])]),
      ],
      [
        "with a fill with url() that an invalid value does not replace",
        element("svg", { fill: "url(#a)" }, [
          path({ fill: "#000 !important" }),
        ]),
      ],
      ["with markers", element("svg", { "marker-end": "url(#m)" }, [path()])],
      ["with a clip", element("svg", {}, [path({ "clip-path": "url(#c)" })])],
      ["with a mask", element("svg", {}, [path({ mask: "url(#m)" })])],
      ["with a filter", element("svg", {}, [path({ filter: "blur(1px)" })])],
      [
        "with vector-effect",
        element("svg", {}, [path({ "vector-effect": "non-scaling-stroke" })]),
      ],
      [
        "with an animation",
        element("svg", {}, [path({}, [element("animate")])]),
      ],
      [
        "with a style that moves it",
        element("svg", {}, [path({ style: "translate: 1px" })]),
      ],
      [
        "that an href links to",
        element("svg", {}, [path({ id: "p" }), element("use", { href: "#p" })]),
      ],
      [
        "whose ancestor an href links to",
        element("svg", {}, [
          element("g", { id: "g" }, [path()]),
          element("use", { "xlink:href": "#g" }),
        ]),
      ],
      ...[" #p", "#%70"].map((href): [string, SvgElement] => [
        `that href="${href}" links to`,
        element("svg", {}, [path({ id: "p" }), element("use", { href })]),
      ]),
      [
        "that an animated href links to",
        element("svg", {}, [
          path({ id: "p" }),
          element("use", {}, [
            element("set", { attributeName: "href", to: "#p" }),
          ]),
        ]),
      ],
      ["inside <defs>", element("svg", {}, [element("defs", {}, [path()])])],
      [
        "inside <clipPath>",
        element("svg", {}, [element("clipPath", {}, [path()])]),
      ],
      [
        "with a singular matrix",
        element("svg", {}, [path({ transform: "scale(0)" })]),
      ],
      [
        "with a transform that does not parse",
        element("svg", {}, [path({ transform: "rotate(45deg)" })]),
      ],
      [
        "with path data that does not parse",
        element("svg", {}, [path({ d: "M0 X" })]),
      ],
    ])("%s", (_, root) => {
      const before = structuredClone(root);
      applyTransformsToPaths(document(root));
      expect(root).toEqual(before);
    });
  });

  describe("leaves documents alone", () => {
    test.each([
      ["a <script>", element("script")],
      ["an event handler", element("g", { onclick: "f()" })],
      [
        "a <style> that imports another",
        element("style", {}, [{ type: "text", value: "@IMPORT 'a.css';" }]),
      ],
      [
        "a prefixed <style> with a stroke",
        element("svg:style", {}, [{ type: "text", value: "path{stroke:red}" }]),
      ],
      [
        "a <style> with a stroke",
        element("style", {}, [{ type: "text", value: "path { stroke: red }" }]),
      ],
      [
        "a <style> with url()",
        element("style", {}, [{ type: "text", value: ".a { fill: url(#g) }" }]),
      ],
      [
        "a <style> that moves elements",
        element("style", {}, [{ type: "text", value: "g { scale: 2 }" }]),
      ],
    ])("with %s", (_, node) => {
      const root = element("svg", {}, [node, path()]);
      expect(apply(root)?.attributes.transform).toBe(transform);
    });

    test("with a linked style sheet", () => {
      const root = element("svg", {}, [path()]);
      applyTransformsToPaths({
        type: "document",
        children: [
          { type: "instruction", target: "xml-stylesheet", value: 'href="a"' },
          root,
        ],
      });
      expect(root).toEqual(element("svg", {}, [path()]));
    });

    test("applies under a <style> that only sets colors", () => {
      const root = element("svg", {}, [
        element("style", {}, [{ type: "text", value: ".a { fill: red }" }]),
        path(),
      ]);
      expect(apply(root)?.attributes.d).toBe(applied);
    });
  });
});
