import { listElements, localName, type SvgParent } from "../ast";
import { findIdReferences } from "../references";

/**
 * Ids the pass may remove: an ASCII letter or `_`, then letters, digits,
 * `_` and `-`. An id with other characters is rarely made by an editor, and
 * code outside the file may look for it, so it is kept.
 */
const plainId = /^[A-Za-z_][\w-]*$/;

/**
 * Elements whose id is for links from outside the document: `<view>` is
 * only ever used as `file.svg#view`, and an unused `<symbol>` draws nothing
 * except through `<use href="sprite.svg#symbol">`.
 */
const externalTargets: ReadonlySet<string> = new Set(["view", "symbol"]);

/**
 * Removes the `id` attributes that nothing in a document or element refers
 * to, from it and all its descendants.
 *
 * An id counts as used when an `href` or `xlink:href` links to it, also one
 * that an animation sets, a `url(#…)` in any attribute or `<style>` names it,
 * a `<style>` selects by it, an animation's `begin` or `end` waits for it, or
 * an `aria-*` attribute lists it. Ids are kept on `<view>` and `<symbol>`,
 * whatever their namespace prefix is, since these are there for links from
 * outside, and so are ids other than an ASCII letter or `_` followed by
 * letters, digits, `_` and `-`: `path12` may go, `123` stays. A document with a
 * `<script>`, an event handler attribute, a style sheet it imports or links
 * with `<?xml-stylesheet?>`, or an attribute selector such as `[id^="a"]`,
 * which may find any id, keeps every id.
 *
 * The picture stays the same, but a page that styles or scripts the file
 * by id, or links to `file.svg#id`, no longer finds it: the pass is a
 * context pass in the sense of ARCHITECTURE.md#what-is-safe. Pass the document,
 * since references from outside an element passed in are not seen.
 *
 * @example
 * ```ts
 * // <svg><linearGradient id="a"/><path id="path12" fill="url(#a)"/></svg>
 * removeUnusedIds(document);
 * // <svg><linearGradient id="a"/><path fill="url(#a)"/></svg>
 * ```
 */
export function removeUnusedIds(parent: SvgParent): void {
  const references = findIdReferences(parent);
  if (references === undefined) return;
  const referenced = new Set(references.flatMap(({ ids }) => ids));
  for (const element of listElements(parent)) {
    const { id } = element.attributes;
    if (
      id === undefined ||
      referenced.has(id) ||
      !plainId.test(id) ||
      externalTargets.has(localName(element))
    ) {
      continue;
    }
    // `delete` keeps the order of the other attributes.
    delete element.attributes.id;
  }
}
