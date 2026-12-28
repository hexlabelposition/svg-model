import type { SvgDocument } from "../ast";
import { getRoot } from "../ast";
import { minifyAllColors } from "../colors";
import { applyTransformsToPaths } from "./apply";
import { removeComments } from "./comments";
import { removeInvisibleElements } from "./invisible";
import { removeUnusedNamespaces } from "./namespaces";
import { minifyOtherPaths, type MinifiedPaths } from "./paths";
import { removeRedundantAttributes } from "./redundant";
import { roundDrawnPaths } from "./round";
import { simplifyDrawnPaths } from "./simplify";
import { minifyAllTransforms } from "./transforms";
import { removeFormattingWhitespace } from "./whitespace";

/**
 * The safe preset: makes a document smaller with every pass that draws the
 * same picture, in this order: `removeComments`, `removeInvisibleElements`,
 * `removeRedundantAttributes`, `minifyAllColors`, `applyTransformsToPaths`,
 * `roundAllPaths`, `simplifyAllPaths`, `minifyAllPaths`, `minifyAllTransforms`,
 * `removeUnusedNamespaces` and `removeFormattingWhitespace`.
 *
 * The outlines of paths move by at most about 2 × 10⁻⁴ of the larger side of
 * the drawing, 0.2 px in one shown 1000 px wide. Run it on the original
 * rather than on its own output, since rounding again may add to that.
 *
 * The file shown on its own looks the same (ARCHITECTURE.md#what-is-safe),
 * but a page or an editor may miss what is gone, such as hidden layers and
 * comments. What only they read is kept: call `removeMetadata`,
 * `removeEditorData` and `removeUnusedIds` before it to remove that too.
 *
 * There are no options: for another set of passes, call them one by one. A
 * minor version may add a pass that draws the same picture, so do not rely
 * on the exact output.
 *
 * @example
 * ```ts
 * // <svg version="1.1" viewBox="0 0 24 24">
 * //   <path fill="none" d="M0 0h24v24H0z"/>
 * //   <path fill="#ff0000" d="M 2,2 C 4.761,2 7,4.239 7,7 H 2 Z"/>
 * // </svg>
 * optimizeDocument(document);
 * // <svg viewBox="0 0 24 24"><path fill="red" d="m2 2a5 5 0 015 5H2z"/></svg>
 * ```
 *
 * @throws {TypeError} If the document does not have exactly one root
 *   element, as in `getRoot`. The document is then left as it is.
 */
export function optimizeDocument(document: SvgDocument): void {
  // Throws before the first pass changes anything.
  getRoot(document);
  removeComments(document);
  removeInvisibleElements(document);
  // What it leaves in `style` and attributes is what the next ones read.
  removeRedundantAttributes(document);
  minifyAllColors(document);
  // Before rounding, which follows the transforms that are left.
  applyTransformsToPaths(document);
  // What these write is as short as it gets, so `minifyAllPaths` skips it.
  const minified: MinifiedPaths = new Set();
  roundDrawnPaths(document, minified);
  simplifyDrawnPaths(document, minified);
  minifyOtherPaths(document, minified);
  minifyAllTransforms(document);
  removeUnusedNamespaces(document);
  removeFormattingWhitespace(document);
}
