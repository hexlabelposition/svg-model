import type { SvgNormalizedPathSegment } from "../paths";
import { addExact, toCenterArc } from "../shared";
import type { SvgMatrix } from "../transforms";
import { getPathBounds } from "./bounds";
import { quadraticRoots } from "./polynomial";
import { transformPath } from "./transform";

/** How a path is stroked, with a positive width. */
export interface Stroke {
  width: number;
  linecap: "butt" | "round" | "square";
  linejoin: "miter" | "round" | "bevel";
  miterlimit: number;
  dashed: boolean;
}

/** The edges of a rectangle. */
export interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type Vector = readonly [number, number];

/** A part of a subpath between two joins or caps. */
interface Piece {
  /** The points at its ends. */
  from: Vector;
  to: Vector;
  /** Its unit directions there. */
  start: Vector;
  end: Vector;
  /** The curve; `undefined` for a line. */
  curve?: Curve;
}

interface Curve {
  point: (t: number) => Vector;
  /** The first and the second derivative. */
  first: (t: number) => Vector;
  second: (t: number) => Vector;
  /** The parameters in (0, 1) where it is parallel to the lines `r · p = c`. */
  turns: (r: Vector) => number[];
}

const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Vector, b: Vector): number => a[0] * b[1] - a[1] * b[0];
/** Returns `a + b * scale`. */
const add = (a: Vector, b: Vector, scale: number): Vector => [
  a[0] + b[0] * scale,
  a[1] + b[1] * scale,
];
const subtract = (a: Vector, b: Vector): Vector => add(a, b, -1);
const normal = ([x, y]: Vector): Vector => [-y, x];

/** Returns the direction of the first vector that has one. */
function direction(...vectors: Vector[]): Vector | undefined {
  for (const [x, y] of vectors) {
    const length = Math.hypot(x, y);
    if (length > 0) return [x / length, y / length];
  }
  return undefined;
}

function toLine(from: Vector, to: Vector): Piece | undefined {
  const start = direction(subtract(to, from));
  return start && { from, to, start, end: start };
}

const same = (a: Vector, b: Vector): boolean => a[0] === b[0] && a[1] === b[1];

/** How far from the end of a curve that stops there rounding may put it. */
const nearEnd = 1e-6;

/** Returns a cubic curve, or a quadratic one when `p3` is left out. */
function toBezier(
  from: Vector,
  p1: Vector,
  p2: Vector,
  p3?: Vector,
): Piece | undefined {
  const to = p3 ?? p2;
  // A quadratic curve is a cubic one with these control points.
  const c1 = p3 === undefined ? add(from, subtract(p1, from), 2 / 3) : p1;
  const c2 = p3 === undefined ? add(to, subtract(p1, to), 2 / 3) : p2;
  const start = direction(
    subtract(p1, from),
    subtract(p2, from),
    subtract(to, from),
  );
  const end = direction(
    ...(p3 === undefined ? [] : [subtract(to, p2)]),
    subtract(to, p1),
    subtract(to, from),
  );
  if (start === undefined || end === undefined) return undefined;
  // Where a control point is at an end, the curve only stops there, but
  // rounding may put that inside of it, as if it turned back.
  const low = same(p1, from) ? nearEnd : 0;
  const high = same(p3 === undefined ? p1 : p2, to) ? 1 - nearEnd : 1;
  // The derivative divided by 3 is `a t² + b t + c`.
  const a = add(subtract(to, from), subtract(c2, c1), -3);
  const b = add(add(add([0, 0], from, 2), c1, -4), c2, 2);
  const c = subtract(c1, from);
  return {
    from,
    to,
    start,
    end,
    curve: {
      point: (t) => {
        const s = 1 - t;
        let point: Vector = add([0, 0], from, s * s * s);
        point = add(point, c1, 3 * s * s * t);
        point = add(point, c2, 3 * s * t * t);
        return add(point, to, t * t * t);
      },
      first: (t) => add([0, 0], add(add(c, b, t), a, t * t), 3),
      second: (t) => add([0, 0], add(b, a, 2 * t), 3),
      turns: (r) =>
        quadraticRoots(dot(r, a), dot(r, b), dot(r, c)).filter(
          (t) => t > low && t < high,
        ),
    },
  };
}

