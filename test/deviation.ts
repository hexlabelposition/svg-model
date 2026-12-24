import type { SvgNormalizedPathSegment } from "../src";

type Point = readonly [number, number];

/** A curve to measure from: its point at a share of it from 0 to 1. */
type Curve = (t: number) => Point;

/** The lines a curve is drawn with, and how many of them are in a block. */
const parts = 512;
const stride = 16;

/** The points of one curve that are compared with the other. */
const samples = 24;

const mix = (from: number, to: number, t: number): number =>
  from + (to - from) * t;

/** The distance from a point to the line between two points. */
function distanceToLine([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) {
  const dx = bx - ax;
  const dy = by - ay;
  const square = dx * dx + dy * dy;
  const along = square === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / square;
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** The distance from a point to a curve drawn as short lines. */
function distanceTo(curve: Curve): (point: Point) => number {
  // In blocks, each with its length: a block whose start is farther away than
  // that from the closest point so far has none that is closer.
  const blocks = Array.from({ length: parts / stride }, (_, block) => {
    const points = Array.from({ length: stride + 1 }, (_, index) =>
      curve((block * stride + index) / parts),
    );
    let length = 0;
    for (const [index, [x, y]] of points.entries()) {
      const [px, py] = points[index - 1] ?? [x, y];
      length += Math.hypot(x - px, y - py);
    }
    return { points, length };
  });
  return (point) => {
    const starts = blocks.map(({ points: [first = point] }) =>
      Math.hypot(point[0] - first[0], point[1] - first[1]),
    );
    let nearest = Math.min(...starts);
    for (const [block, { points, length }] of blocks.entries()) {
      if ((starts[block] ?? 0) - length > nearest) continue;
      for (let index = 1; index <= stride; index++) {
        const from = points[index - 1] ?? point;
        const to = points[index] ?? point;
        nearest = Math.min(nearest, distanceToLine(point, from, to));
      }
    }
    return nearest;
  };
}

/** What is compared of a segment: its points, and the distance to it. */
interface Outline {
  curve: Curve;
  distance: () => (point: Point) => number;
}

/**
 * Reads an arc of a circle, with the center on the perpendicular of its chord.
 * The code is its own, not that of the library, whose arcs it checks.
 */
function readArc(
  [x, y]: Point,
  arc: Extract<SvgNormalizedPathSegment, { type: "A" }>,
): Outline {
  if (arc.rx !== arc.ry) throw new Error("Not an arc of a circle");
  const chord = Math.hypot(arc.x - x, arc.y - y);
  const radius = Math.max(arc.rx, chord / 2);
  const height = Math.sqrt(Math.max(0, radius ** 2 - (chord / 2) ** 2));
  const side = arc.largeArc === arc.sweep ? -1 : 1;
  const cx = (x + arc.x) / 2 - (side * height * (arc.y - y)) / chord;
  const cy = (y + arc.y) / 2 + (side * height * (arc.x - x)) / chord;
  const start = Math.atan2(y - cy, x - cx);
  let turn = Math.atan2(arc.y - cy, arc.x - cx) - start;
  if (arc.sweep && turn < 0) turn += 2 * Math.PI;
  if (!arc.sweep && turn > 0) turn -= 2 * Math.PI;
  return {
    curve: (t) => [
      cx + radius * Math.cos(start + turn * t),
      cy + radius * Math.sin(start + turn * t),
    ],
    distance:
      () =>
      ([px, py]) => {
        const angle = (Math.atan2(py - cy, px - cx) - start) * Math.sign(turn);
        const along = (angle + 4 * Math.PI) % (2 * Math.PI);
        return along <= Math.abs(turn)
          ? Math.abs(Math.hypot(px - cx, py - cy) - radius)
          : Math.min(
              Math.hypot(px - x, py - y),
              Math.hypot(px - arc.x, py - arc.y),
            );
      },
  };
}

function read(
  from: Point,
  segment: Exclude<SvgNormalizedPathSegment, { type: "Z" }>,
): Outline {
  if (segment.type === "A") return readArc(from, segment);
  const to: Point = [segment.x, segment.y];
  const controls: Point[] =
    segment.type === "C"
      ? [
          [segment.x1, segment.y1],
          [segment.x2, segment.y2],
        ]
      : segment.type === "Q"
        ? [[segment.x1, segment.y1]]
        : [];
  const curve: Curve = (t) => {
    // De Casteljau's construction.
    let points: Point[] = [from, ...controls, to];
    while (points.length > 1) {
      points = points.slice(1).map((point, index) => {
        const [x, y] = points[index] ?? point;
        return [mix(x, point[0], t), mix(y, point[1], t)];
      });
    }
    return points[0] ?? to;
  };
  return { curve, distance: () => distanceTo(curve) };
}

/**
 * Returns how far the outlines of two normalized paths are apart, in either
 * direction, segment by segment, or infinity when a segment ends elsewhere.
 */
export function deviation(
  a: readonly SvgNormalizedPathSegment[],
  b: readonly SvgNormalizedPathSegment[],
): number {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let largest = 0;
  let current: Point = [0, 0];
  let start = current;
  for (const [index, segment] of a.entries()) {
    const other = b[index];
    if (segment.type === "Z" || other === undefined || other.type === "Z") {
      if (segment.type !== other?.type) return Number.POSITIVE_INFINITY;
      current = start;
      continue;
    }
    if (segment.x !== other.x || segment.y !== other.y) {
      return Number.POSITIVE_INFINITY;
    }
    const isSame = Object.entries(segment).every(
      ([key, value]) =>
        (other as unknown as Record<string, unknown>)[key] === value,
    );
    if (!isSame) {
      const one = read(current, segment);
      const two = read(current, other);
      for (const [from, to] of [
        [one, two],
        [two, one],
      ] as const) {
        const distance = to.distance();
        for (let step = 1; step < samples; step++) {
          largest = Math.max(largest, distance(from.curve(step / samples)));
        }
      }
    }
    current = [segment.x, segment.y];
    if (segment.type === "M") start = current;
  }
  return largest;
}
