import type { SvgElement, SvgParent } from "../ast";
import { walk } from "../ast";
import { minifyTransform, parseTransform } from "../transforms";

/** The attributes whose value is a transform list. */
const transformAttributes = [
  "transform",
  "gradientTransform",
  "patternTransform",
] as const;

/**
 * The shortest transform list that is not empty and does nothing. A
 * gradient or pattern that links to another with `href` takes its
 * `gradientTransform` or `patternTransform` when it has none, so an identity
 * there cannot be removed.
 */
const identity = "scale(1)";

function minifyElement(element: SvgElement): void {
  const { attributes } = element;
  const linked =
    attributes.href !== undefined || attributes["xlink:href"] !== undefined;
  for (const name of transformAttributes) {
    const value = attributes[name];
    if (value === undefined) continue;
    const functions = parseTransform(value);
    if (functions === undefined) continue;
    let minified = minifyTransform(functions);
    if (minified === "") {
      if (name === "transform" || !linked) {
        // `delete` keeps the order of the other attributes.
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete attributes[name];
        continue;
      }
      minified = identity;
    }
    if (minified.length < value.length) attributes[name] = minified;
  }
}

/**
 * Writes every `transform`, `gradientTransform` and `patternTransform` in a
 * document or element, the element itself included, with
 * `minifyTransform`, where that is shorter than it is written, and removes
 * the ones that do nothing.
 *
 * Every list gives exactly the matrix it gave, so the pass is safe in the
 * sense of ARCHITECTURE.md#what-is-safe. A `gradientTransform` or
 * `patternTransform` that does nothing is kept, as `scale(1)`, on an element
 * with `href` or `xlink:href`: without it, the element would take the one of
 * the element it links to. A list that does not parse is left as it is.
 *
 * @example
 * ```ts
 * // <svg><g transform="matrix(1, 0, 0, 1, 10, 20)"><path transform="rotate(0)"/></g></svg>
 * minifyAllTransforms(document);
 * // <svg><g transform="translate(10 20)"><path/></g></svg>
 * ```
 */
export function minifyAllTransforms(parent: SvgParent): void {
  if (parent.type === "element") minifyElement(parent);
  walk(parent, (node) => {
    if (node.type === "element") minifyElement(node);
    return undefined;
  });
}
