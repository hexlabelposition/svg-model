import type { SvgDocument, SvgElement, SvgNode } from "../ast";
import { getRoot } from "../ast";
import { getLength, getViewBox, type SvgViewBox } from "../attributes";
import { parsePath, type SvgPathSegment } from "../paths";
import { linkedIds, listElements, localName } from "../references";
import {
  getTransformMatrix,
  multiplyMatrix,
  parseTransform,
  type SvgMatrix,
} from "../transforms";
import {
  containers,
  isLinked,
  isStyledToMove,
  mentions,
  movingAnimations,
  movingProperties,
  styleSheets,
} from "./tree";

/**
 * Returns the drawing a path is rounded against: the `viewBox` of the root,
 * or a box of its `width` and `height` in pixels, or `undefined` when its
 * size is unknown.
 */
function drawingOf(root: SvgElement): SvgViewBox | undefined {
  const viewBox = getViewBox(root);
  if (viewBox !== undefined) return viewBox;
  const width = getLength(root, "width");
  const height = getLength(root, "height");
  const pixels = (length: typeof width): number | undefined =>
    length !== undefined && (length.unit === "" || length.unit === "px")
      ? length.value
      : undefined;
  const x = pixels(width);
  const y = pixels(height);
  return x === undefined || y === undefined
    ? undefined
    : { x: 0, y: 0, width: x, height: y };
}

/**
 * Returns the matrix of an element in the coordinates of its parent, or
 * `undefined` when it may be drawn elsewhere or at another scale than its
 * place in the tree tells.
 */
function ownMatrix(
  element: SvgElement,
  linked: ReadonlySet<string>,
): SvgMatrix | undefined {
  if (isLinked(element, linked) || isStyledToMove(element)) return undefined;
  const animated = element.children.some(
    (node) => node.type === "element" && movingAnimations.has(localName(node)),
  );
  if (animated) return undefined;
  const { transform } = element.attributes;
  if (transform === undefined) return getTransformMatrix([]);
  const functions = parseTransform(transform);
  return functions && getTransformMatrix(functions);
}

/** A path whose place and scale in the drawing are known. */
export interface DrawnPath {
  /** The `<path>` and the elements around it, from the root on. */
  chain: readonly SvgElement[];
  element: SvgElement;
  /** Its path data, as written and parsed. */
  d: string;
  path: SvgPathSegment[];
  /** The matrix from the path to the drawing. */
  matrix: SvgMatrix;
  drawing: SvgViewBox;
}

/**
 * Finds the paths of a document that are drawn once, at a scale that is
 * known, as `roundPaths` describes. A document with a `<style>` that
 * mentions one of `words` has none.
 */
export function findDrawnPaths(
  document: SvgDocument,
  words: readonly string[] = [],
): DrawnPath[] {
  const found: DrawnPath[] = [];
  const root = getRoot(document);
  if (root.name !== "svg") return found;
  const sheets = styleSheets(document);
  if (
    sheets === undefined ||
    mentions(sheets, movingProperties) ||
    mentions(sheets, words)
  ) {
    return found;
  }
  const drawing = drawingOf(root);
  if (drawing === undefined) return found;
  const linked = linkedIds(listElements(root));

  const visit = (
    children: readonly SvgNode[],
    matrix: SvgMatrix,
    chain: readonly SvgElement[],
  ): void => {
    for (const element of children) {
      if (element.type !== "element") continue;
      const isPath = element.name === "path";
      if (!isPath && !containers.has(element.name)) continue;
      const own = ownMatrix(element, linked);
      if (own === undefined) continue;
      const combined = multiplyMatrix(matrix, own);
      const inner = [...chain, element];
      if (!isPath) {
        visit(element.children, combined, inner);
        continue;
      }
      const { d } = element.attributes;
      const path = d === undefined ? undefined : parsePath(d);
      if (d === undefined || path === undefined) continue;
      found.push({ chain: inner, element, d, path, matrix: combined, drawing });
    }
  };
  visit(root.children, getTransformMatrix([]), [root]);
  return found;
}
