import {
  normalizePath,
  type SvgNormalizedPathSegment,
  type SvgPathSegment,
} from "../paths";
import { toCenterArc, type CenterArc } from "../shared";
import { cubicRoots } from "./polynomial";
import { integrate } from "./quadrature";

/**
 * The error allowed in the length of a segment, relative to an upper bound
 * of that length. The quadrature usually ends far below it.
 */
export const relativeTolerance = 1e-11;

/**
 * A parameter where the speed of a curve is smallest. Near it the speed is
 * about `√(ε² + k² (t - at)²)`, a dip of width `ε / k`, which is very narrow
 * where the curve nearly stops and turns back.
 */
interface Dip {
  /**
   * The parameter of the smallest speed, in (0, 1).
   */
  at: number;
  /**
   * The width of the dip, `ε / k`: the smallest speed divided by the length
   * of the second derivative there. 0 at a cusp, where the curve stops.
   */
  width: number;
}

/**
 * How fast a segment without a closed form for its length is drawn, as its
 * parameter goes from 0 to 1.
 */
export interface Speed {
  /**
   * The speed at a parameter, whose integral is the length.
   */
  at: (t: number) => number;
  /**
   * An upper bound of the length, which tolerances are relative to.
   */
  bound: number;
  /**
   * Where the speed has a narrow dip.
   */
  dips: readonly Dip[];
}

/**
 * The ratio between the lengths of neighboring intervals around a dip.
 */
const grading = 4;

/**
 * Splits [0, 1] at each dip and at distances `width × 4^j` on both sides of
 * it, so that every interval is at least a third of its length away from
 * the dip, where the speed is smooth on the scale of the interval.
 */
function gradedPoints(dips: readonly Dip[]): number[] {
  const points = [0, 1];
  for (const { at, width } of dips) {
    points.push(at);
    // A dip as wide as the interval needs no grading; at a cusp, the speed
    // is linear on both sides, which the quadrature integrates exactly.
    if (width === 0) continue;
    for (let step = width; step < 1; step *= grading) {
      if (at - step > 0) points.push(at - step);
      if (at + step < 1) points.push(at + step);
    }
  }
  return points.sort((a, b) => a - b);
}

/**
 * A part of a segment on which its speed is smooth.
 */
export interface Interval {
  /**
   * The parameter where the interval starts.
   */
  start: number;
  /**
   * The parameter where the interval ends.
   */
  end: number;
  /**
   * The length of the segment between them.
   */
  length: number;
}

/**
 * Integrates a speed function over the intervals of [0, 1], each to within
 * its part of the tolerance for a segment whose length is at most `bound`.
 *
 * The quadrature halves an interval until two estimates agree, but over an
 * interval with a narrow dip inside, both can miss the dip in the same way.
 * The interval is therefore split around each dip first (`gradedPoints`).
 */
function measureIntervals({ at, bound, dips }: Speed): Interval[] {
  const intervals: Interval[] = [];
  if (bound === 0) return intervals;
  const points = gradedPoints(dips);
  for (let index = 0; index + 1 < points.length; index++) {
    const start = points[index] ?? 0;
    const end = points[index + 1] ?? 1;
    const tolerance = relativeTolerance * bound * (end - start);
    intervals.push({
      start,
      end,
      length: integrate(at, start, end, tolerance),
    });
  }
  return intervals;
}

/**
 * The speed of a cubic Bézier curve: the length of its derivative, `3 ((1-t)² a + 2 (1-t) t b + t² c)`, where `a`, `b` and `c`
 * are the legs of its control polygon. The polygon is longer than the curve.
 */
function cubicSpeed(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
): Speed {
  const ax = x1 - x0;
  const ay = y1 - y0;
  const bx = x2 - x1;
  const by = y2 - y1;
  const cx = x3 - x2;
  const cy = y3 - y2;
  // The derivative divided by 3 is `A t² + B t + C`. Its length is smallest
  // where it is perpendicular to the second derivative, `2 A t + B`: the
  // roots of the cubic `(A t² + B t + C) · (2 A t + B)`.
  const qx = ax - 2 * bx + cx;
  const qy = ay - 2 * by + cy;
  const px = 2 * (bx - ax);
  const py = 2 * (by - ay);
  const dips = cubicRoots(
    2 * (qx * qx + qy * qy),
    3 * (qx * px + qy * py),
    px * px + py * py + 2 * (qx * ax + qy * ay),
    px * ax + py * ay,
  ).map((at) => {
    const s = 1 - at;
    const first = Math.hypot(
      s * s * ax + 2 * s * at * bx + at * at * cx,
      s * s * ay + 2 * s * at * by + at * at * cy,
    );
    const second = Math.hypot(2 * qx * at + px, 2 * qy * at + py);
    return { at, width: second === 0 ? 1 : first / second };
  });
  return {
    at: (t) => {
      const s = 1 - t;
      return (
        3 *
        Math.hypot(
          s * s * ax + 2 * s * t * bx + t * t * cx,
          s * s * ay + 2 * s * t * by + t * t * cy,
        )
      );
    },
    bound: Math.hypot(ax, ay) + Math.hypot(bx, by) + Math.hypot(cx, cy),
    dips,
  };
}

/**
 * The speed of a quadratic Bézier curve: the length of its derivative, `2 ((1-t) a + t b)`, where `a` and `b` are the legs of its
 * control polygon.
 */
