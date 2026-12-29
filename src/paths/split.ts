import { normalizePath } from "./normalize";
import type { SvgNormalizedPathSegment, SvgPathSegment } from "./types";

/**
 * Splits a path into its subpaths, each a normalized path that starts with
 * its own `M` and can be used without the others.
 *
 * A subpath starts at every moveto, and after a `Z` that no moveto follows:
 * it then gets an `M` where the closed one started, as SVG draws it. Nothing
 * is left out, not even a moveto that draws nothing, so the subpaths joined
 * with `flat()` draw the same as the path. An empty path has none.
 *
 * Filled on its own, a subpath that was a hole is filled in
 * (ARCHITECTURE.md#splitting-into-subpaths).
 *
 * @example
 * ```ts
 * splitPathIntoSubpaths(parsePath("M0 0 h4 v4 z m1 1 h2")!).map(stringifyPath);
 * // ["M0 0 L4 0 L4 4 Z", "M1 1 L3 1"]
 *
 * splitPathIntoSubpaths(parsePath("M1 2 h4 v4 z h-3")!).map(stringifyPath);
 * // ["M1 2 L5 2 L5 6 Z", "M1 2 L-2 2"]
 * ```
 *
 * @throws {TypeError} If the first segment is not `M` or `m` or a segment
 *   has an unknown type, as in `normalizePath`.
 */
export function splitPathIntoSubpaths(
  path: readonly SvgPathSegment[],
): SvgNormalizedPathSegment[][] {
  const result: SvgNormalizedPathSegment[][] = [];
  let subpath: SvgNormalizedPathSegment[] = [];
  // Where the subpath starts, and where one after its `Z` does.
  let x = 0;
  let y = 0;
  let closed = false;

  for (const segment of normalizePath(path)) {
    if (segment.type === "M") {
      ({ x, y } = segment);
      subpath = [];
      result.push(subpath);
    } else if (closed) {
      subpath = [{ type: "M", x, y }];
      result.push(subpath);
    }
    subpath.push(segment);
    closed = segment.type === "Z";
  }

  return result;
}
