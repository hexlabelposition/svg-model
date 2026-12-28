import type { SvgElement } from "../ast";
import { identity, type SvgMatrix } from "../transforms";
import { createFillBox } from "./bounds";
import { findPath, placeElement, readSheets } from "./place";

/**
 * Returns the matrix from the coordinates of an element to those of a root
 * that contains it: the product of the transforms on the way, its own
 * included, and of the `x`, `y` and `viewBox` of nested `<svg>` elements.
 *
 * The root is the root `<svg>` or any other ancestor, and the result is in the
 * units its children are written in: its own `transform` and `viewBox` are
 * not part of it. For the root itself, it is the identity matrix.
 *
 * Returns `undefined` when the root does not contain the element, or its place
 * cannot be told from the document: it is in `<defs>`, a `<symbol>`, a
 * `<clipPath>` or the like, which are drawn elsewhere, or in a
 * `<foreignObject>`; a `transform` on the way does not parse; a `<style>` under
 * the root moves elements, or a `style` attribute does with a relative value,
 * in 3D or with `zoom` or `offset`; or a `transform-origin` or the size of a
 * nested `<svg>` is relative, other than to the bounds of the element with
 * `transform-box: fill-box`. For an element in a `<symbol>`, pass the symbol as
 * the root.
 *
 * Each call searches the root for the element. For many elements, use
 * {@link getAllElementMatrices}. Animations are not taken into account
 * (ARCHITECTURE.md#layout).
 *
 * @example
 * ```ts
 * // <svg><g transform="translate(5 6)"><rect transform="scale(2)"/></g></svg>
 * getElementMatrix(root, rect); // { a: 2, b: 0, c: 0, d: 2, e: 5, f: 6 }
 * ```
 */
export function getElementMatrix(
  root: SvgElement,
  element: SvgElement,
): SvgMatrix | undefined {
  if (element === root) return identity();
  const path = findPath(root, element);
  if (path === undefined) return undefined;
  const sheets = readSheets(root);
  const fillBox = createFillBox(root, sheets);
  let matrix: SvgMatrix | undefined = identity();
  let parent = root;
  let inText = isTextElement(root);
  for (const next of path) {
    matrix = placeElement(parent, matrix, inText, next, sheets, fillBox);
    if (matrix === undefined) return undefined;
    parent = next;
    inText ||= isTextElement(next);
  }
  return matrix;
}

const isTextElement = ({ name }: SvgElement): boolean => name === "text";

/**
 * Returns the matrix of every element under a root, itself included, in one
 * pass: for each, the result of {@link getElementMatrix}. An element for which
 * that is `undefined` is not in the map.
 *
 * The map describes the document as it was: it does not follow later changes.
 *
 * @example
 * ```ts
 * // <svg><g transform="translate(5 6)"><rect transform="scale(2)"/></g></svg>
 * const matrices = getAllElementMatrices(root);
 * matrices.get(rect); // { a: 2, b: 0, c: 0, d: 2, e: 5, f: 6 }
 * ```
 */
export function getAllElementMatrices(
  root: SvgElement,
): Map<SvgElement, SvgMatrix> {
  const sheets = readSheets(root);
  const fillBox = createFillBox(root, sheets);
  const matrices = new Map<SvgElement, SvgMatrix>();
  const visit = (
    parent: SvgElement,
    outer: SvgMatrix,
    inText: boolean,
  ): void => {
    matrices.set(parent, outer);
    const inside = inText || isTextElement(parent);
    for (const child of parent.children) {
      if (child.type !== "element") continue;
      const matrix = placeElement(
        parent,
        outer,
        inside,
        child,
        sheets,
        fillBox,
      );
      if (matrix !== undefined) visit(child, matrix, inside);
    }
  };
  visit(root, identity(), false);
  return matrices;
}
