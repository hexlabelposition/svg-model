import type { SvgElement } from "../ast";
import { parseLength, readProperty, type SvgLengthUnit } from "../attributes";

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
 * is not a length or needs context to convert. `whole` is what a percentage is
 * of, if known.
 */
export function toUserUnits(
  text: string,
  inStyle: boolean,
  whole?: number,
): number | undefined {
  const length = parseLength(text);
  if (length === undefined) return undefined;
  const { value, unit } = length;
  // CSS allows a plain number as a length only for 0; attributes allow any.
  if (unit === "") return inStyle && value !== 0 ? undefined : value;
  if (unit === "%" && whole !== undefined) {
    const part = (value * whole) / 100;
    return Number.isFinite(part) ? part : undefined;
  }
  const ratio = absoluteUnits[unit];
  if (ratio === undefined) return undefined;
  const converted = (value * ratio[0]) / ratio[1];
  return Number.isFinite(converted) ? converted : undefined;
}

/**
 * Reads a length of a shape in user units: 0 when it is missing, `undefined`
 * when it cannot be computed.
 */
export function readAttribute(
  element: SvgElement,
  name: string,
): number | undefined {
  const text = element.attributes[name];
  return text === undefined ? 0 : toUserUnits(text, false);
}

/**
 * Reads a geometry property, which a declaration in `style` sets over the
 * attribute: `"auto"` when it is missing or written so, `undefined` when it
 * cannot be computed.
 */
export function readSize(
  element: SvgElement,
  name: string,
): number | "auto" | undefined {
  const property = readProperty(element, name);
  if (
    property === undefined ||
    /^[ \t\n\f\r]*auto[ \t\n\f\r]*$/i.test(property.text)
  ) {
    return "auto";
  }
  return toUserUnits(property.text, property.inStyle);
}

/**
 * Reads a geometry property that has no `auto`, such as `cx`: 0 when it is
 * missing.
 */
export function readPosition(
  element: SvgElement,
  name: string,
): number | undefined {
  if (readProperty(element, name) === undefined) return 0;
  const value = readSize(element, name);
  return value === "auto" ? undefined : value;
}

/**
 * Returns the `viewBox` that shows an `<svg>` without one as it is, from its
 * `width` and `height`, or `undefined` if they are not both positive lengths
 * that can be computed.
 */
export function sizeAsViewBox(svg: SvgElement): string | undefined {
  const width = readSize(svg, "width");
  const height = readSize(svg, "height");
  return typeof width === "number" &&
    typeof height === "number" &&
    width > 0 &&
    height > 0
    ? `0 0 ${String(width)} ${String(height)}`
    : undefined;
}
