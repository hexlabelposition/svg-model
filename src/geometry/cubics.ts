import {
  normalizePath,
  type SvgClosePath,
  type SvgCubicCurveTo,
  type SvgMoveTo,
  type SvgPathSegment,
} from "../paths";
import { arcPoint, toCenterArc, type CenterArc } from "../shared";

/**
 * One command of a path of cubic curves, as `pathToCubics` returns it: an
 * absolute `M` or `C`, or `Z`.
 *
 * @example
 * ```ts
 * // d="M0 0 C1 0 2 1 2 2 Z"
 * const path: SvgCubicPathSegment[] = [
 *   { type: "M", x: 0, y: 0 },
 *   { type: "C", x1: 1, y1: 0, x2: 2, y2: 1, x: 2, y: 2 },
 *   { type: "Z" },
 * ];
 * ```
 */
export type SvgCubicPathSegment =
  | (SvgMoveTo & { type: "M" })
  | (SvgCubicCurveTo & { type: "C" })
  | (SvgClosePath & { type: "Z" });

/** The derivative of `arcPoint` by the angle. */
function arcTangent(arc: CenterArc, theta: number): [number, number] {
  const cos = Math.cos(arc.phi);
  const sin = Math.sin(arc.phi);
  const ex = -arc.rx * Math.sin(theta);
  const ey = arc.ry * Math.cos(theta);
  return [cos * ex - sin * ey, sin * ex + cos * ey];
}

/** Appends the curves of an arc from `from` to `to`, a quarter turn at most. */
function pushArc(
  arc: CenterArc,
  from: readonly [number, number],
  to: readonly [number, number],
  result: SvgCubicPathSegment[],
): void {
  // The margin keeps rounding from adding a curve to a half or a full turn.
  const count = Math.max(
    1,
    Math.ceil(Math.abs(arc.sweep) / (Math.PI / 2) - 1e-9),
  );
  const step = arc.sweep / count;
  // The length of the handles for which the middle of a curve is on the arc.
  const handle = (4 / 3) * Math.tan(step / 4);

  let [x, y] = from;
  let [dx, dy] = arcTangent(arc, arc.start);
  for (let index = 1; index <= count; index += 1) {
    const theta = arc.start + index * step;
    // The end point is known exactly.
    const [endX, endY] = index === count ? to : arcPoint(arc, theta);
    const [endDx, endDy] = arcTangent(arc, theta);
    result.push({
      type: "C",
      x1: x + handle * dx,
      y1: y + handle * dy,
      x2: endX - handle * endDx,
      y2: endY - handle * endDy,
      x: endX,
      y: endY,
    });
    [x, y, dx, dy] = [endX, endY, endDx, endDy];
  }
}

/**
 * Converts a path to cubic curves: the result has only absolute `M` and `C`,
 * and `Z`, for morphing one path into another, or for a canvas or a font.
 *
 * Lines and quadratic curves are drawn the same up to the rounding of
 * doubles, a line at a constant speed. Arcs are approximated, as cubic curves
 * cannot draw an ellipse: one curve for each quarter turn or less, at most
 * 0.03% of the radius away from the arc. An arc with a zero radius is a line,
 * and one that ends where it starts is left out, as SVG does not draw it.
 *
 * `Z` stays, so a closed path stays closed; the line it draws has no curve of
 * its own. Numbers are not rounded.
 *
 * @example
 * ```ts
 * stringifyPath(pathToCubics(parsePath("M0 0 h3 q3 0 3 3 z")!));
 * // "M0 0 C1 0 2 0 3 0 C5 0 6 1 6 3 Z"
 *
 * stringifyPath(roundPath(pathToCubics(parsePath("M0 0 a5 5 0 0 1 5 5")!), 2));
 * // "M0 0 C2.76 0 5 2.24 5 5"
 * ```
 *
 * @throws {TypeError} If the first segment is not `M` or `m` or a segment
 *   has an unknown type, as in `normalizePath`.
 */
export function pathToCubics(
  path: readonly SvgPathSegment[],
): SvgCubicPathSegment[] {
  const result: SvgCubicPathSegment[] = [];
  // The current point and the start of the current subpath, where `Z` goes.
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;

  for (const segment of normalizePath(path)) {
    if (segment.type === "Z") {
      result.push(segment);
      x = startX;
      y = startY;
      continue;
    }
    const { x: endX, y: endY } = segment;
    if (segment.type === "M") {
      startX = endX;
      startY = endY;
      result.push(segment);
    } else if (segment.type === "C") {
      result.push(segment);
    } else if (segment.type === "Q") {
      const { x1, y1 } = segment;
      result.push({
        type: "C",
        x1: x + (2 * (x1 - x)) / 3,
        y1: y + (2 * (y1 - y)) / 3,
        x2: endX + (2 * (x1 - endX)) / 3,
        y2: endY + (2 * (y1 - endY)) / 3,
        x: endX,
        y: endY,
      });
    } else if (segment.type === "L" || x !== endX || y !== endY) {
      const arc =
        segment.type === "A"
          ? toCenterArc(
              x,
              y,
              segment.rx,
              segment.ry,
              segment.rotation,
              segment.largeArc,
              segment.sweep,
              endX,
              endY,
            )
          : undefined;
      if (arc !== undefined) {
        pushArc(arc, [x, y], [endX, endY], result);
      } else {
        result.push({
          type: "C",
          x1: x + (endX - x) / 3,
          y1: y + (endY - y) / 3,
          x2: endX - (endX - x) / 3,
          y2: endY - (endY - y) / 3,
          x: endX,
          y: endY,
        });
      }
    }
    x = endX;
    y = endY;
  }

  return result;
}
