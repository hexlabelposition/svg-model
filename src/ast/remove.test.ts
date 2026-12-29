import { describe, expect, test } from "vitest";
import { clone } from "./clone";
import { createElement as element } from "./create";
import { removeElement } from "./remove";
import type { SvgDocument } from "./types";
import { findAllElements } from "./walk";

describe("removeElement", () => {
  test("removes a child and what is in it", () => {
    const title = element("title", {}, ["Dot"]);
    const root = element("svg", {}, ["\n", title, "\n", element("path")]);
    expect(removeElement(root, title)).toBe(true);
    expect(root).toEqual(element("svg", {}, ["\n", "\n", element("path")]));
    expect(title).toEqual(element("title", {}, ["Dot"]));
  });

  test("finds the element at any depth of a document", () => {
    const path = element("path");
    const group = element("g", {}, [element("g", {}, [path]), element("path")]);
    const document: SvgDocument = {
      type: "document",
      children: [element("svg", {}, [group])],
    };
    expect(removeElement(document, path)).toBe(true);
    expect(group).toEqual(element("g", {}, [element("g"), element("path")]));
    expect(removeElement(document, path)).toBe(false);
  });

  test("removes only that element, not one like it", () => {
    const [a, b] = [element("path"), element("path")];
    const root = element("svg", {}, [a, b]);
    expect(removeElement(root, clone(a))).toBe(false);
    expect(removeElement(root, b)).toBe(true);
    expect(root.children).toHaveLength(1);
    expect(root.children[0]).toBe(a);
  });

  test("removes elements in a loop, one inside another too", () => {
    const root = element("svg", {}, [
      element("g", {}, [element("g"), element("path")]),
      element("path"),
      element("g"),
    ]);
    const results = findAllElements(root, "g").map((group) =>
      removeElement(root, group),
    );
    // The second one is gone with the first.
    expect(results).toEqual([true, false, true]);
    expect(root).toEqual(element("svg", {}, [element("path")]));
  });

  test("keeps the root", () => {
    const root = element("svg");
    const document: SvgDocument = { type: "document", children: [root] };
    expect(removeElement(document, root)).toBe(false);
    expect(removeElement(root, root)).toBe(false);
    expect(document.children).toEqual([root]);
  });
});
