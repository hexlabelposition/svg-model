import type { SvgNormalizedPathSegment, SvgPathSegment } from "../paths";
import { measureSegments } from "./length";

/** A segment of a path and where it is along it, from `measurePathSegments`. */
export interface SvgPathSegmentMeasure {
  /** The segment as `normalizePath` writes it. */
  segment: SvgNormalizedPathSegment;
  /** The distance along the path at which the segment starts. */
  start: number;
  /** The distance at which it ends, where the next one starts. */
  end: number;
  /** The length of the segment, 0 for a moveto. */
  length: number;
}

/**
 * Measures each segment of path data: its length, and the distances along the
 * path at which it starts and ends. Use it to find the segment at a distance,
 * or to animate or edit a path part by part.
 *
 * The result has one item for each segment of the path, in the same order. The
 * lengths are measured as in {@link getPathLength}, which returns the `end` of
 * the last item. `Z` has the length of the line back to the start of the
 * subpath. A moveto has the length 0, and so does a segment that ends where it
 * starts without drawing anything, such as `l0 0`.
 *
 * The distances are those that `getPathPointAtLength` takes. The result
 * describes the path as it was: it does not follow later changes of the
 * segments.
 *
 * @example
 * ```ts
 * measurePathSegments(parsePath("M0 0 H3 V4 Z")!).map(({ end }) => end);
 * // [0, 3, 7, 12]
 * measurePathSegments(parsePath("M0 0 H3")!)[1];
 * // { segment: { type: "L", x: 3, y: 0 }, start: 0, end: 3, length: 3 }
 * ```
 *
 * @throws {TypeError} If the first segment is not `M` or `m` or a segment
 *   has an unknown type.
 */
export function measurePathSegments(
  path: readonly SvgPathSegment[],
): SvgPathSegmentMeasure[] {
  const result: SvgPathSegmentMeasure[] = [];
  let start = 0;
  for (const { segment, length } of measureSegments(path)) {
    // Summed as in getPathLength, so its result is the end of the path.
    const end = start + length;
    result.push({ segment, start, end, length });
    start = end;
  }
  return result;
}
