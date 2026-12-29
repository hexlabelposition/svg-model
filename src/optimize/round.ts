import type { SvgDocument } from "../ast";
import {
  maxDecimals,
  minifyPath,
  normalizePath,
  roundPath,
  type SvgPathSegment,
} from "../paths";
import { arcPoint, toCenterArc } from "../shared";
import { findDrawnPaths } from "./drawn";
import type { MinifiedPaths } from "./paths";
import { getPathDecimalPlaces, largestStretch, tolerance } from "./precision";

/** How many more places than those of the drawing are tried for arcs. */
const morePlaces = 6;

/** Points of every arc of a path, a quarter, a half and three quarters along. */
function arcPoints(path: readonly SvgPathSegment[]): [number, number][] {
  const points: [number, number][] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  for (const segment of normalizePath(path)) {
    if (segment.type === "Z") {
      [x, y] = [startX, startY];
      continue;
    }
    if (segment.type === "A") {
      const { rx, ry, rotation, largeArc, sweep } = segment;
      const arc =
        x === segment.x && y === segment.y
          ? undefined
          : toCenterArc(
              x,
              y,
              rx,
              ry,
              rotation,
              largeArc,
              sweep,
              segment.x,
              segment.y,
            );
      for (const share of [0.25, 0.5, 0.75]) {
        points.push(
          arc === undefined
            ? [x, y]
            : arcPoint(arc, arc.start + share * arc.sweep),
        );
      }
    }
    ({ x, y } = segment);
    if (segment.type === "M") [startX, startY] = [x, y];
  }
  return points;
}

/**
 * Rounds a path to the fewest places, from `decimals` on, that keep its arcs
 * within a distance of where they were, or returns `undefined` when it has to
 * stay as it is.
 *
 * Rounding the ends and the radii of an arc by little may move its middle by
 * much: with a chord close to the diameter, the center moves by about the
 * square root of the error, and with ends next to each other, as in a circle
 * drawn as one arc, the chord turns.
 */
function roundArcs(
  path: readonly SvgPathSegment[],
  decimals: number,
  allowed: number,
): SvgPathSegment[] | undefined {
  const points = arcPoints(path);
  const most = Math.min(decimals + morePlaces, maxDecimals);
  for (let places = decimals; places <= most; places++) {
    const rounded = roundPath(path, places);
    if (points.length === 0) return rounded;
    const moved = arcPoints(rounded);
    const isClose = points.every(([x, y], index) => {
      const [toX, toY] = moved[index] ?? [Infinity, Infinity];
      return Math.hypot(toX - x, toY - y) <= allowed;
    });
    if (isClose) return rounded;
  }
  return undefined;
}

/**
 * Rounds the path data of every `<path>` in a document to the places
 * `getPathDecimalPlaces` gives for it, so that no point moves by more than
 * 10⁻⁴ of the larger side of the drawing, and writes it with `minifyPath`
 * where that is shorter.
 *
 * The drawing is the `viewBox` of the root `<svg>`, or its `width` and
 * `height` in pixels; without either, nothing is rounded. The places of a
 * path follow the transforms of its ancestors and its own, so a path inside
 * `scale(10)` keeps one more. A path keeps more places, or all, where an arc
 * needs them, such as a half circle, whose center moves by more than its ends
 * do. The pass is safe in the sense of ARCHITECTURE.md#what-is-safe
 * only where that matrix is known, so it leaves alone, rather than guess:
 *
 * - every path when the document has a `<script>`, an event handler, a style
 *   sheet that is imported or linked, or a `<style>` that mentions a property
 *   that moves elements, such as `transform` or `scale`;
 * - paths inside any element but `<g>`, `<a>` and `<switch>`, such as
 *   `<defs>`, `<symbol>`, `<clipPath>`, `<mask>`, `<marker>`, `<pattern>` or
 *   a nested `<svg>`, which may draw them elsewhere or at another scale;
 * - paths that an `href` links to, or whose ancestors one links to, since
 *   `<use>` may draw them again at another scale;
 * - paths in or under an element with a `transform` that does not parse, a
 *   `style` that sets such a property, or an `<animateTransform>` or
 *   `<animateMotion>` child;
 * - paths a singular matrix draws nothing of, paths that need more than 100
 *   places, and path data that does not parse.
 *
 * @example
 * ```ts
 * // <svg viewBox="0 0 24 24"><path d="M1.23456 2 L3 4"/><g transform="scale(10)"><path d="M1.23456 2"/></g></svg>
 * roundAllPaths(document);
 * // <svg viewBox="0 0 24 24"><path d="m1.235 2L3 4"/><g transform="scale(10)"><path d="m1.2346 2"/></g></svg>
 * ```
 *
 * @throws {TypeError} If the document does not have exactly one root
 *   element, as in `getRoot`.
 */
export function roundAllPaths(document: SvgDocument): void {
  roundDrawnPaths(document, new Set());
}

/** Does what `roundAllPaths` does, and adds the path data it writes to a set. */
export function roundDrawnPaths(
  document: SvgDocument,
  minified: MinifiedPaths,
): void {
  for (const { element, d, path, matrix, drawing } of findDrawnPaths(
    document,
  )) {
    const decimals = getPathDecimalPlaces(drawing, matrix);
    if (decimals === undefined) continue;
    const size = Math.max(Math.abs(drawing.width), Math.abs(drawing.height));
    const allowed = (tolerance * size) / largestStretch(matrix);
    const rounded = minifyPath(roundArcs(path, decimals, allowed) ?? path);
    minified.add(rounded);
    if (rounded.length < d.length) element.attributes.d = rounded;
  }
}
