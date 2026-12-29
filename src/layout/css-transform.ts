import { parseAngle, parseNumber } from "../attributes";
import type { SvgBounds } from "../geometry";
import { toUserUnits } from "../shapes";
import {
  getTransformMatrix,
  multiplyMatrices,
  type SvgMatrix,
  type SvgTransformFunction,
} from "../transforms";

const readLength = (text: string, whole?: number): number | undefined =>
  toUserUnits(text, true, whole);

const readNumber = (text: string): number | undefined => parseNumber(text);

/** Degrees per unit; radians are converted apart, to divide only once. */
const angleUnits = { deg: 1, grad: 0.9, turn: 360 };

/** Reads an angle in degrees. CSS allows a plain number only for 0. */
function readAngle(text: string): number | undefined {
  const angle = parseAngle(text);
  if (angle === undefined) return undefined;
  const { value, unit } = angle;
  if (unit === "") return value === 0 ? 0 : undefined;
  return unit === "rad" ? (value * 180) / Math.PI : value * angleUnits[unit];
}

interface CssFunction {
  read: (text: string, whole?: number) => number | undefined;
  /** What a percentage in each argument is of; none is allowed otherwise. */
  sides?: readonly ("width" | "height")[];
  /** How many arguments it can have. */
  counts: readonly number[];
  build: (...values: [number, ...number[]]) => SvgTransformFunction;
}

/** The functions of CSS that a matrix of SVG can hold, by lowercase name. */
const cssFunctions: Readonly<Record<string, CssFunction>> = {
  matrix: {
    read: readNumber,
    counts: [6],
    build: (a, b = 0, c = 0, d = 0, e = 0, f = 0) => ({
      type: "matrix",
      a,
      b,
      c,
      d,
      e,
      f,
    }),
  },
  translate: {
    read: readLength,
    sides: ["width", "height"],
    counts: [1, 2],
    build: (x, y = 0) => ({ type: "translate", x, y }),
  },
  translatex: {
    read: readLength,
    sides: ["width"],
    counts: [1],
    build: (x) => ({ type: "translate", x, y: 0 }),
  },
  translatey: {
    read: readLength,
    sides: ["height"],
    counts: [1],
    build: (y) => ({ type: "translate", x: 0, y }),
  },
  scale: {
    read: readNumber,
    counts: [1, 2],
    build: (x, y = x) => ({ type: "scale", x, y }),
  },
  scalex: {
    read: readNumber,
    counts: [1],
    build: (x) => ({ type: "scale", x, y: 1 }),
  },
  scaley: {
    read: readNumber,
    counts: [1],
    build: (y) => ({ type: "scale", x: 1, y }),
  },
  rotate: {
    read: readAngle,
    counts: [1],
    build: (angle) => ({ type: "rotate", angle }),
  },
  skew: {
    read: readAngle,
    counts: [1, 2],
    // Both at once, which is not skewX() and then skewY().
    build: (x, y = 0) => ({
      type: "matrix",
      a: 1,
      b: getTransformMatrix([{ type: "skewY", angle: y }]).b,
      c: getTransformMatrix([{ type: "skewX", angle: x }]).c,
      d: 1,
      e: 0,
      f: 0,
    }),
  },
  skewx: {
    read: readAngle,
    counts: [1],
    build: (angle) => ({ type: "skewX", angle }),
  },
  skewy: {
    read: readAngle,
    counts: [1],
    build: (angle) => ({ type: "skewY", angle }),
  },
};

/** Builds a function from its arguments, or `undefined` if one is not known. */
function buildFunction(
  name: string,
  parts: readonly string[],
  box: SvgBounds | undefined,
): SvgTransformFunction | undefined {
  const definition = Object.hasOwn(cssFunctions, name)
    ? cssFunctions[name]
    : undefined;
  if (!definition?.counts.includes(parts.length)) return undefined;
  const values: number[] = [];
  for (const [index, part] of parts.entries()) {
    const side = definition.sides?.[index];
    const value = definition.read(part, side && box?.[side]);
    if (value === undefined) return undefined;
    values.push(value);
  }
  const [first, ...rest] = values;
  return first === undefined ? undefined : definition.build(first, ...rest);
}

/**
 * Reads the value of the CSS property `transform`, or returns `undefined` when
 * it is not valid, or depends on a size, a font, a variable or a third
 * dimension.
 */
function readFunctions(
  text: string,
  box: SvgBounds | undefined,
): SvgTransformFunction[] | undefined {
  const functions: SvgTransformFunction[] = [];
  const pattern = /\s*([a-z]+)\(([^()]*)\)\s*/iy;
  while (pattern.lastIndex < text.length) {
    const [, name = "", list = ""] = pattern.exec(text) ?? [];
    // Without a match, the name is empty.
    const next = buildFunction(name.toLowerCase(), list.split(","), box);
    if (next === undefined) return undefined;
    functions.push(next);
  }
  return functions.length === 0 ? undefined : functions;
}

/** The properties that move an element, in the order they are applied. */
const properties = ["translate", "rotate", "scale", "transform"] as const;

/** The values of these properties in a `style`, without `none`. */
export type CssTransform = Partial<Record<(typeof properties)[number], string>>;

export const isTransformProperty = (name: string): name is keyof CssTransform =>
  (properties as readonly string[]).includes(name);

/**
 * Returns the matrix of the CSS properties that transform an element, before
 * its origin, or `undefined` when it cannot be told. `attribute` is the matrix
 * of the attribute `transform`, which the property replaces, and `box` what a
 * percentage is relative to, if known.
 */
export function readCssTransform(
  values: CssTransform,
  attribute: SvgMatrix,
  box: SvgBounds | undefined,
): SvgMatrix | undefined {
  let matrix: SvgMatrix | undefined;
  for (const name of properties) {
    const text = values[name];
    let next = attribute;
    if (text === undefined) {
      if (name !== "transform") continue;
    } else {
      const single =
        name === "transform"
          ? readFunctions(text, box)
          : buildFunction(name, text.trim().split(/\s+/), box);
      if (single === undefined) return undefined;
      next = getTransformMatrix(Array.isArray(single) ? single : [single]);
    }
    matrix = matrix === undefined ? next : multiplyMatrices(matrix, next);
  }
  return matrix;
}
