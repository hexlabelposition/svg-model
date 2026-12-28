import { describe, expect, test } from "vitest";
import { parse, SvgParseError } from "../parse";
import { stringify } from "../stringify";
import { optimizeDocument } from "./document";
import { optimizeSvgString } from "./string";

describe("optimizeSvgString", () => {
  test("returns the optimized markup", () => {
    expect(
      optimizeSvgString(
        '<svg><!-- a --><path fill="#ff0000" d="M 0 0 L 9 0 L 9 9 Z"/></svg>',
      ),
    ).toBe('<svg><path fill="red" d="m0 0h9v9z"/></svg>');
  });

  test("does the same as the three functions", () => {
    const input = `<?xml version="1.0"?>
<!DOCTYPE svg>
<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 24 24">
  <title>A &amp; B</title>
  <path fill="none" d="M0 0h24v24H0z"/>
  <path fill="#ff0000" d="M 2,2 C 4.761,2 7,4.239 7,7 H 2 Z"/>
</svg>`;
    const document = parse(input);
    optimizeDocument(document);
    expect(optimizeSvgString(input)).toBe(stringify(document));
    expect(optimizeSvgString(input).length).toBeLessThan(input.length);
  });

  test.each(["", "<svg><g></svg>", "<svg/><svg/>"])(
    "throws for %j as parse does",
    (input) => {
      expect(() => optimizeSvgString(input)).toThrow(SvgParseError);
    },
  );
});