function toArc(
  from: Vector,
  segment: Extract<SvgNormalizedPathSegment, { type: "A" }>,
): Piece | undefined {
  const to: Vector = [segment.x, segment.y];
  if (from[0] === to[0] && from[1] === to[1]) return undefined;
  const arc = toCenterArc(
    from[0],
    from[1],
    segment.rx,
    segment.ry,
    segment.rotation,
    segment.largeArc,
    segment.sweep,
    to[0],
    to[1],
  );
  if (arc === undefined) return toLine(from, to);
  // The point at an angle is `center + u cos θ + v sin θ`.
  const cos = Math.cos(arc.phi);
  const sin = Math.sin(arc.phi);
  const u: Vector = [arc.rx * cos, arc.rx * sin];
  const v: Vector = [-arc.ry * sin, arc.ry * cos];
  const at = (t: number, turn: number): Vector => {
    const theta = arc.start + arc.sweep * t + turn;
    return add(add([0, 0], u, Math.cos(theta)), v, Math.sin(theta));
  };
  const { sweep } = arc;
  const first = (t: number) => add([0, 0], at(t, Math.PI / 2), sweep);
  const start = direction(first(0));
  const end = direction(first(1));
  if (start === undefined || end === undefined) return toLine(from, to);
  return {
    from,
    to,
    start,
    end,
    curve: {
      point: (t) => add([arc.cx, arc.cy], at(t, 0), 1),
      first,
      second: (t) => add([0, 0], at(t, Math.PI), sweep * sweep),
      turns: (r) => {
        const theta = Math.atan2(dot(r, v), dot(r, u));
        const found: number[] = [];
        for (let turn = -4; turn <= 4; turn++) {
          const t = (theta + turn * Math.PI - arc.start) / sweep;
          // The ends are known exactly.
          if (t > 1e-9 && t < 1 - 1e-9) found.push(t);
        }
        return found;
      },
    },
  };
}

/** A subpath: its pieces, and its start when it has no length. */
interface Subpath {
  start: Vector;
  pieces: Piece[];
  closed: boolean;
}

function toSubpaths(path: readonly SvgNormalizedPathSegment[]): Subpath[] {
  const subpaths: Subpath[] = [];
  let start: Vector = [0, 0];
  let current: Vector = start;
  let subpath: Subpath | undefined;
  for (const segment of path) {
    if (segment.type === "M") {
      start = current = [segment.x, segment.y];
      subpath = undefined;
      continue;
    }
    if (subpath === undefined) {
      subpath = { start, pieces: [], closed: false };
      subpaths.push(subpath);
    }
    const to: Vector = segment.type === "Z" ? start : [segment.x, segment.y];
    let piece: Piece | undefined;
    if (segment.type === "C") {
      piece = toBezier(
        current,
        [segment.x1, segment.y1],
        [segment.x2, segment.y2],
        to,
      );
    } else if (segment.type === "Q") {
      piece = toBezier(current, [segment.x1, segment.y1], to);
    } else if (segment.type === "A") {
      piece = toArc(current, segment);
    } else {
      piece = toLine(current, to);
    }
    if (piece !== undefined) subpath.pieces.push(piece);
    current = to;
    if (segment.type === "Z") {
      subpath.closed = true;
      // What follows without a moveto starts a new one there.
      subpath = undefined;
    }
  }
  return subpaths;
}

/**
 * The parts a curve is split into to find where its bend is as tight as half
 * the stroke, and the halvings that narrow each such place down.
 */
const samples = 32;
const bisections = 40;

/**
 * Returns the parameters where the radius of a curve is `half`, on the side of
 * its normal or, negative, on the other one. The edge of the stroke on that
 * side turns back there.
 */
