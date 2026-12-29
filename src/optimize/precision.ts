import type { SvgViewBox } from "../attributes";
import { maxDecimals } from "../paths";
import type { SvgMatrix } from "../transforms";

/**
 * The largest error a rounded path may have, as a share of the larger side
 * of the drawing (ARCHITECTURE.md#precision).
 */
export const tolerance = 1e-4;

/**
 * Returns how much a matrix stretches a length at most: the larger singular
 * value of its linear part.
 */
export function largestStretch({ a, b, c, d }: SvgMatrix): number {
  const sum = a * a + b * b + c * c + d * d;
  const difference = Math.hypot(
    a * a + b * b - c * c - d * d,
    2 * (a * c + b * d),
  );
  return Math.sqrt((sum + difference) / 2);
}

/**
 * Returns the fewest decimal places to round the path data of an element to
 * so that no point of it moves by more than 10⁻⁴ of the larger side of the
 * drawing, or `undefined` when the path should not be rounded: the matrix or
 * the `viewBox` draws nothing, or even the 100 places that `roundPath` takes at
 * most are too few.
 *
 * `viewBox` is the drawing, usually the `viewBox` of the root `<svg>`, and
 * `matrix` maps the coordinates of the element to those of the drawing: the
 * product of the transforms of its ancestors and its own. Rounding to `n`
 * places moves a point by at most half a unit of the last place, and a
 * control point that `S` or `T` reflects by one and a half
 * (ARCHITECTURE.md#precision); through the matrix, that is at most one and a
 * half units times how much the matrix stretches a length. So a 24×24 icon
 * drawn at scale 1 gets 3 places, and 4 inside `scale(10)`.
 *
 * The result goes to `roundPath`, so rounding is never implicit
 * (ARCHITECTURE.md#paths).
 *
 * @example
 * ```ts
 * const viewBox = { x: 0, y: 0, width: 24, height: 24 };
 * getPathDecimalPlaces(viewBox, getTransformMatrix([])); // 3
 * getPathDecimalPlaces(viewBox, getTransformMatrix(parseTransform("scale(10)")!)); // 4
 * ```
 */
export function getPathDecimalPlaces(
  viewBox: SvgViewBox,
  matrix: SvgMatrix,
): number | undefined {
  const size = Math.max(Math.abs(viewBox.width), Math.abs(viewBox.height));
  const stretch = largestStretch(matrix);
  if (!(stretch > 0) || !Number.isFinite(stretch) || !(size > 0)) {
    return undefined;
  }
  const allowed = (tolerance * size) / stretch;
  let decimals = 0;
  while (1.5 * 10 ** -decimals > allowed) {
    decimals++;
    if (decimals > maxDecimals) return undefined;
  }
  return decimals;
}
