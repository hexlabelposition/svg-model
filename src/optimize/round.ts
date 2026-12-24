import type { SvgDocument } from "../ast";
import { minifyPath, roundPath } from "../paths";
import { findDrawnPaths } from "./drawn";
import { getPathPrecision } from "./precision";

/**
 * Rounds the path data of every `<path>` in a document to the places
 * `getPathPrecision` gives for it, so that no point moves by more than
 * 10⁻⁴ of the larger side of the drawing, and writes it with `minifyPath`
 * where that is shorter.
 *
 * The drawing is the `viewBox` of the root `<svg>`, or its `width` and
 * `height` in pixels; without either, nothing is rounded. The places of a
 * path follow the transforms of its ancestors and its own, so a path inside
 * `scale(10)` keeps one more. The pass is safe in the sense of docs/OPTIMIZE.md
 * only where that matrix is known, so it leaves alone, rather than guess:
 *
 * - every path when the document has a `<script>`, or a `<style>` that
 *   mentions a property that moves elements, such as `transform` or `scale`;
 * - paths inside any element but `<g>`, `<a>` and `<switch>`, such as
 *   `<defs>`, `<symbol>`, `<clipPath>`, `<mask>`, `<marker>`, `<pattern>` or
 *   a nested `<svg>`, which may draw them elsewhere or at another scale;
 * - paths that an `href` links to, or whose ancestors one links to, since
 *   `<use>` may draw them again at another scale;
 * - paths in or under an element with a `transform` that does not parse, a
 *   `style` that sets such a property, or an `<animateTransform>` or
 *   `<animateMotion>` child;
 * - paths a singular matrix draws nothing of, and path data that does not
 *   parse.
 *
 * @example
 * ```ts
 * // <svg viewBox="0 0 24 24"><path d="M1.23456 2 L3 4"/><g transform="scale(10)"><path d="M1.23456 2"/></g></svg>
 * roundPaths(document);
 * // <svg viewBox="0 0 24 24"><path d="m1.235 2L3 4"/><g transform="scale(10)"><path d="m1.2346 2"/></g></svg>
 * ```
 *
 * @throws {TypeError} If the document does not have exactly one root
 *   element, as in `getRoot`.
 */
export function roundPaths(document: SvgDocument): void {
  for (const { element, d, path, matrix, drawing } of findDrawnPaths(
    document,
  )) {
    const decimals = getPathPrecision(drawing, matrix);
    if (decimals === undefined) continue;
    const rounded = minifyPath(roundPath(path, decimals));
    if (rounded.length < d.length) element.attributes.d = rounded;
  }
}
