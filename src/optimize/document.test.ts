import { describe, expect, test } from "vitest";
import type { SvgDocument, SvgElement } from "../ast";
import { optimizeDocument } from "./document";

const element = (
  name: string,
  attributes: Record<string, string> = {},
  children: SvgElement["children"] = [],
): SvgElement => ({ type: "element", name, attributes, children });

describe("optimizeDocument", () => {
  test("runs every pass", () => {
    const document: SvgDocument = {
      type: "document",
      children: [
        { type: "comment", value: " Generator: editor " },
        element(
          "svg",
          { version: "1.1", "xmlns:a": "urn:a", viewBox: "0 0 24 24" },
          [
            { type: "text", value: "\n  " },
            element("path", { fill: "none", d: "M0 0h24v24H0z" }),
            element("path", {
              style: "fill:#ff0000;fill-opacity:1;stroke:none",
              transform: "translate(2 0)",
              d: "M 2,2 C 4.761,2 7,4.239 7,7 H 2 Z",
            }),
            element("g", { transform: "translate( 1, 0 )", id: "a" }, [
              element("path", { stroke: "red", d: "M 1.23456 0 L 5 5" }),
            ]),
          ],
        ),
      ],
    };
    optimizeDocument(document);
    expect(document.children).toEqual([
      element("svg", { viewBox: "0 0 24 24" }, [
        element("path", { style: "fill:red", d: "m4 2a5 5 0 015 5H4z" }),
        element("g", { transform: "translate(1)", id: "a" }, [
          element("path", { stroke: "red", d: "m1.235 0L5 5" }),
        ]),
      ]),
    ]);
  });

  test("keeps what a page or an editor reads", () => {
    const children = [
      element("metadata", {}, [{ type: "text", value: "a" }]),
      element("path", { id: "a", class: "b", d: "m2 2h9v9" }),
    ];
    const document: SvgDocument = {
      type: "document",
      children: [
        element(
          "svg",
          { "xmlns:inkscape": "urn:i", "inkscape:label": "l" },
          children,
        ),
      ],
    };
    const copy = structuredClone(document);
    optimizeDocument(document);
    expect(document).toEqual(copy);
  });

  test("changes nothing when it throws", () => {
    const document: SvgDocument = {
      type: "document",
      children: [
        { type: "comment", value: "a" },
        element("svg"),
        element("svg"),
      ],
    };
    const copy = structuredClone(document);
    expect(() => {
      optimizeDocument(document);
    }).toThrow(TypeError);
    expect(document).toEqual(copy);
  });
});
