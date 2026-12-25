import {
  minifyPath,
  normalizePath,
  type SvgCubicCurveTo,
  type SvgNormalizedPathSegment,
  type SvgPathSegment,
} from "../paths";
import { reflectExact } from "../shared";
import { insideArc, toCenterArc } from "./arc";

type Point = readonly [number, number];
type Arc = Extract<SvgNormalizedPathSegment, { type: "A" }>;
type Quadratic = Extract<SvgNormalizedPathSegment, { type: "Q" }>;
type Cubic = SvgCubicCurveTo & { type: "C" };

/** The most decimal places tried for a number. */
const maxPlaces = 20;

/** The points of a curve that an arc is compared with, its ends left out. */
const samples = 16;

/**
 * How much of the tolerance the sampled points may use. Between two of them,
 * the distance to the arc is a little larger than at both.
 */
const sampledShare = 0.9;

/** Returns the first rounded value, from 0 places on, that passes a test. */
function fewestPlaces(
  value: number,
  fits: (rounded: number) => boolean,
): number {
  for (let places = 0; places <= maxPlaces; places++) {
    const rounded = Number(value.toFixed(places)) + 0;
    if (fits(rounded)) return rounded;
  }
  return value;
}

/** The height of an arc over its chord, with a radius that is large enough. */
function arcHeight(half: number, radius: number, large: boolean): number {
  const used = Math.max(radius, half);
  const center = Math.sqrt((used - half) * (used + half));
  return large ? used + center : used - center;
}

/**
 * Rounds the radius of an arc of a circle. Arcs with the same ends are
 * farthest apart in their middle, so the difference of their heights is
 * their distance.
 */
function simplifyArc([x, y]: Point, arc: Arc, tolerance: number): Arc {
  const radius = Math.abs(arc.rx);
  if (radius !== Math.abs(arc.ry) || radius === 0) return arc;
  const half = Math.hypot(arc.x - x, arc.y - y) / 2;
  if (half === 0) return arc;
  const height = arcHeight(half, radius, arc.largeArc);
  const rounded = fewestPlaces(
    radius,
    (value) =>
      value > 0 &&
      Math.abs(arcHeight(half, value, arc.largeArc) - height) <= tolerance,
  );
  return { ...arc, rx: rounded, ry: rounded, rotation: 0 };
}

/**
 * Whether a curve with these control points stays within a distance of the
 * line between its ends, on it and not beyond them. `share` is the most that
 * the control points weigh together.
 */
function isLine(
  from: Point,
  to: Point,
  controls: readonly Point[],
  share: number,
  tolerance: number,
): boolean {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) return false;
  let before = 0;
  return controls.every(([x, y]) => {
    const along = ((x - from[0]) * dx + (y - from[1]) * dy) / length;
    const away = Math.abs((x - from[0]) * dy - (y - from[1]) * dx) / length;
    const forward = along >= before && along <= length;
    before = along;
    return forward && share * away <= tolerance;
  });
}

/**
 * Returns the quadratic curve closest to a cubic one, if it is within the
 * tolerance at every parameter.
 */
function toQuadratic(
  [x, y]: Point,
  curve: Cubic,
  tolerance: number,
): Quadratic | undefined {
  const { x1, y1, x2, y2 } = curve;
  // The largest value of the difference, a cubic polynomial with roots at 0,
  // 1/2 and 1.
  const error =
    (Math.sqrt(3) / 36) *
    Math.hypot(curve.x - 3 * x2 + 3 * x1 - x, curve.y - 3 * y2 + 3 * y1 - y);
  if (error > tolerance) return undefined;
  // Moving the control point moves the curve by half of that, on two axes.
  const slack = (2 * (tolerance - error)) / Math.SQRT2;
  const round = (value: number): number =>
    fewestPlaces(value, (rounded) => Math.abs(rounded - value) <= slack);
  return {
    type: "Q",
    x1: round((3 * (x1 + x2) - x - curve.x) / 4),
    y1: round((3 * (y1 + y2) - y - curve.y) / 4),
    x: curve.x,
    y: curve.y,
  };
}

/** Returns an arc of a circle within the tolerance of a cubic curve. */
function toArc(from: Point, curve: Cubic, tolerance: number): Arc | undefined {
  const [x, y] = from;
  const dx = curve.x - x;
  const dy = curve.y - y;
  const chord = Math.hypot(dx, dy);
  if (chord === 0) return undefined;
  const half = chord / 2;
  const at = (t: number): Point => {
    const s = 1 - t;
    const [a, b, c, d] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
    return [
      a * x + b * curve.x1 + c * curve.x2 + d * curve.x,
      a * y + b * curve.y1 + c * curve.y2 + d * curve.y,
    ];
  };
  const middle = at(0.5);
  const height = (dx * (middle[1] - y) - dy * (middle[0] - x)) / chord;
  const rise = Math.abs(height);
  // Flatter than that, a line is as good.
  if (rise <= tolerance) return undefined;
  const radius = (half * half + rise * rise) / (2 * rise);
  const largeArc = rise > half;
  const sweep = height < 0;

  const points = Array.from({ length: samples - 1 }, (_, index) =>
    at((index + 1) / samples),
  );
  const fits = (value: number): boolean => {
    if (!(value > 0)) return false;
    const arc = toCenterArc(
      ...from,
      value,
      value,
      0,
      largeArc,
      sweep,
      curve.x,
      curve.y,
    );
    if (arc === undefined) return false;
    let turned = 0;
    return points.every(([px, py]) => {
      const ax = px - arc.cx;
      const ay = py - arc.cy;
      if (Math.abs(Math.hypot(ax, ay) - arc.rx) > sampledShare * tolerance) {
        return false;
      }
      // The curve runs along the arc, without turning back or leaving it.
      const theta = Math.atan2(ay, ax);
      const turn = 2 * Math.PI;
      const next =
        ((((theta - arc.start) * Math.sign(arc.sweep)) % turn) + turn) % turn;
      const forward = next > turned && insideArc(arc, theta);
      turned = next;
      return forward;
    });
  };
  if (!fits(radius)) return undefined;
  const rounded = fewestPlaces(radius, fits);
  return {
    type: "A",
    rx: rounded,
    ry: rounded,
    rotation: 0,
    largeArc,
    sweep,
    x: curve.x,
    y: curve.y,
  };
}

