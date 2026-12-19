import type { SvgSourcePoint } from "../ast";

/**
 * Returns a function that gives the point of an offset in `input`. Offsets
 * must not decrease between calls, so each character is scanned only once.
 * Line breaks are `\n`, `\r\n` and `\r`, as in `SvgParseError`.
 */
export function createPointTracker(
  input: string,
): (offset: number) => SvgSourcePoint {
  let index = 0;
  let line = 1;
  let lineStart = 0;

  return (offset) => {
    for (; index < offset; index++) {
      const char = input.charCodeAt(index);
      // "\n", or "\r" not followed by "\n".
      if (
        char === 0xa ||
        (char === 0xd && input.charCodeAt(index + 1) !== 0xa)
      ) {
        line++;
        lineStart = index + 1;
      }
    }
    return { line, column: offset - lineStart + 1, offset };
  };
}
