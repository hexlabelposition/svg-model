import type { SvgPathSegment } from "../paths";
import type { SvgPoint } from "../transforms";
import { arcPoint } from "../shared";
import {
  measureSegments,
  relativeTolerance,
  type Interval,
  type MeasuredSegment,
  type Speed,
} from "./length";
import { integrate } from "./quadrature";

/**
 * A point on a path and the direction the path has there.
 *
 * @example
 * ```ts
 * // Halfway down a vertical line from (0, 0) to (0, 10)
 * const point: SvgPathPoint = { x: 0, y: 5, angle: 90 };
 * ```
 */
export interface SvgPathPoint extends SvgPoint {
  /**
   * The angle of the tangent in degrees, from -180 to 180, as `rotate()`
   * takes it: 0 points along the x axis and 90 along the y axis, down.
   */
  angle: number;
}

/**
 * The most steps the search for a parameter takes. Newton's method needs a
 * few; halving alone reaches the precision of a double in about 60.
 */
const maxSteps = 80;

/**
 * Returns the parameter at which a segment with a varying speed has drawn a
 * distance: the inverse of its length.
 *
 * The interval that holds the distance is found first, so the speed is
 * smooth on the one that is searched. There Newton's method runs inside a
 * bracket, which is halved when a step would leave it.
 */
function parameterAt(
  { at, bound }: Speed,
  intervals: readonly Interval[],
  distance: number,
): number {
  let rest = distance;
  for (const { start, end, length } of intervals) {
    if (rest > length) {
      rest -= length;
      continue;
    }

    const drawnTo = (t: number): number =>
      integrate(at, start, t, relativeTolerance * bound * (t - start));

    let low = start;
    let high = end;
    let t = length === 0 ? start : start + (end - start) * (rest / length);
    for (let step = 0; step < maxSteps; step++) {
      const error = drawnTo(t) - rest;
      if (Math.abs(error) <= relativeTolerance * bound) break;
      if (error > 0) high = t;
      else low = t;
      const next = t - error / at(t);
      t = next > low && next < high ? next : (low + high) / 2;
    }
    return t;
  }
  return 1;
}

/**
 * The first of some vectors that has a direction, as an angle in degrees; 0
 * when none does.
 */
function angleOf(...vectors: readonly (readonly [number, number])[]): number {
  const [x, y] = vectors.find(([x, y]) => x !== 0 || y !== 0) ?? [1, 0];
  // `+ 0` turns -0 into 0, so a line to the left has the angle 180, not -180.
  return (Math.atan2(y + 0, x) * 180) / Math.PI;
}

/**
 * The point and direction of a segment at a parameter.
 */
function pointAt(measured: MeasuredSegment, t: number): SvgPathPoint {
  const { segment, x0, y0, x, y, arc } = measured;
  const s = 1 - t;
  // Where a curve stops, its first derivative is zero, and it arrives
  // against the second derivative and leaves along it.
  const turn = t > 0 ? -1 : 1;

  let point: readonly [number, number];
  let angle: number;
  if (segment.type === "C") {
    const { x1, y1, x2, y2 } = segment;
    const derivatives = (
      p0: number,
      p1: number,
      p2: number,
      p3: number,
    ): [number, number, number] => {
      const a = p1 - p0;
      const b = p2 - p1;
      const c = p3 - p2;
      return [
        s * s * a + 2 * s * t * b + t * t * c,
        turn * (s * (b - a) + t * (c - b)),
        a - 2 * b + c,
      ];
    };
    const [dx, ddx, dddx] = derivatives(x0, x1, x2, x);
    const [dy, ddy, dddy] = derivatives(y0, y1, y2, y);
    angle = angleOf([dx, dy], [ddx, ddy], [dddx, dddy]);
    const along = (p0: number, p1: number, p2: number, p3: number) =>
      s * s * s * p0 + 3 * s * s * t * p1 + 3 * s * t * t * p2 + t * t * t * p3;
    point = [along(x0, x1, x2, x), along(y0, y1, y2, y)];
  } else if (segment.type === "Q") {
    const { x1, y1 } = segment;
    angle = angleOf(
      [s * (x1 - x0) + t * (x - x1), s * (y1 - y0) + t * (y - y1)],
      [turn * (x - 2 * x1 + x0), turn * (y - 2 * y1 + y0)],
    );
    const along = (p0: number, p1: number, p2: number) =>
      s * s * p0 + 2 * s * t * p1 + t * t * p2;
    point = [along(x0, x1, x), along(y0, y1, y)];
  } else if (arc !== undefined) {
    const theta = arc.start + t * arc.sweep;
    const direction = Math.sign(arc.sweep);
    const ex = -direction * arc.rx * Math.sin(theta);
    const ey = direction * arc.ry * Math.cos(theta);
    const cos = Math.cos(arc.phi);
    const sin = Math.sin(arc.phi);
    angle = angleOf([cos * ex - sin * ey, sin * ex + cos * ey]);
    point = arcPoint(arc, theta);
  } else {
    angle = angleOf([x - x0, y - y0]);
    point = [x0 + t * (x - x0), y0 + t * (y - y0)];
  }

  // The ends are known exactly.
  if (t === 0) point = [x0, y0];
  if (t === 1) point = [x, y];
  return { x: point[0], y: point[1], angle };
}