/**
 * Moves the first control point of a cubic curve to the one that `S` implies,
 * if that keeps the curve within the tolerance.
 */
function toSmooth(
  [x, y]: Point,
  curve: Cubic,
  previous: SvgNormalizedPathSegment | undefined,
  tolerance: number,
): Cubic | undefined {
  const x1 = previous?.type === "C" ? reflectExact(x, previous.x2) : x;
  const y1 = previous?.type === "C" ? reflectExact(y, previous.y2) : y;
  // The control point weighs 4/9 at most.
  const moved = (4 / 9) * Math.hypot(x1 - curve.x1, y1 - curve.y1);
  return moved > 0 && moved <= tolerance ? { ...curve, x1, y1 } : undefined;
}

/**
 * Writes the curves and arcs of a path in a shorter way that stays within a
 * distance of them: a curve as a line, a quadratic curve or an arc of a
 * circle, or with the control point that `S` implies, and the radius of an
 * arc with fewer decimal places.
 *
 * Each segment becomes one segment, and its end stays where it is, so errors
 * do not add up along the path. No point of the outline is farther than the
 * tolerance from the original one, in either direction; the tolerance is in the
 * units of the path. Directions at the ends of a segment may change more, which a
 * wide stroke or a marker shows. Of the forms within the tolerance, the one
 * that `minifyPath` writes shortest is taken.
 *
 * The result is a new, normalized path. Round it before, with `roundPath`,
 * and write it with `minifyPath`: rounding it after would move the numbers
 * chosen here. Simplify the original once, since every call may use the
 * tolerance again.
 *
 * @example
 * ```ts
 * const path = parsePath("M0 0 C2.761 0 5 2.239 5 5 a1.996 1.996 0 0 1 -2 2")!;
 * minifyPath(simplifyPath(path, 0.01)); // "m0 0a5 5 0 015 5A2 2 0 013 7"
 * ```
 *
 * @throws {RangeError} If the tolerance is negative or not finite.
 * @throws {TypeError} If the first segment is not `M` or `m` or a segment
 *   has an unknown type, as `normalizePath` throws.
 */
export function simplifyPath(
  path: readonly SvgPathSegment[],
  tolerance: number,
): SvgNormalizedPathSegment[] {
  if (!(tolerance >= 0 && Number.isFinite(tolerance))) {
    throw new RangeError(`Not a valid tolerance: ${String(tolerance)}`);
  }
  const result: SvgNormalizedPathSegment[] = [];
  let current: Point = [0, 0];
  let start = current;
  /** Where the previous segment starts. */
  let before = current;

  for (const segment of normalizePath(path)) {
    const end: Point = segment.type === "Z" ? start : [segment.x, segment.y];
    const previous = result.at(-1);
    let best: SvgNormalizedPathSegment = segment;
    if (segment.type === "A") {
      best = simplifyArc(current, segment, tolerance);
    } else if (segment.type === "Q") {
      const control: Point = [segment.x1, segment.y1];
      if (isLine(current, end, [control], 0.5, tolerance)) {
        best = { type: "L", x: segment.x, y: segment.y };
      }
    } else if (segment.type === "C") {
      const controls: Point[] = [
        [segment.x1, segment.y1],
        [segment.x2, segment.y2],
      ];
      if (isLine(current, end, controls, 0.75, tolerance)) {
        best = { type: "L", x: segment.x, y: segment.y };
      } else {
        // Written after the previous segment, which may imply a letter.
        const lead: SvgNormalizedPathSegment[] =
          previous === undefined || previous.type === "M"
            ? [{ type: "M", x: current[0], y: current[1] }]
            : previous.type === "Z"
              ? [{ type: "M", x: current[0], y: current[1] }, previous]
              : [{ type: "M", x: before[0], y: before[1] }, previous];
        const candidates = [
          segment,
          toSmooth(current, segment, previous, tolerance),
          toQuadratic(current, segment, tolerance),
          toArc(current, segment, tolerance),
        ].filter((candidate) => candidate !== undefined);
        let shortest = Number.POSITIVE_INFINITY;
        // Alone, the segment stays as it is.
        for (const candidate of candidates.length > 1 ? candidates : []) {
          const { length } = minifyPath([...lead, candidate]);
          if (length < shortest) {
            shortest = length;
            best = candidate;
          }
        }
      }
    }
    result.push(best);
    if (segment.type === "M") start = end;
    before = current;
    current = end;
  }
  return result;
}
