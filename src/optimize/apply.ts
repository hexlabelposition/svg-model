import type { SvgDocument, SvgElement } from "../ast";
import { getRoot, listElements } from "../ast";
import { transformPath } from "../geometry";
import { minifyPath, parsePath } from "../paths";
import { linkedIds } from "../references";
import {
  getTransformMatrix,
  invertMatrix,
  parseTransform,
} from "../transforms";
import {
  containers,
  declaredValue,
  inheritedValue,
  isAnimated,
  isLinked,
  isNone,
  isStyledToMove,
  mentions,
  styleSheets,
} from "./tree";

/**
 * Inherited properties whose effect depends on the coordinates of the path:
 * a stroke is scaled with them, a paint server in `userSpaceOnUse` or
 * `objectBoundingBox` units is placed in them, and markers are scaled and
 * turned with them.
 */
const inheritedProperties = [
  "stroke",
  "fill",
  "marker",
  "marker-start",
  "marker-mid",
  "marker-end",
] as const;

/**
 * Properties of the path itself, not inherited, that are applied in its
 * coordinates: clips, masks and filters in `userSpaceOnUse` units, and
 * `vector-effect`, which undoes the transform for the stroke.
 */
const ownProperties = ["clip-path", "mask", "filter", "vector-effect"];

/**
 * Words that a `<style>` may set one of these properties with, so that the
 * pass leaves a document with such a style sheet alone.
 */
const styledWords = [
  // The properties that move elements, as in `movingProperties`, written
  // out: a top-level value must be a literal to be tree-shaken
  // (ARCHITECTURE.md#public-api).
  "transform",
  "translate",
  "rotate",
  "scale",
  "zoom",
  "offset",
  "stroke",
  "marker",
  "url(",
  "clip",
  "mask",
  "filter",
  "vector-effect",
];

/**
 * Whether drawing a path with its transform applied to its path data gives
 * the same picture: nothing it draws, inherits or references depends on
 * its coordinates.
 */
function isApplicable(path: SvgElement, chain: readonly SvgElement[]): boolean {
  if (isAnimated(path) || isStyledToMove(path)) return false;
  for (const property of inheritedProperties) {
    const value = inheritedValue(chain, property);
    if (property === "fill" ? value?.includes("url(") : !isNone(value)) {
      return false;
    }
  }
  return ownProperties.every((property) =>
    isNone(declaredValue(path, property)),
  );
}

function applyTo(path: SvgElement): void {
  const { d, transform } = path.attributes;
  if (d === undefined || transform === undefined) return;
  const functions = parseTransform(transform);
  const segments = parsePath(d);
  if (functions === undefined || segments === undefined) return;
  const matrix = getTransformMatrix(functions);
  // A singular matrix draws nothing, unlike the path it would collapse to.
  if (invertMatrix(matrix) === undefined) return;
  const applied = minifyPath(transformPath(segments, matrix));
  if (applied.length < d.length + transform.length) {
    path.attributes.d = applied;
    // `delete` keeps the order of the other attributes.
    delete path.attributes.transform;
  }
}

function applyIn(
  parent: SvgElement,
  chain: readonly SvgElement[],
  linked: ReadonlySet<string>,
): void {
  for (const element of parent.children) {
    if (element.type !== "element" || isLinked(element, linked)) continue;
    const inner = [...chain, element];
    if (element.name === "path") {
      if (isApplicable(element, inner)) applyTo(element);
    } else if (containers.has(element.name) && !isStyledToMove(element)) {
      applyIn(element, inner, linked);
    }
  }
}

/**
 * Applies the `transform` of every `<path>` in a document to its path data
 * and removes the attribute, where that draws the same picture and makes
 * the document shorter.
 *
 * The path data is drawn through the matrix with `transformPath`
 * (ARCHITECTURE.md#transforms) and written with `minifyPath`. It is kept only
 * when it is shorter than the path data and the transform were, which a
 * translation or a scale usually gives and a rotation, with its long sines,
 * rarely does. A path is left alone, so that the pass is safe in the sense of
 * ARCHITECTURE.md#what-is-safe, when anything depends on its coordinates:
 *
 * - a stroke, which a transform scales, or markers, set on it or inherited;
 * - a fill with `url(…)`, set on it or inherited, since a gradient or
 *   pattern is placed in its coordinates;
 * - `clip-path`, `mask`, `filter` or `vector-effect` on it;
 * - a child element other than `<title>`, `<desc>` and `<metadata>`, such
 *   as an animation, or a `style` that moves it;
 * - an `href` linking to it or an ancestor, since `<use>` may give it a
 *   stroke;
 * - an ancestor other than `<g>`, `<a>` and `<switch>`;
 * - a transform or path data that does not parse, or a matrix without an
 *   inverse, which draws nothing.
 *
 * A document with a `<script>`, an event handler, a style sheet that is
 * imported or linked, or a `<style>` that mentions a stroke, markers,
 * `url(…)`, clips, masks, filters, `vector-effect` or a property that moves
 * elements, is left alone, since it may change any path.
 *
 * @example
 * ```ts
 * // <svg><path transform="translate(10 0)" d="M0 0 L10 10"/></svg>
 * applyTransformsToPaths(document);
 * // <svg><path d="m10 0 10 10"/></svg>
 * ```
 *
 * @throws {TypeError} If the document does not have exactly one root
 *   element, as in `getRoot`.
 */
export function applyTransformsToPaths(document: SvgDocument): void {
  const root = getRoot(document);
  const sheets = styleSheets(document);
  if (sheets === undefined || mentions(sheets, styledWords)) return;
  applyIn(root, [root], linkedIds(listElements(root)));
}
