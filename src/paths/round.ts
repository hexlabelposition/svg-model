import { addExact } from "../shared";
import type { SvgArcTo, SvgPathSegment } from "./types";

/**
 * The most decimal places `roundPath` accepts, as `Number.prototype.toFixed`
 * does.
 */
export const maxDecimals = 100;

/**
 * Whether the radii of an arc are too small to reach its end point, so that
 * renderers scale them up (SVG 2 appendix B.2.5). Only their ratio and the
 * rotation then shape the arc, and rounding them would change that ratio.
 */
function isScaledUp(
  arc: SvgArcTo,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): boolean {
  const angle = (arc.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = (fromX - toX) / 2;
  const dy = (fromY - toY) / 2;
  const x = cos * dx + sin * dy;
  const y = -sin * dx + cos * dy;
  return (x * x) / (arc.rx * arc.rx) + (y * y) / (arc.ry * arc.ry) > 1;
}

/**
 * Rounds path data to a number of decimal places, keeping every command as
 * it is written.
 *
 * The absolute position of every point, end and control points alike, is
 * rounded, and relative commands are written as the exact difference of the
 * rounded positions, so rounding errors do not add up along the path: every
 * point a segment writes is within half a unit of the last place of where it
 * was, and the control point that `S` and `T` reflect within one and a half
 * (ARCHITECTURE.md#precision). Arc radii are rounded unless one would become 0,
 * which would turn the arc into a line, or the radii are too small to reach
 * the end point, where only their ratio shapes the arc; the rotation and the
 * flags are kept. An arc whose end point would be rounded onto its start,
 * which would draw nothing, has its end point moved one unit away instead.
 *
 * Rounding loses data, so it is never done implicitly (ARCHITECTURE.md#paths):
 * the caller chooses the places. The result is a new array; numbers are not
 * checked, and `stringifyPath` throws for one that is not finite.
 *
 * @example
 * ```ts
 * const path = parsePath("M0 0 l0.004 0 l0.004 0 l0.004 0")!;
 * stringifyPath(roundPath(path, 2)); // "M0 0 l0 0 l0.01 0 l0 0"
 * // Rounding each relative number would give "l0 0" three times and lose
 * // the 0.012 the path moves.
 * ```
 *
 * @throws {RangeError} If `decimals` is not an integer from 0 to 100.
 * @throws {TypeError} If the first segment is not `M` or `m` or a segment
 *   has an unknown type.
 */
export function roundPath(
  path: readonly SvgPathSegment[],
  decimals: number,
): SvgPathSegment[] {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > maxDecimals) {
    throw new RangeError(
      `Decimal places must be an integer from 0 to ${String(maxDecimals)}, got ${String(decimals)}`,
    );
  }
  // `+ 0` turns `-0` into 0.
  const round = (value: number): number => Number(value.toFixed(decimals)) + 0;
  const unit = Number(`1e-${String(decimals)}`);

  const result: SvgPathSegment[] = [];
  // The current point and the start of the subpath, as written and rounded.
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let roundedX = 0;
  let roundedY = 0;
  let roundedStartX = 0;
  let roundedStartY = 0;

  for (const [index, segment] of path.entries()) {
    // The type is checked at run time, for segments built by hand.
    const type: unknown = segment.type;
    if (index === 0 && type !== "M" && type !== "m") {
      throw new TypeError(
        `Path data must start with M or m, got ${String(type)}`,
      );
    }
    // Command letters are ASCII, so lowercase ones are the relative ones.
    const relative = typeof type === "string" && type >= "a";
    /** The absolute position of a coordinate as written. */
    const absoluteX = (value: number): number =>
      relative ? addExact(x, value) : value;
    const absoluteY = (value: number): number =>
      relative ? addExact(y, value) : value;
    /** A rounded absolute position, written as the segment writes it. */
    const writeX = (value: number): number =>
      relative ? addExact(value, -roundedX) : value;
    const writeY = (value: number): number =>
      relative ? addExact(value, -roundedY) : value;
    /** A coordinate rounded and written as the segment writes it. */
    const pointX = (value: number): number => writeX(round(absoluteX(value)));
    const pointY = (value: number): number => writeY(round(absoluteY(value)));

    // The end point as written and rounded; lines along an axis and `Z`
    // keep the other coordinate.
    let toX = x;
    let toY = y;
    let endX = roundedX;
    let endY = roundedY;
    if (segment.type !== "Z" && segment.type !== "z") {
      if ("x" in segment) toX = absoluteX(segment.x);
      if ("y" in segment) toY = absoluteY(segment.y);
      endX = round(toX);
      endY = round(toY);
    }

    let next: SvgPathSegment;
    switch (segment.type) {
      case "M":
      case "m":
      case "L":
      case "l":
      case "T":
      case "t":
        next = { type: segment.type, x: writeX(endX), y: writeY(endY) };
        break;
      case "H":
      case "h":
        next = { type: segment.type, x: writeX(endX) };
        break;
      case "V":
      case "v":
        next = { type: segment.type, y: writeY(endY) };
        break;
      case "C":
      case "c":
        next = {
          type: segment.type,
          x1: pointX(segment.x1),
          y1: pointY(segment.y1),
          x2: pointX(segment.x2),
          y2: pointY(segment.y2),
          x: writeX(endX),
          y: writeY(endY),
        };
        break;
      case "S":
      case "s":
        next = {
          type: segment.type,
          x2: pointX(segment.x2),
          y2: pointY(segment.y2),
          x: writeX(endX),
          y: writeY(endY),
        };
        break;
      case "Q":
      case "q":
        next = {
          type: segment.type,
          x1: pointX(segment.x1),
          y1: pointY(segment.y1),
          x: writeX(endX),
          y: writeY(endY),
        };
        break;
      case "A":
      case "a": {
        const collapses =
          endX === roundedX && endY === roundedY && (toX !== x || toY !== y);
        if (collapses) {
          // The arc would end where it starts and draw nothing: move its end
          // one unit towards where it was, along the longer distance.
          if (Math.abs(toX - x) >= Math.abs(toY - y)) {
            endX = addExact(roundedX, toX > x ? unit : -unit);
          } else {
            endY = addExact(roundedY, toY > y ? unit : -unit);
          }
        }
        const rx = round(segment.rx);
        const ry = round(segment.ry);
        // A zero radius draws a line, whatever the other one is.
        const isLine = segment.rx === 0 || segment.ry === 0;
        const keepRadii =
          !isLine &&
          (rx === 0 ||
            ry === 0 ||
            // The rounded end points, so that rounding again decides the same.
            isScaledUp(segment, roundedX, roundedY, endX, endY));
        next = {
          type: segment.type,
          rx: keepRadii ? segment.rx : rx,
          ry: keepRadii ? segment.ry : ry,
          rotation: segment.rotation,
          largeArc: segment.largeArc,
          sweep: segment.sweep,
          x: writeX(endX),
          y: writeY(endY),
        };
        break;
      }
      case "Z":
      case "z":
        next = { type: segment.type };
        toX = startX;
        toY = startY;
        endX = roundedStartX;
        endY = roundedStartY;
        break;
      default:
        throw new TypeError(`Not a path command: ${String(type)}`);
    }

    x = toX;
    y = toY;
    roundedX = endX;
    roundedY = endY;
    if (next.type === "M" || next.type === "m") {
      startX = x;
      startY = y;
      roundedStartX = endX;
      roundedStartY = endY;
    }
    result.push(next);
  }

  return result;
}
