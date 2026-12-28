import type { SvgPathSegment } from "../paths";
import { measureSegments, type MeasuredSegment } from "./length";
import {
  checkDistance,
  pointOfNothing,
  pointOn,
  type SvgPathPoint,
} from "./point";

/**
 * A path that is measured once, from {@link measurePath}.
 *
 * @example
 * ```ts
 * const measure: SvgPathMeasure = measurePath(parsePath("M0 0 H10")!);
 * ```
 */
export interface SvgPathMeasure {
  /**
   * The length of the path, as `getPathLength` returns it.
   */
  readonly length: number;
  /**
   * Returns the point at a distance along the path and the angle of the path
   * there, as the function `getPathPointAtLength` does for the same path. It does
   * not use `this`, so it can be passed on its own.
   *
   * @throws {TypeError} If the distance is `NaN`.
   */
  readonly getPointAtLength: (distance: number) => SvgPathPoint | undefined;
}

/**
 * Measures path data once, to find many points on it: for text, dashes or
 * markers along a path, or an animation.
 *
 * The results are exactly those of `getPathLength` and `getPathPointAtLength`,
 * which measure the path on each call. Here a call only searches for the
 * segment that holds the distance. The measure describes the path as it was:
 * it does not follow later changes of the segments.
 *
 * An empty path has the length 0 and no points, so `getPointAtLength` returns
 * `undefined` (ARCHITECTURE.md#measuring-once).
 *
 * @example
 * ```ts
 * const { length, getPointAtLength } = measurePath(parsePath("M0 0 H10 V10")!);
 * length; // 20
 * getPointAtLength(5); // { x: 5, y: 0, angle: 0 }
 * getPointAtLength(15); // { x: 10, y: 5, angle: 90 }
 * ```
 *
 * @throws {TypeError} If the first segment is not `M` or `m` or a segment
 *   has an unknown type.
 */
export function measurePath(path: readonly SvgPathSegment[]): SvgPathMeasure {
  // The segments that draw something and the distance at which each ends.
  const drawn: { measured: MeasuredSegment; end: number }[] = [];
  let last: MeasuredSegment | undefined;
  let length = 0;
  for (const measured of measureSegments(path)) {
    last = measured;
    if (measured.length === 0) continue;
    length += measured.length;
    drawn.push({ measured, end: length });
  }
  const nothing = pointOfNothing(last);

  return {
    length,
    getPointAtLength: (distance) => {
      checkDistance(distance);
      // The first segment that ends at the distance or after it, or the last.
      let low = 0;
      let high = drawn.length - 1;
      while (low < high) {
        const middle = (low + high) >> 1;
        if ((drawn[middle]?.end ?? 0) < distance) low = middle + 1;
        else high = middle;
      }
      const found = drawn[low];
      // A new object each time, as the caller may change it.
      if (found === undefined) return nothing && { ...nothing };
      const start = drawn[low - 1]?.end ?? 0;
      return pointOn(found.measured, start, found.end, distance);
    },
  };
}
