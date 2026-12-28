import { expect, test } from "vitest";
import {
  isWhitespace,
  isWhitespaceCode,
  skipWhitespace,
  trimWhitespace,
} from "./space";

test("the two checks agree on every character of one code unit", () => {
  const found: string[] = [];
  for (let code = 0; code <= 0xffff; code++) {
    const char = String.fromCharCode(code);
    if (isWhitespace(char) !== isWhitespaceCode(code)) {
      throw new Error(`They differ on ${String(code)}`);
    }
    if (isWhitespace(char)) found.push(char);
  }
  expect(found).toEqual(["\t", "\n", "\f", "\r", " "]);
});

test("skipWhitespace stops at other characters and at the end", () => {
  expect(skipWhitespace("a \t\n\f\rb", 1)).toBe(6);
  expect(skipWhitespace("ab", 1)).toBe(1);
  expect(skipWhitespace("a  ", 1)).toBe(3);
});

test("trimWhitespace keeps a non-breaking space", () => {
  expect(trimWhitespace(" \n\u00a0a b\t")).toBe("\u00a0a b");
  expect(trimWhitespace(" \t ")).toBe("");
});