function findCusps({ first, second }: Curve, half: number): number[] {
  const value = (t: number): number => {
    const velocity = first(t);
    return Math.hypot(...velocity) ** 3 - half * cross(velocity, second(t));
  };
  const found: number[] = [];
  let low = value(0);
  for (let index = 1; index <= samples; index++) {
    const high = value(index / samples);
    if (low < 0 !== high < 0) {
      let from = (index - 1) / samples;
      let to = index / samples;
      for (let step = 0; step < bisections; step++) {
        const middle = (from + to) / 2;
        if (value(middle) < 0 === low < 0) from = middle;
        else to = middle;
      }
      found.push((from + to) / 2);
    }
    low = high;
  }
  return found;
}

/** How far from a place on a curve its directions before and after are read. */
const nearby = 1e-4;

/**
 * Returns the directions in which a curve comes to a place and leaves it when
 * it stops there, as it does where it turns back on itself, or `undefined`
 * when it runs through.
 */
function findStop({ first }: Curve, t: number): [Vector, Vector] | undefined {
  const before = first(t - nearby);
  const after = first(t + nearby);
  const slowest = Math.min(Math.hypot(...before), Math.hypot(...after));
  if (Math.hypot(...first(t)) > slowest * 1e-3) return undefined;
  const incoming = direction(before);
  const outgoing = direction(after);
  return incoming && outgoing && [incoming, outgoing];
}

/**
 * Returns the edges of the stroke of a path drawn through a matrix, or
 * `undefined` when it draws nothing.
 *
 * The edges are exact. The stroke is the union of the lines across the path,
 * of half a width to each side, with the joins and caps, so it reaches
 * farthest in a direction where the path or an edge of the stroke turns, or at
 * a join or a cap. Dashes count as a solid line, with room for their caps at
 * every corner.
 */
