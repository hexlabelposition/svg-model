import { describe, expect, test } from "vitest";
import { isSameColor } from "./same";

describe("isSameColor", () => {
  test.each([
    ["red", "#F00", true],
    ["rgb(100% 0% 0%)", "hsl(0 100% 50%)", true],
    ["CurrentColor", "currentColor", true],
    ["transparent", "#0000", true],
    ["red", "#f008", false],
    ["red", "#f10000", false],
    ["black", "currentColor", false],
  ])("%s and %s: %j", (a, b, expected) => {
    expect(isSameColor(a, b)).toBe(expected);
    expect(isSameColor(b, a)).toBe(expected);
  });

  test("takes parsed colors", () => {
    const black = { type: "named", name: "black" } as const;
    expect(isSameColor(black, "#000")).toBe(true);
    expect(isSameColor({ type: "currentColor" }, black)).toBe(false);
  });

  test.each(["none", "", "url(#a)"])("throws for %j", (text) => {
    expect(() => isSameColor(text, "red")).toThrow(TypeError);
    expect(() => isSameColor("red", text)).toThrow(TypeError);
  });
});
