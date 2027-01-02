import type { SvgElement, SvgParent } from "../ast";
import { scanIdReferences, type IdReference } from "./scan";

/** A reference to an id, from `findReferences`. */
export interface SvgReference {
  /** The element that refers to the id. */
  element: SvgElement;
  /**
   * The attribute that does. It is left out for a `<style>` that refers to the
   * id in its text.
   */
  attribute?: string;
}

/** The result of `findReferences`. */
export interface SvgReferences {
  /** The references, in document order. */
  references: SvgReference[];
  /**
   * `false` when there may be references that cannot be read, so an empty list
   * does not mean that nothing uses the id.
   */
  complete: boolean;
}

/**
 * Adds a reference to the list of an id, unless the list has the same
 * attribute or `<style>` already. Those of one value follow each other.
 */
export function addReference(
  list: SvgReference[],
  reference: IdReference,
): void {
  const { element } = reference;
  const attribute = "attribute" in reference ? reference.attribute : undefined;
  const last = list.at(-1);
  if (last?.element === element && last.attribute === attribute) return;
  list.push(attribute === undefined ? { element } : { element, attribute });
}

/**
 * Finds what refers to an id in a document or element, itself included: the
 * shapes that a gradient fills, the `<use>` of a symbol, the text that a mask
 * covers.
 *
 * References are links (`href`, `xlink:href`, also those an animation sets),
 * `url(#…)` in any attribute or `<style>`, selectors in a `<style>`, the
 * `begin` and `end` of animations, and `aria-*` attributes. An attribute or a
 * `<style>` that refers to the id more than once is listed once. The id does
 * not have to exist, so this also finds broken references.
 *
 * `complete` is `false` with a `<script>`, an event handler attribute, a style
 * sheet that is imported or linked, or an attribute selector such as
 * `[id^="a"]`: they may use the id in a way that cannot be read. Check it
 * before removing an element without references.
 *
 * Only direct references are listed: when a path uses a gradient that links to
 * another, the path is not one of the second gradient
 * (ARCHITECTURE.md#references).
 *
 * Each call reads the whole document. For many ids, use {@link indexReferences}.
 *
 * @example
 * ```ts
 * // <svg><linearGradient id="a"/><path fill="url(#a)"/></svg>
 * findReferences(document, "a");
 * // { references: [{ element: path, attribute: "fill" }], complete: true }
 * ```
 */
export function findReferences(parent: SvgParent, id: string): SvgReferences {
  const { references, complete } = scanIdReferences(parent);
  const found: SvgReference[] = [];
  for (const reference of references) {
    if (reference.ids.includes(id)) addReference(found, reference);
  }
  return { references: found, complete };
}
