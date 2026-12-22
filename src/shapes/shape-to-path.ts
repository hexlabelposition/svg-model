import type { SvgElement } from "../ast";
import {
  getStyleProperty,
  parseLength,
  type SvgLengthUnit,
} from "../attributes";
import {
  normalizePath,
  parsePath,
  type SvgNormalizedPathSegment,
} from "../paths";
import {
  addExact,
  isWhitespace,
  scanNumber,
  splitImportant,
  toFinite,
} from "../shared";

/**
 * User units per absolute unit, with 96 to an inch, as fractions of integers:
 * dividing by 25.4 would turn `25.4mm` into 95.99999999999999. Units that are
 * not listed need a viewport or a font size to convert.
 */
const absoluteUnits: Readonly<
  Partial<Record<SvgLengthUnit, readonly [number, number]>>
> = {
  px: [1, 1],
  in: [96, 1],
  cm: [9600, 254],
  mm: [960, 254],
  Q: [960, 1016],
  pt: [4, 3],
  pc: [16, 1],
};

/**
 * Parses a length and converts it to user units, or returns `undefined` if it
 * is not a length or needs context to convert.
 */
function toUserUnits(text: string, inStyle: boolean): number | undefined {
  const length = parseLength(text);
  if (length === undefined) return undefined;
  const { value, unit } = length;
  // CSS allows a plain number as a length only for 0; attributes allow any.
  if (unit === "") return inStyle && value !== 0 ? undefined : value;
  const ratio = absoluteUnits[unit];
  if (ratio === undefined) return undefined;
  const converted = (value * ratio[0]) / ratio[1];
  return Number.isFinite(converted) ? converted : undefined;
}

/**
 * Reads a length of a shape in user units: 0 when it is missing, `undefined`
 * when it cannot be computed.
 */
function readAttribute(element: SvgElement, name: string): number | undefined {
  const text = element.attributes[name];
  return text === undefined ? 0 : toUserUnits(text, false);
}

/**
 * Reads a geometry property, which a declaration in `style` sets over the
 * attribute: `"auto"` when it is missing or written so, `undefined` when it
 * cannot be computed.
 */
function readSize(
  element: SvgElement,
  name: string,
): number | "auto" | undefined {
  const declared = getStyleProperty(element, name);
  const text =
    declared === undefined
      ? element.attributes[name]
      : splitImportant(declared).value;
  if (text === undefined || /^[ \t\n\f\r]*auto[ \t\n\f\r]*$/i.test(text)) {
    return "auto";
  }
  return toUserUnits(text, declared !== undefined);
}

/**
 * Reads a geometry property that has no `auto`, such as `cx`: 0 when it is
 * missing.
 */
function readPosition(element: SvgElement, name: string): number | undefined {
  const isSet =
    getStyleProperty(element, name) !== undefined ||
    element.attributes[name] !== undefined;
  if (!isSet) return 0;
  const value = readSize(element, name);
  return value === "auto" ? undefined : value;
}

function rectToPath(
  element: SvgElement,
): SvgNormalizedPathSegment[] | undefined {
  const x = readPosition(element, "x");
  const y = readPosition(element, "y");
  let width = readSize(element, "width");
  let height = readSize(element, "height");
  let rx = readSize(element, "rx");
  let ry = readSize(element, "ry");
  if (
    x === undefined ||
    y === undefined ||
    width === undefined ||
    height === undefined ||
    rx === undefined ||
    ry === undefined
  ) {
    return undefined;
  }
  if (width === "auto") width = 0;
  if (height === "auto") height = 0;
  if (width <= 0 || height <= 0) return [];

  // A negative radius is invalid and counts as `auto`: the other radius.
  if (rx !== "auto" && rx < 0) rx = "auto";
  if (ry !== "auto" && ry < 0) ry = "auto";
  if (rx === "auto") rx = ry === "auto" ? 0 : ry;
  if (ry === "auto") ry = rx;
  rx = Math.min(rx, width / 2);
  ry = Math.min(ry, height / 2);

  const right = addExact(x, width);
  const bottom = addExact(y, height);
  if (rx === 0 || ry === 0) {
    return [
      { type: "M", x, y },
      { type: "L", x: right, y },
      { type: "L", x: right, y: bottom },
      { type: "L", x, y: bottom },
      { type: "Z" },
    ];
  }

  const innerLeft = addExact(x, rx);
  const innerRight = addExact(right, -rx);
  const innerTop = addExact(y, ry);
  const innerBottom = addExact(bottom, -ry);
  return [
    { type: "M", x: innerLeft, y },
    { type: "L", x: innerRight, y },
    quarter(rx, ry, right, innerTop),
    { type: "L", x: right, y: innerBottom },
    quarter(rx, ry, innerRight, bottom),
    { type: "L", x: innerLeft, y: bottom },
    quarter(rx, ry, x, innerBottom),
    { type: "L", x, y: innerTop },
    quarter(rx, ry, innerLeft, y),
    { type: "Z" },
  ];
}

/** A clockwise quarter of an ellipse to a point. */
const quarter = (
  rx: number,
  ry: number,
  x: number,
  y: number,
): SvgNormalizedPathSegment => ({
  type: "A",
  rx,
  ry,
  rotation: 0,
  largeArc: false,
  sweep: true,
  x,
  y,
});

