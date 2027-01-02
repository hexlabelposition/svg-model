import { listElements, type SvgElement, type SvgParent } from "../ast";
import { addReference, type SvgReference } from "./find";
import { scanIdReferences } from "./scan";

/** The ids of a document and what refers to them, from `indexReferences`. */
export interface SvgReferenceIndex {
  /**
   * The elements with each id, in document order. More than one means that the
   * id is repeated, and browsers use the first.
   */
  targets: ReadonlyMap<string, readonly SvgElement[]>;
  /**
   * The references to each id, in document order. An id that nothing refers to
   * is not in the map, and one that is not in `targets` has no element.
   */
  references: ReadonlyMap<string, readonly SvgReference[]>;
  /**
   * `false` when there may be references that cannot be read, so an id without
   * references may still be used.
   */
  complete: boolean;
}

/** The list of a key, which is added when the map does not have it. */
function listOf<Item>(map: Map<string, Item[]>, key: string): Item[] {
  let list = map.get(key);
  if (list === undefined) map.set(key, (list = []));
  return list;
}

/**
 * Lists every id in a document or element, itself included, and everything
 * that refers to an id, in one pass. Use it to check many ids, or to find
 * those that are not used, repeated or missing.
 *
 * For an id that an element has, the references are those of
 * {@link findReferences}, and `complete` is `false` in the same cases.
 *
 * A reference to an id that no element has is not always a mistake: a selector
 * in a `<style>` may match nothing, and a link may lead to another part of the
 * page. Such an id is listed without its percent-encoding and escapes.
 *
 * The index describes the document as it was, and does not follow later
 * changes (ARCHITECTURE.md#references).
 *
 * @example
 * ```ts
 * // <svg><linearGradient id="a"/><path fill="url(#a)" mask="url(#b)"/></svg>
 * const { targets, references } = indexReferences(document);
 * references.get("a"); // [{ element: path, attribute: "fill" }]
 * [...references.keys()].filter((id) => !targets.has(id)); // ["b"]
 * ```
 */
export function indexReferences(parent: SvgParent): SvgReferenceIndex {
  const targets = new Map<string, SvgElement[]>();
  for (const element of listElements(parent)) {
    const { id } = element.attributes;
    if (id) listOf(targets, id).push(element);
  }

  const references = new Map<string, SvgReference[]>();
  const scanned = scanIdReferences(parent);
  for (const reference of scanned.references) {
    // An id may be written in two ways, such as `a%20b`, and only one of them
    // is missing when no element has it: the decoded one, which is the last.
    const known = reference.ids.filter((id) => targets.has(id));
    const ids = known.length > 0 ? known : reference.ids.slice(-1);
    for (const id of ids) addReference(listOf(references, id), reference);
  }
  return { targets, references, complete: scanned.complete };
}
