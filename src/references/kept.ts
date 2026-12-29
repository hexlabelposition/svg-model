import { listElements, type SvgParent } from "../ast";
import { findNames } from "./classes";
import { findIdReferences } from "./scan";

/**
 * The names in a document or element that `prefixIds` and `prefixClasses`
 * leave as they are, since what has the name is not in there: ids that
 * something refers to, and classes and animations without a rule. Next to
 * other SVGs, one of theirs could be taken for it.
 *
 * Both sets are empty where the functions would change nothing.
 */
export function findKeptNames(parent: SvgParent): {
  ids: ReadonlySet<string>;
  classes: ReadonlySet<string>;
} {
  const known = new Set(
    listElements(parent).map(({ attributes }) => attributes.id),
  );
  const ids = (findIdReferences(parent) ?? [])
    .filter((reference) => !reference.ids.some((id) => known.has(id)))
    .flatMap((reference) => reference.ids);
  return {
    ids: new Set(ids),
    classes: findNames(parent)?.kept ?? new Set(),
  };
}
