import type { SvgElement, SvgParent } from "../ast";
import { walk } from "../ast";
import { minifyPath, parsePath } from "../paths";

/**
 * The elements whose `d` attribute is path data: `<path>`, and the SVG 1.1
 * font elements `<glyph>` and `<missing-glyph>`.
 */
const pathElements: ReadonlySet<string> = new Set([
  "path",
  "glyph",
  "missing-glyph",
]);

/**
 * Path data that `minifyPath` wrote, which it cannot make shorter. The passes
 * that `optimizeDocument` runs in a row share it to skip that work.
 */
export type MinifiedPaths = Set<string>;

function minifyElement(element: SvgElement, minified: MinifiedPaths): void {
  const { d } = element.attributes;
  if (d === undefined || !pathElements.has(element.name)) return;
  if (minified.has(d)) return;
  const path = parsePath(d);
  if (path === undefined) return;
  const written = minifyPath(path);
  if (written.length < d.length) element.attributes.d = written;
}

/**
 * Writes the path data of every `<path>`, `<glyph>` and `<missing-glyph>`
 * in a document or element, the element itself included, with
 * `minifyPath`, where that is shorter than it is written.
 *
 * No number is rounded, so every path draws exactly as it did and the pass
 * is safe in the sense of ARCHITECTURE.md#what-is-safe; round first, with
 * `roundPath`, to make paths shorter still. Path data that does not parse is
 * left as it is, and so are prefixed elements such as `<svg:path>`.
 *
 * @example
 * ```ts
 * // <svg><path d="M 10 20 L 10 30 L 15.5 30 Z"/></svg>
 * minifyAllPaths(document);
 * // <svg><path d="m10 20v10h5.5z"/></svg>
 * ```
 */
export function minifyAllPaths(parent: SvgParent): void {
  minifyOtherPaths(parent, new Set());
}

/** Does what `minifyAllPaths` does, but for the paths that are known to be short. */
export function minifyOtherPaths(
  parent: SvgParent,
  minified: MinifiedPaths,
): void {
  if (parent.type === "element") minifyElement(parent, minified);
  walk(parent, (node) => {
    if (node.type === "element") minifyElement(node, minified);
    return undefined;
  });
}
