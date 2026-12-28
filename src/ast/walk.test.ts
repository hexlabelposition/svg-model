import { describe, expect, expectTypeOf, test } from "vitest";
import { isElement, isText } from "./guards";
import type {
  SvgChild,
  SvgDocument,
  SvgElement,
  SvgNode,
  SvgParent,
  SvgText,
} from "./types";
import { find, findAll, findAllElements, findElement, walk } from "./walk";

function element(name: string, children: SvgNode[] = []): SvgElement {
  return { type: "element", name, attributes: {}, children };
}

// <!--c--><svg><defs><path/></defs><g><circle/>t</g></svg>
function createDocument(): SvgDocument {
  return {
    type: "document",
    children: [
      { type: "comment", value: "c" },
      element("svg", [
        element("defs", [element("path")]),
        element("g", [element("circle"), { type: "text", value: "t" }]),
      ]),
    ],
  };
}

function label(node: SvgChild): string {
  return node.type === "element" ? node.name : node.type;
}

describe("walk", () => {
  test("visits descendants in document order", () => {
    const visited: string[] = [];
    walk(createDocument(), (node) => {
      visited.push(label(node));
    });
    expect(visited).toEqual([
      "comment",
      "svg",
      "defs",
      "path",
      "g",
      "circle",
      "text",
    ]);
  });

  test("passes the parent and the index", () => {
    const document = createDocument();
    const calls: [string, SvgParent, number][] = [];
    walk(document, (node, parent, index) => {
      calls.push([label(node), parent, index]);
    });

    const svg = document.children[1] as SvgElement;
    const g = svg.children[1] as SvgElement;
    expect(calls[0]).toEqual(["comment", document, 0]);
    expect(calls[1]).toEqual(["svg", document, 1]);
    expect(calls[4]?.[1]).toBe(svg);
    expect(calls[6]).toEqual(["text", g, 1]);
  });

  test("does not visit the starting node", () => {
    const svg = createDocument().children[1] as SvgElement;
    const visited: string[] = [];
    walk(svg, (node) => {
      visited.push(label(node));
    });
    expect(visited[0]).toBe("defs");
  });

  test("skips the children of a node", () => {
    const visited: string[] = [];
    walk(createDocument(), (node) => {
      visited.push(label(node));
      if (label(node) === "defs") return "skip";
    });
    expect(visited).not.toContain("path");
    expect(visited).toContain("g");
  });

  test("stops the walk", () => {
    const visited: string[] = [];
    walk(createDocument(), (node) => {
      visited.push(label(node));
      if (label(node) === "path") return "stop";
    });
    expect(visited).toEqual(["comment", "svg", "defs", "path"]);
  });

  test("walks children replaced by the callback", () => {
    const visited: string[] = [];
    walk(createDocument(), (node) => {
      visited.push(label(node));
      if (isElement(node) && node.name === "defs") {
        node.children = [element("linearGradient")];
      }
    });
    expect(visited).toContain("linearGradient");
    expect(visited).not.toContain("path");
  });

  test("accepts a callback declared to return void", () => {
    const visited: string[] = [];
    function visit(node: SvgChild): void {
      visited.push(label(node));
    }
    walk(createDocument(), visit);
    expect(visited).toHaveLength(7);
  });
});

describe("find", () => {
  test("returns the first match in document order", () => {
    const document = createDocument();
    const svg = document.children[1] as SvgElement;
    expect(
      find(document, (node) => isElement(node) && node.name !== "svg"),
    ).toBe(svg.children[0]);
  });

  test("returns undefined without a match", () => {
    expect(find(createDocument(), () => false)).toBeUndefined();
  });

  test("narrows the result with a type guard", () => {
    expectTypeOf(find(createDocument(), isText)).toEqualTypeOf<
      SvgText | undefined
    >();
    expect(find(createDocument(), isText)?.value).toBe("t");
  });
});

describe("findAll", () => {
  test("returns every match in document order", () => {
    expect(findAll(createDocument(), isElement).map(label)).toEqual([
      "svg",
      "defs",
      "path",
      "g",
      "circle",
    ]);
  });

  test("returns an empty array without a match", () => {
    expect(findAll(createDocument(), () => false)).toEqual([]);
  });

  test("narrows the result with a type guard", () => {
    expectTypeOf(findAll(createDocument(), isElement)).toEqualTypeOf<
      SvgElement[]
    >();
  });
});

describe("findElement", () => {
  test("returns the first element with the name", () => {
    const first = element("path");
    const root = element("svg", [element("g", [first]), element("path")]);
    const found = findElement(root, "path");
    expect(found).toBe(first);
    expectTypeOf(found).toEqualTypeOf<SvgElement | undefined>();
  });

  test("finds the root of a document, but not the element it is given", () => {
    const document = createDocument();
    const svg = findElement(document, "svg");
    expect(svg).toBe(document.children[1]);
    expect(findElement(element("g"), "g")).toBeUndefined();
  });

  test.each(["rect", "", "PATH", "comment"])(
    "returns undefined for %j",
    (name) => {
      expect(findElement(createDocument(), name)).toBeUndefined();
    },
  );

  test("compares the name with its prefix", () => {
    const rect = element("svg:rect");
    const root = element("svg:svg", [rect]);
    expect(findElement(root, "rect")).toBeUndefined();
    expect(findElement(root, "svg:rect")).toBe(rect);
  });
});

describe("findAllElements", () => {
  test("returns every element with the name in document order", () => {
    const inner = element("g");
    const outer = element("g", [element("path"), inner]);
    const last = element("g");
    const root = element("g", [outer, last]);
    const found = findAllElements(root, "g");
    expect(found).toEqual([outer, inner, last]);
    expect(found[1]).toBe(inner);
    expectTypeOf(found).toEqualTypeOf<SvgElement[]>();
    expect(findAllElements(root, "rect")).toEqual([]);
  });

  test("lets the tree change while the result is read", () => {
    const root = element("svg", [element("a"), element("a"), element("b")]);
    for (const found of findAllElements(root, "a")) {
      root.children.splice(root.children.indexOf(found), 1);
    }
    expect(root.children).toEqual([element("b")]);
  });
});
