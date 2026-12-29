import type { SvgElement, SvgParent } from "./types";
import { walk } from "./walk";

/**
 * Removes an element, with everything in it, from the document or element
 * that contains it at any depth. Nodes do not link to their parents, so the
 * parent is searched for.
 *
 * The element is found by identity: a copy of it is another element. Returns
 * `true` when it was removed, and `false` when nothing changed: it is not in
 * there, or it is the root of the document, which a document cannot be without.
 *
 * Only the element goes: whitespace around it stays, and so do references to
 * its id, which `findReferences` lists.
 *
 * Every call searches again. To remove many elements from a large document,
 * filter the `children` of each element in one `walk` instead.
 *
 * @example
 * ```ts
 * // <svg><title>Dot</title><circle r="8"/></svg>
 * removeElement(document, findElement(document, "title")!); // true
 * // <svg><circle r="8"/></svg>
 *
 * for (const element of findAllElements(document, "metadata")) {
 *   removeElement(document, element);
 * }
 * ```
 */
export function removeElement(parent: SvgParent, element: SvgElement): boolean {
  let removed = false;
  walk(parent, (node, nodeParent, index) => {
    if (node !== element) return;
    if (nodeParent.type !== "document") {
      nodeParent.children.splice(index, 1);
      removed = true;
    }
    return "stop";
  });
  return removed;
}
