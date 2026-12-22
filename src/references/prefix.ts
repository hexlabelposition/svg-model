import type { SvgParent } from "../ast";
import {
  findIdReferences,
  isTiming,
  listElements,
  type IdReference,
} from "./scan";

/**
 * Prefixes that need no escape in CSS and URLs and keep an id a valid name.
 */
const validPrefix = /^[A-Za-z_][\w-]*$/;

/** Whether a reference is in the `begin` or `end` of an animation. */
const isInTiming = (reference: IdReference): boolean =>
  "attribute" in reference && isTiming(reference.attribute);

/**
 * Puts a prefix before every `id` in a document or element, itself included,
 * and before every reference to one of them, so that several SVGs can stand
 * in one HTML page without taking each other's gradients, masks or symbols.
 *
 * References are links (`href`, `xlink:href`, also those an animation sets),
 * `url(#…)` in any attribute or `<style>`, selectors in a `<style>`, the
 * `begin` and `end` of animations, and `aria-*` attributes. A reference to an
 * id that is not in the document or element stays as it is, and so does
 * everything else in a value.
 *
 * Returns `true`, or `false` when it changed nothing because it could not
 * update every reference: with a `<script>`, an event handler attribute, a
 * style sheet that is imported or linked, an attribute selector such as
 * `[id^="a"]`, or a prefix with `-` when an animation waits for an id, since
 * `begin="a-b.click"` does not work in browsers. End a prefix with `_` to
 * avoid the last case.
 *
 * Links from outside, such as `file.svg#icon`, and code that looks for an old
 * id no longer find it. Classes and `@keyframes` keep their names. The prefix
 * is added on every call, also to an id that starts with it
 * (docs/MODULES.md#references).
 *
 * @example
 * ```ts
 * // <svg><linearGradient id="a"/><path fill="url(#a)"/></svg>
 * prefixIds(document, "icon1_"); // true
 * // <svg><linearGradient id="icon1_a"/><path fill="url(#icon1_a)"/></svg>
 * ```
 *
 * @throws {TypeError} If the prefix is not an ASCII letter or `_`, followed
 *   by letters, digits, `_` and `-`.
 */
export function prefixIds(parent: SvgParent, prefix: string): boolean {
  if (!validPrefix.test(prefix)) {
    throw new TypeError(`Not a valid id prefix: ${JSON.stringify(prefix)}`);
  }
  const references = findIdReferences(parent);
  if (references === undefined) return false;

  const elements = listElements(parent).filter(
    ({ attributes }) => attributes.id !== undefined && attributes.id !== "",
  );
  const known = new Set(elements.map(({ attributes }) => attributes.id));
  const found = references.filter(({ ids }) => ids.some((id) => known.has(id)));
  if (prefix.includes("-") && found.some(isInTiming)) return false;

  // From the last one, so that the positions before it stay right.
  for (const reference of found.reverse()) {
    const { index } = reference;
    const insert = (value: string): string =>
      value.slice(0, index) + prefix + value.slice(index);
    if ("node" in reference) {
      reference.node.value = insert(reference.node.value);
    } else {
      const { attributes } = reference.element;
      const { attribute } = reference;
      attributes[attribute] = insert(attributes[attribute] ?? "");
    }
  }
  for (const { attributes } of elements) {
    attributes.id = prefix + (attributes.id ?? "");
  }
  return true;
}