export function getStrokeEdges(
  path: readonly SvgNormalizedPathSegment[],
  { width, linecap, linejoin, miterlimit, dashed }: Stroke,
  matrix: SvgMatrix,
): Edges | undefined {
  const half = width / 2;
  const subpaths = toSubpaths(path).filter(
    ({ pieces }) => pieces.length > 0 || linecap !== "butt",
  );
  if (subpaths.length === 0) return undefined;

  // How far the parts reach along x and y of the result, there and back.
  const rows: Vector[] = [
    [matrix.a, matrix.c],
    [matrix.b, matrix.d],
  ];

  if (linecap === "round" && linejoin === "round") {
    // A disc along the path, without the movetos that draw nothing.
    const drawn = getPathBounds(transformPath(path, matrix));
    if (drawn === undefined) return undefined;
    const [x = 0, y = 0] = rows.map((row) => half * Math.hypot(...row));
    return {
      left: addExact(drawn.x, -x),
      top: addExact(drawn.y, -y),
      right: addExact(addExact(drawn.x, drawn.width), x),
      bottom: addExact(addExact(drawn.y, drawn.height), y),
    };
  }

  const [horizontal, vertical] = rows.map((row, index) => {
    const offset = index === 0 ? matrix.e : matrix.f;
    /** How far a disc at a point reaches. */
    const disc = half * Math.hypot(...row);
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    // The sums are exact only for the parts that reach farthest.
    let lowParts: Vector = [0, 0];
    let highParts: Vector = [0, 0];
    const reachTo = (base: number, by: number): void => {
      if (base + by < low) {
        low = base + by;
        lowParts = [base, by];
      }
      if (base + by > high) {
        high = base + by;
        highParts = [base, by];
      }
    };
    /** Adds what lies this far from a point to both sides. */
    const reach = (point: Vector, by: number): void => {
      const base = dot(row, point);
      reachTo(base, -Math.abs(by));
      reachTo(base, Math.abs(by));
    };

    /**
     * Adds the part of a disc that faces outward: the half of a round cap, or
     * the sector between the edges of the lines that meet at a corner, whose
     * half angle has this cosine. The rest of the disc is painted only where
     * the lines are long enough to cover it.
     */
    const reachRound = (point: Vector, outward: Vector, cosine = 0): void => {
      const base = dot(row, point);
      const facing = half * dot(row, outward);
      if (Math.abs(facing) < disc * cosine) return;
      if (facing > 0) reachTo(base, disc);
      if (facing < 0) reachTo(base, -disc);
    };
    /** Adds the round corner between two directions. */
    const reachCorner = (point: Vector, before: Vector, after: Vector) => {
      const outward = direction(subtract(before, after));
      if (outward === undefined) return;
      reachRound(point, outward, Math.hypot(...add(before, after, 1)) / 2);
    };

    for (const { start, pieces, closed } of subpaths) {
      /** How far a cap of a dash reaches from any point, or 0. */
      const dash = !dashed
        ? 0
        : linecap === "round"
          ? disc
          : linecap === "square"
            ? disc * Math.SQRT2
            : 0;
      const first = pieces[0];
      const last = pieces.at(-1);
      if (first === undefined || last === undefined) {
        // A point has a cap that is not turned.
        reach(
          start,
          linecap === "round"
            ? disc
            : half * (Math.abs(row[0]) + Math.abs(row[1])),
        );
        continue;
      }
      if (!closed) {
        for (const [point, outward] of [
          [first.from, [-first.start[0], -first.start[1]]],
          [last.to, last.end],
        ] satisfies [Vector, Vector][]) {
          if (linecap === "round") reachRound(point, outward);
          if (linecap === "square") {
            reach(add(point, outward, half), half * dot(row, normal(outward)));
          }
        }
      }
      let previous = closed ? last : undefined;
      for (const piece of pieces) {
        const { from, to, curve } = piece;
        reach(from, half * dot(row, normal(piece.start)));
        reach(to, half * dot(row, normal(piece.end)));
        if (dash > 0) {
          reach(from, dash);
          reach(to, dash);
        }
        for (const t of curve?.turns(row) ?? []) {
          if (curve === undefined) continue;
          const point = curve.point(t);
          if (dash > 0) reach(point, dash);
          const stop = findStop(curve, t);
          if (stop === undefined) {
            reach(point, disc);
          } else {
            // The browsers round the end where a curve turns back.
            reach(point, half * dot(row, normal(stop[0])));
            reachCorner(point, ...stop);
          }
        }
        if (previous !== undefined) {
          if (linejoin === "round") {
            reachCorner(from, previous.end, piece.start);
          }
          if (linejoin === "miter") {
            const cosine = dot(previous.end, piece.start);
            // The miter is this many times longer than the width.
            const ratio = Math.sqrt(2 / (1 + cosine));
            if (ratio <= miterlimit * (1 + 1e-9)) {
              const side = cross(previous.end, piece.start) > 0 ? -1 : 1;
              const middle = add(normal(previous.end), normal(piece.start), 1);
              reach(add(from, middle, (side * half) / (1 + cosine)), 0);
            }
          }
        }
        previous = piece;
      }
      for (const { from, to, curve } of pieces) {
        if (curve === undefined) continue;
        // In a bend tighter than half the stroke, its inner edge turns back.
        // That reaches farther than the rest only in short curves.
        const points = [from, to, ...curve.turns(row).map(curve.point)];
        const values = points.map((point) => dot(row, point));
        if (
          Math.min(...values) - disc >= low &&
          Math.max(...values) + disc <= high
        ) {
          continue;
        }
        for (const side of [half, -half]) {
          for (const t of findCusps(curve, side)) {
            const across = direction(curve.first(t));
            if (across === undefined) continue;
            reach(add(curve.point(t), normal(across), side), 0);
          }
        }
      }
    }
    const sum = ([base, by]: Vector): number =>
      addExact(addExact(base, offset), by);
    return [sum(lowParts), sum(highParts)] as const;
  });
  if (horizontal === undefined || vertical === undefined) return undefined;
  return {
    left: horizontal[0],
    top: vertical[0],
    right: horizontal[1],
    bottom: vertical[1],
  };
}
