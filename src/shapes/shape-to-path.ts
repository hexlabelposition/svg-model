import type { SvgElement } from "../ast";
import { getStyleProperty } from "../attributes";
import {
  normalizePath,
  parsePath,
  type SvgNormalizedPathSegment,
} from "../paths";
import { addExact, skipWhitespace, scanNumber, toFinite } from "../shared";
import { readAttribute, readPosition, readSize } from "./size";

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
  if (!areFinite(right, bottom)) return undefined;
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

/** Whether sums of large numbers are still numbers a path can have. */
const areFinite = (...values: number[]): boolean =>
  values.every(Number.isFinite);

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
  const bottom = addExact(cy, ry);
  const left = addExact(cx, -rx);
  const top = addExact(cy, -ry);
  if (!areFinite(right, bottom, left, top)) return undefined;
  return [
    { type: "M", x: right, y: cy },
    quarter(rx, ry, cx, bottom),
    quarter(rx, ry, left, cy),
    quarter(rx, ry, cx, top),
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
  position = skipWhitespace(text, position);
  while (position < text.length) {
    if (numbers.length > 0 && text[position] === ",") {
      position++;
      position = skipWhitespace(text, position);
    }
    const end = scanNumber(text, position);
    if (end === -1) return undefined;
    const value = toFinite(text.slice(position, end));
    if (value === undefined) return undefined;
    numbers.push(value);
    position = end;
    position = skipWhitespace(text, position);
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
 * The result is `undefined` for any other element, for an invalid value, for
 * an outline beyond the largest number, and for a value the element alone does not tell, such as `50%` or `2em`. Absolute
 * units such as `mm` are converted to user units.
 *
 * Geometry properties in the `style` attribute, such as `r: 5px`, win over
 * attributes. `<style>` sheets, `transform`, the stroke and markers are not
 * taken into account (ARCHITECTURE.md#shapes).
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
