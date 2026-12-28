import type { SvgDocument } from "../ast";
import { simplifyPath } from "../geometry";
import { minifyPath } from "../paths";
import { findDrawnPaths } from "./drawn";
import type { MinifiedPaths } from "./paths";
import { largestStretch, tolerance } from "./precision";
import { inheritedValue, isAnimated, isNone } from "./tree";

/** Inherited properties that show the direction a curve ends in. */
const directed: readonly string[] = [
  "stroke",
  "marker",
  "marker-start",
  "marker-mid",
  "marker-end",
];

/**
 * Writes the curves and arcs of every `<path>` in a document in a shorter way
 * with `simplifyPath`, so that no outline moves by more than 10⁻⁴ of the
 * larger side of the drawing, and keeps the result where it is shorter.
 *
 * The drawing and the tolerance of each path are found as in `roundAllPaths`, and
 * the same paths are left alone: those in a document with a `<script>`, whose
 * scale is not known, or that a `<use>` may draw again. So are paths with a
 * stroke or markers, set on them or inherited, which show small changes of
 * direction, paths with an animation, and every path of a document with a
 * `<style>` that mentions strokes or markers.
 *
 * Call it once, after `roundAllPaths`: rounding moves the outline by up to 10⁻⁴
 * too, and rounding after it would undo some of what it saves
 * (ARCHITECTURE.md#simplifying).
 *
 * @example
 * ```ts
 * // <svg viewBox="0 0 24 24"><path d="M2 2C4.761 2 7 4.239 7 7H2z"/></svg>
 * simplifyAllPaths(document);
 * // <svg viewBox="0 0 24 24"><path d="m2 2a5 5 0 015 5H2z"/></svg>
 * ```
 *
 * @throws {TypeError} If the document does not have exactly one root
 *   element, as in `getRoot`.
 */
export function simplifyAllPaths(document: SvgDocument): void {
  simplifyDrawnPaths(document, new Set());
}

/** Does what `simplifyAllPaths` does, and adds the path data it writes to a set. */
export function simplifyDrawnPaths(
  document: SvgDocument,
  minified: MinifiedPaths,
): void {
  for (const found of findDrawnPaths(document, ["stroke", "marker"])) {
    const { element, chain, d, path, matrix, drawing } = found;
    if (
      isAnimated(element) ||
      !directed.every((property) => isNone(inheritedValue(chain, property)))
    ) {
      continue;
    }
    const size = Math.max(Math.abs(drawing.width), Math.abs(drawing.height));
    const allowed = (tolerance * size) / largestStretch(matrix);
    if (!(allowed > 0 && Number.isFinite(allowed))) continue;
    const simplified = minifyPath(simplifyPath(path, allowed));
    minified.add(simplified);
    if (simplified.length < d.length) element.attributes.d = simplified;
  }
}