function quadraticSpeed(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): Speed {
  const ax = x1 - x0;
  const ay = y1 - y0;
  const bx = x2 - x1;
  const by = y2 - y1;
  // The derivative divided by 2 is `a + t (b - a)`; its length is smallest
  // at the foot of the perpendicular from the origin to that line.
  const dx = bx - ax;
  const dy = by - ay;
  const square = dx * dx + dy * dy;
  const at = square === 0 ? 0 : -(ax * dx + ay * dy) / square;
  const dips =
    at > 0 && at < 1
      ? [
          {
            at,
            width: Math.hypot(ax + at * dx, ay + at * dy) / Math.sqrt(square),
          },
        ]
      : [];
  return {
    at: (t) => 2 * Math.hypot((1 - t) * ax + t * bx, (1 - t) * ay + t * by),
    bound: Math.hypot(ax, ay) + Math.hypot(bx, by),
    dips,
  };
}

/**
 * The speed of an elliptical arc over its angle,
 * `√((rx sin θ)² + (ry cos θ)²)`.
 */
function arcSpeed(arc: CenterArc): Speed {
  const span = Math.abs(arc.sweep);
  return {
    at: (t) => {
      const theta = arc.start + t * arc.sweep;
      return (
        span * Math.hypot(arc.rx * Math.sin(theta), arc.ry * Math.cos(theta))
      );
    },
    bound: Math.max(arc.rx, arc.ry) * span,
    dips: [],
  };
}

/**
 * A segment of a path with its start and its length.
 */
export interface MeasuredSegment {
  /**
   * The normalized segment.
   */
  segment: SvgNormalizedPathSegment;
  /**
   * The x coordinate of the start.
   */
  x0: number;
  /**
   * The y coordinate of the start.
   */
  y0: number;
  /**
   * The x coordinate of the end, for `Z` the start of the subpath.
   */
  x: number;
  /**
   * The y coordinate of the end.
   */
  y: number;
  /**
   * The length, 0 for a moveto.
   */
  length: number;
  /**
   * The center form of an arc that is not drawn as a line.
   */
  arc?: CenterArc | undefined;
  /**
   * The speed of a curve or an elliptical arc. Lines and circular arcs have
   * none: they are drawn at a constant speed.
   */
  speed?: Speed;
  /**
   * The intervals of a segment with a varying speed, whose lengths add up to
   * its length; none when it has length 0.
   */
  intervals?: readonly Interval[];
}

/**
 * Measures the segments of a path one by one, so that a caller that needs
 * only the first ones does not measure the rest.
 */
export function* measureSegments(
  path: readonly SvgPathSegment[],
): Generator<MeasuredSegment, void, undefined> {
  let x0 = 0;
  let y0 = 0;
  let startX = 0;
  let startY = 0;

  for (const segment of normalizePath(path)) {
    const { x, y } = segment.type === "Z" ? { x: startX, y: startY } : segment;
    const ends = { segment, x0, y0, x, y };
    let speed: Speed | undefined;
    let arc: CenterArc | undefined;
    switch (segment.type) {
      case "M":
        startX = x;
        startY = y;
        break;
      case "C":
        speed = cubicSpeed(
          x0,
          y0,
          segment.x1,
          segment.y1,
          segment.x2,
          segment.y2,
          x,
          y,
        );
        break;
      case "Q":
        speed = quadraticSpeed(x0, y0, segment.x1, segment.y1, x, y);
        break;
      case "A":
        // An arc to its own start is not drawn.
        if (x === x0 && y === y0) break;
        arc = toCenterArc(
          x0,
          y0,
          segment.rx,
          segment.ry,
          segment.rotation,
          segment.largeArc,
          segment.sweep,
          x,
          y,
        );
        if (arc !== undefined && arc.rx !== arc.ry) speed = arcSpeed(arc);
        break;
    }

    if (segment.type === "M") {
      yield { ...ends, length: 0 };
    } else if (speed !== undefined) {
      const intervals = measureIntervals(speed);
      let length = 0;
      for (const interval of intervals) length += interval.length;
      yield { ...ends, length, arc, speed, intervals };
    } else if (arc !== undefined) {
      yield { ...ends, length: arc.rx * Math.abs(arc.sweep), arc };
    } else {
      yield { ...ends, length: Math.hypot(x - x0, y - y0) };
    }
    x0 = x;
    y0 = y;
  }
}

/**
 * Returns the length of path data, the sum of the lengths of the segments it
 * draws, as `getTotalLength()` measures it in browsers.
 *
 * Lines and circular arcs are measured exactly; curves and elliptical arcs,
 * which have no closed form, are integrated numerically to a relative error
 * below 10⁻¹⁰. Arcs are measured as SVG defines them, with radii scaled up
 * when they are too small and a zero radius drawn as a line. A moveto adds
 * nothing and `Z` adds the line back to the start of the subpath, so an
 * empty path or one of movetos only has length 0.
 *
 * The result is the length of the true curves. Browsers draw arcs as cubic
 * curves and measure them about 0.014% longer, and measure small curves
 * with a fixed tolerance. The `pathLength` attribute, which scales dash
 * offsets, does not change it, as it does not change `getTotalLength()`.
 *
 * @example
 * ```ts
 * getPathLength(parsePath("M0 0 L3 4 Z")!); // 10
 * getPathLength(parsePath("M-1 0 A1 1 0 0 1 1 0 A1 1 0 0 1 -1 0")!); // 2π
 * getPathLength([]); // 0
 * ```
 *
 * @throws {TypeError} If the first segment is not `M` or `m` or a segment
 *   has an unknown type, as `normalizePath` throws.
 */
export function getPathLength(path: readonly SvgPathSegment[]): number {
  let sum = 0;
  for (const { length } of measureSegments(path)) sum += length;
  return sum;
}
