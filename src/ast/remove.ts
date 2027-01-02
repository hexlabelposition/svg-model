import type { SvgChild, SvgElement, SvgParent } from "./types";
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
 * Every call searches again. To remove many elements, use
 * {@link removeElements}.
 *
 * @example
 * ```ts
 * // <svg><title>Dot</title><circle r="8"/></svg>
 * removeElement(document, findElement(document, "title")!); // true
 * // <svg><circle r="8"/></svg>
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

/**
 * Removes every element that passes the test, with everything in it, from a
 * document or element, in one pass. Returns how many it removed, without
 * counting the elements inside of them.
 *
 * The test gets each element with its parent, in document order, and nothing
 * is removed before the last call, so it sees the whole tree. It is not called
 * for what is in an element that passed, nor for the starting element and the
 * root of the document, which stay.
 *
 * Only the elements go: whitespace around them stays, and so do references to
 * their ids, which `indexReferences` lists.
 *
 * @example
 * ```ts
 * // <svg><desc>a</desc><g><desc>b</desc><path/></g></svg>
 * removeElements(document, ({ name }) => name === "desc"); // 2
 * // <svg><g><path/></g></svg>
 * ```
 */
export function removeElements(
  parent: SvgParent,
  test: (element: SvgElement, parent: SvgElement) => boolean,
): number {
  const removed = new Set<SvgChild>();
  const parents = new Set<SvgElement>();
  walk(parent, (node, nodeParent) => {
    if (node.type !== "element" || nodeParent.type === "document") return;
    if (!test(node, nodeParent)) return;
    removed.add(node);
    parents.add(nodeParent);
    return "skip";
  });
  for (const { children } of parents) {
    // In the same array, as `removeElement` does.
    let length = 0;
    for (const child of children) {
      if (!removed.has(child)) children[length++] = child;
    }
    children.length = length;
  }
  return removed.size;
}
