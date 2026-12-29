import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { getPathBounds } from "../geometry";
import { parsePath } from "../paths";
import { roundAllPaths } from "./round";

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

const d = "M1.23456 2.34567 L3 4";

/** Rounds the paths of an `<svg>` and returns its root. */
function round(root: SvgElement): SvgElement {
  roundAllPaths(document(root));
  return root;
}

/** The `d` of every `<path>` under an element, in document order. */
function paths(node: SvgElement): (string | undefined)[] {
  return node.children.flatMap((child) =>
    child.type !== "element"
      ? []
      : child.name === "path"
        ? [child.attributes.d]
        : paths(child),
  );
}

const icon = (...children: SvgNode[]) =>
  element("svg", { viewBox: "0 0 24 24" }, children);

describe("roundAllPaths", () => {
  test("rounds to the places of the drawing and minifies", () => {
    expect(paths(round(icon(element("path", { d }))))).toEqual([
      "m1.235 2.346L3 4",
    ]);
  });

  test("keeps the places that arcs need", () => {
    // With 3 places, the first would be 0.08 off and the second 0.24.
    for (const arc of [
      "M3.12344 4.12344 A7.1717 7.1717 0 1 1 17.46584 4.12344",
      "M9.7412 10.0045 A6 5 0 1 0 9.7202 10.0035 Z",
    ]) {
      const [rounded = ""] = paths(round(icon(element("path", { d: arc }))));
      const from = getPathBounds(parsePath(arc) ?? []);
      const to = getPathBounds(parsePath(rounded) ?? []);
      for (const side of ["x", "y", "width", "height"] as const) {
        const moved = Math.abs((from?.[side] ?? 0) - (to?.[side] ?? 9));
        expect(moved, `${side} of ${rounded}`).toBeLessThan(0.0048);
      }
    }
    // Most arcs need no more.
    expect(
      paths(round(icon(element("path", { d: "M0 0A5.12345 5 0 0 1 4 4" })))),
    ).toEqual(["m0 0a5.123 5 0 014 4"]);
  });

  test("uses width and height without a viewBox", () => {
    const root = element("svg", { width: "1000px", height: "500" }, [
      element("path", { d }),
    ]);
    expect(paths(round(root))).toEqual(["m1.23 2.35L3 4"]);
  });

  test("keeps more places inside a scale", () => {
    const root = icon(
      element("g", { transform: "scale(10)" }, [
        element("a", {}, [element("path", { d })]),
      ]),
      element("switch", {}, [element("path", { d, transform: "scale(0.1)" })]),
    );
    expect(paths(round(root))).toEqual([
      "m1.2346 2.3457L3 4",
      "m1.23 2.35L3 4",
    ]);
  });

  test("writes path data only where it is shorter", () => {
    const short = "M1 2 3 4";
    expect(paths(round(icon(element("path", { d: short }))))).toEqual([short]);
  });

  describe("leaves paths alone", () => {
    test.each([
      "defs",
      "symbol",
      "clipPath",
      "mask",
      "marker",
      "pattern",
      "svg",
    ])("inside <%s>", (name) => {
      const root = icon(element(name, {}, [element("path", { d })]));
      expect(paths(round(root))).toEqual([d]);
    });

    test.each(["href", "xlink:href"])(
      "that %s links to, or whose ancestor it links to",
      (link) => {
        const root = icon(
          element("path", { id: "a", d }),
          element("g", { id: "b" }, [element("path", { d })]),
          element("use", { [link]: "#a" }),
          element("use", { [link]: "#b" }),
        );
        expect(paths(round(root))).toEqual([d, d]);
      },
    );

    test.each([
      ["a transform that does not parse", { transform: "rotate(45deg)" }],
      ["a style that moves it", { style: "transform: scale(2)" }],
      ["a style that scales it", { style: "fill: red; scale: 2" }],
    ])("under %s", (_, attributes) => {
      const root = icon(element("g", attributes, [element("path", { d })]));
      expect(paths(round(root))).toEqual([d]);
    });

    test.each(["animateTransform", "animateMotion", "svg:animateMotion"])(
      "with an <%s> child",
      (name) => {
        const root = icon(element("path", { d }, [element(name)]));
        expect(paths(round(root))).toEqual([d]);
      },
    );

    test("under a matrix that draws nothing", () => {
      const root = icon(
        element("g", { transform: "scale(0)" }, [element("path", { d })]),
      );
      expect(paths(round(root))).toEqual([d]);
    });

    test("with path data that does not parse", () => {
      const invalid = "M1.23456 X";
      expect(paths(round(icon(element("path", { d: invalid }))))).toEqual([
        invalid,
      ]);
    });
  });

  describe("leaves documents alone", () => {
    test.each<[string, SvgElement]>([
      ["with a <script>", icon(element("script"), element("path", { d }))],
      [
        "with a <style> that imports another",
        icon(
          element("style", {}, [{ type: "text", value: "@import 'a.css';" }]),
          element("path", { d }),
        ),
      ],
      [
        "with a prefixed <style> that moves elements",
        icon(
          element("svg:style", {}, [{ type: "text", value: "g { scale: 2 }" }]),
          element("path", { d }),
        ),
      ],
      [
        "with a <style> that moves elements",
        icon(
          element("style", {}, [{ type: "text", value: "g { rotate: 5deg }" }]),
          element("path", { d }),
        ),
      ],
      [
        "without a size",
        element("svg", { width: "100%" }, [element("path", { d })]),
      ],
      ["without an <svg> root", element("g", {}, [element("path", { d })])],
    ])("%s", (_, root) => {
      expect(paths(round(root))).toEqual([d]);
    });
  });

  test.each([
    // It needs more places than there are.
    ["1e-105", "M0 0 L1e-105 0 L0 1e-105Z"],
    // The ends need 100, and the arc more.
    ["1e-95", "M0 0 A1e-95 1e-95 0 0 1 1e-95 0"],
    ["1e-94", "M0 0 A1e-94 1e-94 0 0 1 1e-94 0"],
  ])("keeps the outline of a drawing of %s", (size, tiny) => {
    const root = element("svg", { viewBox: `0 0 ${size} ${size}` }, [
      element("path", { d: tiny }),
    ]);
    const [rounded = ""] = paths(round(root));
    const from = getPathBounds(parsePath(tiny) ?? []);
    const to = getPathBounds(parsePath(rounded) ?? []);
    expect(from).toBeDefined();
    for (const side of ["x", "y", "width", "height"] as const) {
      const moved = Math.abs((from?.[side] ?? 0) - (to?.[side] ?? 9));
      expect(moved).toBeLessThan(Number(size) * 1e-3);
    }
  });

  test("rounds under a <style> that does not move elements", () => {
    const root = icon(
      element("style", {}, [{ type: "text", value: ".a { fill: red }" }]),
      element("path", { d }),
    );
    expect(paths(round(root))).toEqual(["m1.235 2.346L3 4"]);
  });
});
