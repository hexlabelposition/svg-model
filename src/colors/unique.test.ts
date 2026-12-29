import { describe, expect, test } from "vitest";
import { createElement as element } from "../ast";
import { replaceColor } from "./replace";
import { getUniqueColors } from "./unique";

const icon = () =>
  element("svg", { fill: "none", color: "#F00" }, [
    element("style", {}, [".a{fill:blue;stroke:rgb(255 0 0)}"]),
    element("path", { fill: "red", stroke: "currentColor" }),
    element("path", { style: "fill:#f008;stroke:url(#g) lime" }),
    element("animate", { attributeName: "fill", values: "#00f;#123456" }),
  ]);

describe("getUniqueColors", () => {
  test("lists each color once, in the order they appear", () => {
    expect(getUniqueColors(icon())).toEqual([
      "#f00",
      "#00f",
      "currentColor",
      "#f008",
      "#0f0",
      "#123456",
    ]);
  });

  test("gives colors that replaceColor finds", () => {
    const root = icon();
    for (const color of getUniqueColors(root)) {
      expect(replaceColor(root, color, "black")).toBeGreaterThan(0);
    }
    expect(getUniqueColors(root)).toEqual(["#000"]);
  });

  test("lists nothing where no color is written", () => {
    const root = element("g", { fill: "none", stroke: "url(#a)" }, [
      element("path"),
    ]);
    const before = structuredClone(root);
    expect(getUniqueColors(root)).toEqual([]);
    expect(root).toEqual(before);
  });
});
