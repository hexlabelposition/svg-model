import type { SvgParent } from "../ast";
import { colorKey } from "./replace";
import { scanColors } from "./scan";

/**
 * Lists the different colors of a document or element, the element itself
 * included, each once, in the order they first appear.
 *
 * Colors are found where `extractColors` finds them and compared as
 * `replaceColor` does, so `#F00`, `red` and `rgb(255 0 0)` are one color, and
 * `#f008` is another. Each is given in its normalized form, as `#f00`, or
 * `currentColor`, which `replaceColor` takes as it is.
 *
 * Only colors that are written count: `none` is not a color, and the black of
 * shapes without a `fill` is not listed. To know where each color is used, or
 * how it is written, use {@link extractColors}.
 *
 * @example
 * ```ts
 * // <svg><path fill="#F00" stroke="blue"/><path fill="red" stroke="none"/></svg>
 * getUniqueColors(document); // ["#f00", "#00f"]
 * ```
 */
export function getUniqueColors(parent: SvgParent): string[] {
  const colors = new Set<string>();
  scanColors(parent, ({ color }) => {
    if (color !== undefined) colors.add(colorKey(color));
    return undefined;
  });
  return [...colors];
}
