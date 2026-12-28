import type { SvgElement, SvgParent } from "../ast";
import { walk } from "../ast";
import { prefixOf } from "./children";

/**
 * Whether an element or one of its descendants uses a prefix in its name or
 * the name of an attribute, where the prefix means what it means here: a
 * descendant that declares it again starts a scope of its own.
 */
function usesPrefix(element: SvgElement, prefix: string): boolean {
  if (prefixOf(element.name) === prefix) return true;
  for (const name of Object.keys(element.attributes)) {
    if (!name.startsWith("xmlns:") && prefixOf(name) === prefix) return true;
  }
  return element.children.some(
    (child) =>
      child.type === "element" &&
      child.attributes[`xmlns:${prefix}`] === undefined &&
      usesPrefix(child, prefix),
  );
}

function cleanElement(element: SvgElement): void {
  for (const name of Object.keys(element.attributes)) {
    if (!name.startsWith("xmlns:")) continue;
    if (!usesPrefix(element, name.slice(6))) {
      // `delete` keeps the order of the other attributes.
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete element.attributes[name];
    }
  }
}

/**
 * Removes the namespace declarations, `xmlns:prefix` attributes, whose
 * prefix nothing in their scope uses, from a document or element and all
 * its descendants.
 *
 * A declaration nobody uses draws nothing, so the pass is safe in the sense
 * of ARCHITECTURE.md#what-is-safe; it is the step after `removeMetadata` and
 * `removeEditorData`, which leave `xmlns:rdf` or `xmlns:dc` behind. A
 * prefix counts as used by any element or attribute name in the scope,
 * including names that another pass may remove later. The default
 * namespace, `xmlns`, is kept.
 *
 * @example
 * ```ts
 * // <svg xmlns="http://www.w3.org/2000/svg" xmlns:dc="http://purl.org/dc/elements/1.1/"><path/></svg>
 * removeUnusedNamespaces(document);
 * // <svg xmlns="http://www.w3.org/2000/svg"><path/></svg>
 * ```
 */
export function removeUnusedNamespaces(parent: SvgParent): void {
  if (parent.type === "element") cleanElement(parent);
  walk(parent, (node) => {
    if (node.type === "element") cleanElement(node);
    return undefined;
  });
}
