import {
  getRoot,
  listElements,
  localName,
  styleTexts,
  type SvgDocument,
} from "../ast";
import {
  getPreserveAspectRatio,
  getViewBox,
  removeStyleProperty,
} from "../attributes";
import { sizeAsViewBox } from "../shapes";

/** Whether a style sheet may set the size of the root. */
const sheetMaySize = (document: SvgDocument): boolean =>
  document.children.some(
    (node) => node.type === "instruction" && node.target === "xml-stylesheet",
  ) ||
  styleTexts(listElements(document)).some((text) =>
    /@import|(?<![\w-])(?:width|height)\s*:/i.test(text),
  );

/**
 * Removes `width` and `height` from the root of a document, as attributes and
 * in `style`, so that the page sets its size. The drawing keeps the empty space
 * around it; {@link fitViewBox} trims that.
 *
 * A `viewBox` stays as it is. Without one, the drawing would be cut rather than
 * scaled, so the document gets one of the old size, if both sides are positive
 * lengths in units such as `px` or `mm`. A size in `style` wins over the
 * attributes, as it does in a page.
 *
 * When the old size had other proportions than the `viewBox`, the free space
 * that this left on two sides goes, as the proportions are now those of the
 * `viewBox`.
 *
 * Returns `true` when the root has a `viewBox` and no size, also when it had
 * none before, and `false` when it changed nothing: there is no `viewBox` and
 * the size is missing or relative, such as `100%` or `2em`; the `viewBox` is
 * not valid or empty; `preserveAspectRatio` is `none` or `slice`, so that the
 * drawing depends on the proportions; a `<style>` sets a `width` or `height`,
 * whatever it selects, or there may be one in another file; or the root is not
 * an `<svg>` (ARCHITECTURE.md#remove-the-size).
 *
 * @example
 * ```ts
 * // <svg width="24" height="24"><path d="M4 4h16v16z"/></svg>
 * removeRootDimensions(document); // true
 * // <svg viewBox="0 0 24 24"><path d="M4 4h16v16z"/></svg>
 * ```
 *
 * @throws {TypeError} If the document does not have one root element, as
 *   `getRoot` throws.
 */
export function removeRootDimensions(document: SvgDocument): boolean {
  const root = getRoot(document);
  const { attributes } = root;
  if (localName(root) !== "svg" || sheetMaySize(document)) return false;

  const ratio = getPreserveAspectRatio(root);
  if (ratio?.align === "none" || ratio?.meetOrSlice === "slice") return false;

  if (attributes.viewBox === undefined) {
    const viewBox = sizeAsViewBox(root);
    if (viewBox === undefined) return false;
    attributes.viewBox = viewBox;
  } else {
    const box = getViewBox(root);
    if (box === undefined || !(box.width > 0 && box.height > 0)) return false;
  }
  delete attributes.width;
  delete attributes.height;
  removeStyleProperty(root, "width");
  removeStyleProperty(root, "height");
  return true;
}
