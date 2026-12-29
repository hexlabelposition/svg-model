import { describe, expect, test } from "vitest";
import {
  createElement as element,
  type SvgDocument,
  type SvgElement,
} from "../ast";
import { replaceAllColors } from "./replace-all";

const documentOf = (root: SvgElement): SvgDocument => ({
  type: "document",
  children: [root],
});

describe("replaceAllColors", () => {
  test("replaces colors wherever they are written", () => {
    const root = element("svg", { fill: "none", color: "#123" }, [
      element("style", {}, [".a{fill:#f00;stroke:none}"]),
      element("path", { fill: "red", stroke: "currentColor" }),
      element("path", { style: "fill: rgb(1 2 3) !important; opacity: .5" }),
      element("path", { fill: "url(#g) blue", stroke: "url(#g)" }),
      element("stop", { "stop-color": "lime", "stop-opacity": 0.5 }),
      element("animate", { attributeName: "fill", values: "red;none;blue" }),
    ]);
    expect(replaceAllColors(documentOf(root), "teal")).toBe(9);
    expect(root).toEqual(
      element("svg", { fill: "none", color: "teal" }, [
        element("style", {}, [".a{fill:teal;stroke:none}"]),
        element("path", { fill: "teal", stroke: "teal" }),
        element("path", { style: "fill: teal !important; opacity: .5" }),
        element("path", { fill: "url(#g) teal", stroke: "url(#g)" }),
        element("stop", { "stop-color": "teal", "stop-opacity": 0.5 }),
        element("animate", {
          attributeName: "fill",
          values: "teal;none;teal",
        }),
      ]),
    );
  });

  test("keeps transparent colors, but not half-transparent ones", () => {
    const root = element("g", {
      fill: "transparent",
      stroke: "#f000",
      color: "rgb(0 0 0 / 50%)",
    });
    expect(replaceAllColors(root, "red")).toBe(1);
    expect(root.attributes).toEqual({
      fill: "transparent",
      stroke: "#f000",
      color: "red",
    });
  });

  test("writes a color given as an object", () => {
    const root = element("g", { fill: "red" });
    replaceAllColors(root, { type: "currentColor" });
    expect(root.attributes).toEqual({ fill: "currentColor" });
  });

  describe("shapes without a fill", () => {
    test.each([
      element("path"),
      element("g", { stroke: "none" }, [element("text")]),
      element("defs", {}, [element("circle", { fill: "inherit" })]),
    ])("get the color from the root: %j", (child) => {
      const root = element("svg", {}, [child]);
      const before = structuredClone(child);
      expect(replaceAllColors(documentOf(root), "red")).toBe(1);
      expect(root).toEqual(element("svg", { fill: "red" }, [before]));
    });

    test.each([
      element("svg", { fill: "none" }, [element("path")]),
      element("svg", { style: "fill:none" }, [element("path")]),
      element("svg", {}, [element("g", { fill: "none" }, [element("path")])]),
      element("svg", {}, [element("line"), element("title")]),
      element("svg", {}, [element("mask", {}, [element("path")])]),
      element("html", {}, [element("path")]),
    ])("are not there in %j", (root) => {
      const before = structuredClone(root);
      expect(replaceAllColors(documentOf(root), "red")).toBe(0);
      expect(root).toEqual(before);
    });

    test("stay as they are in an element", () => {
      const root = element("svg", {}, [element("path")]);
      expect(replaceAllColors(root, "red")).toBe(0);
      expect(root.attributes).toEqual({});
    });
  });

  describe("masks", () => {
    const content = () => [
      element("rect", { fill: "white" }),
      element("path", { stroke: "currentColor" }),
    ];

    test("keep their colors and what they inherit", () => {
      const mask = element("mask", { stroke: "gray" }, content());
      const root = element("svg", { color: "white" }, [
        element("g", { fill: "#eee", stroke: "red" }, [mask]),
      ]);
      expect(replaceAllColors(documentOf(root), "blue")).toBe(3);
      expect(mask).toEqual(
        element(
          "mask",
          { stroke: "gray", fill: "#eee", color: "white" },
          content(),
        ),
      );
    });

    test("stay black where the root gets a fill", () => {
      const mask = element("mask", {}, content());
      const root = element("svg", {}, [mask, element("path")]);
      expect(replaceAllColors(documentOf(root), "blue")).toBe(1);
      expect(root.attributes).toEqual({ fill: "blue" });
      expect(mask).toEqual(element("mask", { fill: "black" }, content()));
    });
  });

  test.each(["none", "url(#a)", "", "inherit"])("throws for %j", (color) => {
    const root = element("g", { fill: "red" });
    expect(() => replaceAllColors(root, color)).toThrow(TypeError);
    expect(root.attributes).toEqual({ fill: "red" });
  });
});