/**
 * The point at a distance along a path that is on a segment which goes from
 * `start` to `end` along it. A distance outside them gives the nearer end.
 */
export function pointOn(
  measured: MeasuredSegment,
  start: number,
  end: number,
  distance: number,
): SvgPathPoint {
  if (distance >= end) return pointAt(measured, 1);
  const { length, speed, intervals } = measured;
  const rest = Math.max(0, distance - start);
  const t =
    rest === 0 || speed === undefined || intervals === undefined
      ? rest / length
      : parameterAt(speed, intervals, rest);
  return pointAt(measured, t);
}

/**
 * The point of a path that draws nothing: the end of its last segment, or
 * `undefined` when it has none.
 */
export const pointOfNothing = (
  last: MeasuredSegment | undefined,
): SvgPathPoint | undefined => last && { x: last.x, y: last.y, angle: 0 };

/**
 * Throws for a distance that is not one.
 */
export function checkDistance(distance: number): void {
  if (Number.isNaN(distance)) throw new TypeError("The distance is NaN");
}

/**
 * Returns the point at a distance along path data and the angle of the path
 * there, or `undefined` for an empty path.
 *
 * The distance is measured along the true curves, as {@link getPathLength}
 * measures them, and movetos add nothing to it. Like `getPointAtLength()` in
 * browsers, a distance below 0 gives the start and one beyond the length the
 * end. Where two segments meet, the point and the angle are those of the
 * segment that ends there.
 *
 * The angle is that of the tangent in degrees, so
 * `translate(x y) rotate(angle)` places an object along the path. A path that
 * draws nothing, such as `M10 20`, gives its last point with the angle 0.
 *
 * Each call measures the path from its start; to find many points of one
 * path, measure it once with `measurePath`. Coordinates are not rounded
 * (ARCHITECTURE.md#point-at-a-length).
 *
 * @example
 * ```ts
 * getPathPointAtLength(parsePath("M0 0 H10 V10")!, 15);
 * // { x: 10, y: 5, angle: 90 }
 * getPathPointAtLength(parsePath("M0 0 H10 V10")!, 100);
 * // { x: 10, y: 10, angle: 90 }
 * getPathPointAtLength([], 0); // undefined
 * ```
 *
 * @throws {TypeError} If the distance is `NaN`, the first segment is not `M`
 *   or `m`, or a segment has an unknown type.
 */
export function getPathPointAtLength(
  path: readonly SvgPathSegment[],
  distance: number,
): SvgPathPoint | undefined {
  checkDistance(distance);

  let sum = 0;
  let last: MeasuredSegment | undefined;
  let drawn: MeasuredSegment | undefined;
  for (const measured of measureSegments(path)) {
    last = measured;
    if (measured.length === 0) continue;
    drawn = measured;
    // Summed as in getPathLength, so its result is the end of the path.
    const end = sum + measured.length;
    if (distance <= end) return pointOn(measured, sum, end, distance);
    sum = end;
  }
  if (drawn !== undefined) return pointAt(drawn, 1);
  return pointOfNothing(last);
}