function ellipseToPath(
  element: SvgElement,
  rx: number | undefined,
  ry: number | undefined,
): SvgNormalizedPathSegment[] | undefined {
  const cx = readPosition(element, "cx");
  const cy = readPosition(element, "cy");
  if (
    cx === undefined ||
    cy === undefined ||
    rx === undefined ||
    ry === undefined
  ) {
    return undefined;
  }
  if (rx <= 0 || ry <= 0) return [];
  const right = addExact(cx, rx);
  return [
    { type: "M", x: right, y: cy },
    quarter(rx, ry, cx, addExact(cy, ry)),
    quarter(rx, ry, addExact(cx, -rx), cy),
    quarter(rx, ry, cx, addExact(cy, -ry)),
    quarter(rx, ry, right, cy),
    { type: "Z" },
  ];
}

function lineToPath(
  element: SvgElement,
): SvgNormalizedPathSegment[] | undefined {
  const x1 = readAttribute(element, "x1");
  const y1 = readAttribute(element, "y1");
  const x2 = readAttribute(element, "x2");
  const y2 = readAttribute(element, "y2");
  if (
    x1 === undefined ||
    y1 === undefined ||
    x2 === undefined ||
    y2 === undefined
  ) {
    return undefined;
  }
  return [
    { type: "M", x: x1, y: y1 },
    { type: "L", x: x2, y: y2 },
  ];
}

/**
 * Parses the numbers of `points`. As in path data, and unlike in other lists,
 * a number that starts with a sign or a `.` needs no separator before it:
 * `10-5` is 10 and -5. Empty text is no numbers.
 */
function parsePoints(text: string): number[] | undefined {
  const numbers: number[] = [];
  let position = 0;
  const skipWhitespace = () => {
    while (isWhitespace(text[position])) position++;
  };
  skipWhitespace();
  while (position < text.length) {
    if (numbers.length > 0 && text[position] === ",") {
      position++;
      skipWhitespace();
    }
    const end = scanNumber(text, position);
    if (end === -1) return undefined;
    const value = toFinite(text.slice(position, end));
    if (value === undefined) return undefined;
    numbers.push(value);
    position = end;
    skipWhitespace();
  }
  return numbers;
}

function pointsToPath(
  element: SvgElement,
  close: boolean,
): SvgNormalizedPathSegment[] | undefined {
  const numbers = parsePoints(element.attributes.points ?? "");
  if (numbers === undefined || numbers.length % 2 !== 0) return undefined;
  if (numbers.length === 0) return [];

  const path: SvgNormalizedPathSegment[] = [];
  let x: number | undefined;
  for (const number of numbers) {
    if (x === undefined) {
      x = number;
    } else {
      path.push({ type: path.length === 0 ? "M" : "L", x, y: number });
      x = undefined;
    }
  }
  if (close) path.push({ type: "Z" });
  return path;
}

/**
 * Converts a shape to the path that draws it: `rect`, `circle`, `ellipse`,
 * `line`, `polyline`, `polygon`, or `path`, whose `d` is normalized. The
 * element is not changed.
 *
 * The path has absolute `M`, `L`, `A` and `Z` commands, and any normalized
 * command for `path`, so `getPathBounds`, `getPathLength` and `transformPath`
 * take it as it is. It starts where SVG 2 starts the shape and runs in the
 * same direction, which dashes depend on.
 *
 * A shape that draws nothing, such as a `rect` without a width, gives `[]`.
 * The result is `undefined` for any other element, for an invalid value, and
 * for one the element alone does not tell, such as `50%` or `2em`. Absolute
 * units such as `mm` are converted to user units.
 *
 * Geometry properties in the `style` attribute, such as `r: 5px`, win over
 * attributes. `<style>` sheets, `transform`, the stroke and markers are not
 * taken into account (docs/MODULES.md#shapes).
 *
 * @example
 * ```ts
 * // <rect width="10" height="6"/>
 * stringifyPath(shapeToPath(rect)!); // "M0 0 L10 0 L10 6 L0 6 Z"
 *
 * // <circle cx="5" cy="5" r="3"/>
 * getPathBounds(shapeToPath(circle)!); // { x: 2, y: 2, width: 6, height: 6 }
 *
 * // <rect width="50%" height="6"/>
 * shapeToPath(rect); // undefined: depends on the viewport
 * ```
 */
export function shapeToPath(
  element: SvgElement,
): SvgNormalizedPathSegment[] | undefined {
  switch (element.name) {
    case "rect":
      return rectToPath(element);
    case "circle": {
      const r = readPosition(element, "r");
      return ellipseToPath(element, r, r);
    }
    case "ellipse": {
      const rx = readSize(element, "rx");
      const ry = readSize(element, "ry");
      // An `auto` radius is the other one, and two of them are 0.
      const other = (value: number | "auto" | undefined) =>
        value === "auto" ? 0 : value;
      return ellipseToPath(
        element,
        rx === "auto" ? other(ry) : rx,
        ry === "auto" ? other(rx) : ry,
      );
    }
    case "line":
      return lineToPath(element);
    case "polyline":
      return pointsToPath(element, false);
    case "polygon":
      return pointsToPath(element, true);
    case "path": {
      // A `d` in `style` is a CSS path(), which is not read.
      if (getStyleProperty(element, "d") !== undefined) return undefined;
      const path = parsePath(element.attributes.d ?? "");
      return path === undefined ? undefined : normalizePath(path);
    }
    default:
      return undefined;
  }
}
