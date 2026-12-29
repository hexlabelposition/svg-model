import { describe, expect, test } from "vitest";
import { createElement as element, type SvgDocument } from "../ast";
import { hasAnimations } from "./animations";

describe("hasAnimations", () => {
  test.each([
    element("animate"),
    element("svg:set"),
    element("animateTransform"),
    element("path", { style: "fill:red;animation:a 1s" }),
    element("path", { style: "-webkit-animation-name: a !important" }),
    element("style", {}, [".a{Animation: spin 1s}"]),
    element("style", {}, ["@media print{.a{animation-name:b}}"]),
  ])("finds the one in %j", (node) => {
    expect(hasAnimations(node)).toBe(true);
    const document: SvgDocument = {
      type: "document",
      children: [element("svg", {}, [element("g", {}, [node])])],
    };
    expect(hasAnimations(document)).toBe(true);
  });

  test.each([
    element("svg", {}, [element("path")]),
    element("path", { style: "animation:none;animation-duration:1s" }),
    element("path", { style: "animation: NONE !important" }),
    element("path", { style: "transition: fill 1s" }),
    element("path", { animation: "a 1s" }),
    element("style", {}, ["/* animation:a */ .animation{fill:red}"]),
    element("style", {}, ["@keyframes a{to{fill:red}}"]),
    element("text", {}, ["<animate/>"]),
  ])("finds none in %j", (node) => {
    expect(hasAnimations(node)).toBe(false);
  });
});
