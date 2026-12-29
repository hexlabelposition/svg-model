import { describe, expect, test } from "vitest";
import { isClosedPath } from "./closed";
import { parsePath } from "./parse";

describe("isClosedPath", () => {
  test.each([
    ["M0 0H9V9Z", true],
    ["m0 0h9v9z", true],
    ["M0 0H9V9ZM2 2H4V4Z", true],
    // What follows Z without a moveto is a part of its own.
    ["M0 0H9V9ZH5V5Z", true],
    ["M0 0H9V9ZM5 5", true],
    ["M5 5M0 0H9V9Z", true],
    ["M0 0Z", true],
    ["M0 0H9V9", false],
    ["M0 0H9V9L0 0", false],
    ["M0 0H9V9ZM2 2H4", false],
    ["M2 2H4M0 0H9V9Z", false],
    ["M0 0H9V9ZH5", false],
    ["M0 0", false],
    ["", false],
  ])("%j: %j", (d, expected) => {
    const path = parsePath(d);
    expect(path).toBeDefined();
    expect(isClosedPath(path ?? [])).toBe(expected);
  });
});
