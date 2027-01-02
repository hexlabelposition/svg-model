import { describe, expect, test } from "vitest";
import { clone } from "./clone";
import { createElement as element } from "./create";
import { removeElement, removeElements } from "./remove";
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

describe("removeElements", () => {
  const isGroup = ({ name }: { name: string }) => name === "g";

  test("removes elements at any depth and keeps other nodes", () => {
    const group = element("g", {}, [element("path"), "a", element("desc")]);
    const root = element("svg", {}, ["\n", element("desc"), "\n", group]);
    const { children } = root;
    expect(removeElements(root, ({ name }) => name === "desc")).toBe(2);
    expect(root).toEqual(
      element("svg", {}, [
        "\n",
        "\n",
        element("g", {}, [element("path"), "a"]),
      ]),
    );
    expect(root.children).toBe(children);
  });

  test("counts an element inside a removed one with it", () => {
    const inner = element("g", {}, [element("g"), element("path")]);
    const outer = element("g", {}, [inner]);
    const root = element("svg", {}, [outer, element("path"), element("g")]);
    const tested: string[] = [];
    const count = removeElements(root, (one) => {
      tested.push(one.name);
      return isGroup(one);
    });
    expect(count).toBe(2);
    expect(tested).toEqual(["g", "path", "g"]);
    expect(root).toEqual(element("svg", {}, [element("path")]));
    // What is removed stays whole.
    expect(outer.children).toEqual([inner]);
    expect(inner.children).toHaveLength(2);
  });

  test("keeps the starting element and the root of a document", () => {
    const root = element("g", {}, [element("g"), element("g")]);
    const document: SvgDocument = { type: "document", children: [root] };
    expect(removeElements(document, isGroup)).toBe(2);
    expect(removeElements(root, isGroup)).toBe(0);
    expect(document.children).toEqual([element("g")]);
  });

  test("calls the test with the parent, on the whole tree", () => {
    const root = element("svg", {}, [element("a"), element("b")]);
    const count = removeElements(
      root,
      (one, parent) => parent === root && parent.children.length === 2,
    );
    expect(count).toBe(2);
    expect(root.children).toEqual([]);
  });

  test("changes nothing when the test throws", () => {
    const root = element("svg", {}, [element("a"), element("b")]);
    const copy = clone(root);
    expect(() =>
      removeElements(root, ({ name }) => {
        if (name === "b") throw new Error("b");
        return true;
      }),
    ).toThrow("b");
    expect(root).toEqual(copy);
  });
});
