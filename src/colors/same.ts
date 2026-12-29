import type { SvgColor } from "./color";
import { colorKey, toColor } from "./replace";

/**
 * Checks whether two colors are the same color, however they are written.
 *
 * They are compared as `replaceColor` does: `#f00`, `red` and `rgb(255 0 0)`
 * are the same, `#f008` is not, as its alpha differs, and a color outside of
 * sRGB is the one that an sRGB screen shows for it. `currentColor` is the same
 * only as itself.
 *
 * @example
 * ```ts
 * isSameColor("red", "#F00"); // true
 * isSameColor("red", "#f008"); // false
 * ```
 *
 * @throws {TypeError} If a string is not a color, such as `none`, or an
 *   `SvgColor` has a value `stringifyColor` cannot write.
 */
export function isSameColor(
  a: SvgColor | string,
  b: SvgColor | string,
): boolean {
  return colorKey(toColor(a)) === colorKey(toColor(b));
}
