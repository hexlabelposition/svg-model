import type { SvgPathSegment } from "./types";

/**
 * Checks whether a path is closed: every part it draws ends with `Z`.
 *
 * A path that only comes back to its start, such as `M0 0 H9 V9 L0 0`, is not
 * closed: its stroke has two caps there instead of a join. A moveto that
 * nothing follows draws nothing and does not count. A path that draws nothing
 * at all is not closed.
 *
 * @example
 * ```ts
 * isClosedPath(parsePath("M0 0H9V9Z")!); // true
 * isClosedPath(parsePath("M0 0H9V9")!); // false
 * isClosedPath(parsePath("M0 0H9V9Z M2 2H4")!); // false: the second part is open
 * ```
 */
export function isClosedPath(path: readonly SvgPathSegment[]): boolean {
  let isClosed = false;
  let isOpen = false;
  for (const { type } of path) {
    if (type === "M" || type === "m") {
      if (isOpen) return false;
    } else {
      isOpen = type !== "Z" && type !== "z";
      isClosed ||= !isOpen;
    }
  }
  return isClosed && !isOpen;
}
