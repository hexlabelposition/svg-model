import type { SvgChild, SvgElement, SvgParent } from "../ast";
import { walk } from "../ast";
import { keepChildren } from "./children";

/** Whether a node stays: anything but a `<metadata>` element. */
const keeps = (node: SvgChild): boolean =>
  node.type !== "element" || node.name !== "metadata";

/**
 * Removes the `<metadata>` elements of a document or element and of all its
 * descendants.
 *
 * `<metadata>` draws nothing; editors write the license, author and title
 * of a drawing there, often as RDF. The pass is a context pass in the sense
 * of ARCHITECTURE.md#what-is-safe: the picture stays the same, but whoever
 * reads the file for that data no longer finds it. `<title>` and `<desc>`,
 * which screen readers use, are kept. Texts that a removed element stood
 * between are joined into one, and namespace declarations that only
 * `<metadata>` used are left for `removeUnusedNamespaces`.
 *
 * @example
 * ```ts
 * // <svg><metadata><rdf:RDF>…</rdf:RDF></metadata><title>Icon</title></svg>
 * removeMetadata(document);
 * // <svg><title>Icon</title></svg>
 * ```
 */
export function removeMetadata(parent: SvgParent): void {
  // The two branches narrow the type of `children`.
  if (parent.type === "document") {
    parent.children = keepChildren(parent.children, keeps);
  } else {
    parent.children = keepChildren(parent.children, keeps);
  }
  walk(parent, (node) => {
    if (node.type === "element") {
      const element: SvgElement = node;
      element.children = keepChildren(element.children, keeps);
    }
    return undefined;
  });
}
