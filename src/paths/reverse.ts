import { splitPathIntoSubpaths } from "./split";
import type { SvgNormalizedPathSegment, SvgPathSegment } from "./types";

/** Appends a subpath from `splitPathIntoSubpaths`, drawn backwards, to `result`. */
function reverseSubpath(
  subpath: readonly SvgNormalizedPathSegment[],
  result: SvgNormalizedPathSegment[],
): void {
  // The end point of each segment, without `Z`. The first is the start.
  const points: { x: number; y: number }[] = [];
  for (const segment of subpath) {
    if (segment.type !== "Z") points.push({ x: segment.x, y: segment.y });
  }
  const start = points[0];
  const end = points.at(-1);
  if (start === undefined || end === undefined) return;

  const closed = subpath.at(-1)?.type === "Z";
  let first = 1;
  if (closed) {
    result.push({ type: "M", ...start });
    const returned = end.x === start.x && end.y === start.y;
    // The line that `Z` drew comes first.
    if (!returned) result.push({ type: "L", ...end });
    // The new `Z` draws the first line, unless the path had a line to its
    // start before `Z`: then the result has one too.
    if (
      subpath[1]?.type === "L" &&
      !(returned && subpath[points.length - 1]?.type === "L")
    ) {
      first = 2;
    }
  } else {
    result.push({ type: "M", ...end });
  }

  for (let index = points.length - 1; index >= first; index -= 1) {
    const segment = subpath[index];
    const to = points[index - 1];
    if (segment === undefined || to === undefined) continue;
    if (segment.type === "C") {
      const { x1, y1, x2, y2 } = segment;
      result.push({ type: "C", x1: x2, y1: y2, x2: x1, y2: y1, ...to });
    } else if (segment.type === "A") {
      result.push({ ...segment, sweep: !segment.sweep, ...to });
    } else {
      result.push({ ...segment, ...to });
    }
  }
  if (closed) result.push({ type: "Z" });
}

/**
 * Reverses the direction of a path: the result draws the same line from its
 * end to its start, as a normalized path.
 *
 * Subpaths come in the opposite order, so the point at a distance from the
 * start is the one that was at that distance from the end. A closed subpath
 * stays closed and keeps its starting point. To keep the order of the
 * subpaths, reverse each one that `splitPathIntoSubpaths` gives.
 *
 * The fill is the same when the whole path is reversed. Reversing only some
 * subpaths can open or fill holes under `fill-rule="nonzero"`
 * (ARCHITECTURE.md#reversing).
 *
 * @example
 * ```ts
 * stringifyPath(reversePath(parsePath("M0 0 h4 q2 0 2 2")!));
 * // "M6 2 Q6 0 4 0 L0 0"
 *
 * stringifyPath(reversePath(parsePath("M0 0 h4 v4 z")!));
 * // "M0 0 L4 4 L4 0 Z"
 * ```
 *
 * @throws {TypeError} If the first segment is not `M` or `m` or a segment
 *   has an unknown type, as in `normalizePath`.
 */
export function reversePath(
  path: readonly SvgPathSegment[],
): SvgNormalizedPathSegment[] {
  const result: SvgNormalizedPathSegment[] = [];
  for (const subpath of splitPathIntoSubpaths(path).reverse()) {
    reverseSubpath(subpath, result);
  }
  return result;
}
