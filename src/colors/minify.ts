import type { SvgParent } from "../ast";
import { stringifyColor, type SvgColor } from "./color";
import { namedColors } from "./named";
import { normalizeColor } from "./normalize";
import { scanColors } from "./scan";

/**
 * Names that SVG 1.1 renderers do not read, which a shorter spelling must
 * not use: CSS Color 3 added `transparent` and CSS Color 4 `rebeccapurple`.
 */
const newerNames: ReadonlySet<string> = new Set([
  "transparent",
  "rebeccapurple",
]);

/** The notations that can write colors outside of sRGB. */
const wideNotations: ReadonlySet<SvgColor["type"]> = new Set([
  "lab",
  "lch",
  "oklab",
  "oklch",
] as const);

/**
 * Returns the shortest spelling of a color that draws the same and that SVG
 * 1.1 renderers read too, or `undefined` when there is none to choose.
 *
 * An opaque color is written as the shorter of its hex form and a named color
 * with the same value: `#f00` for `rgb(255, 0, 0)`, `red` for `#ff0000`, `tan`
 * for `#d2b48c`. Channels are rounded to integers as CSS renders them
 * (ARCHITECTURE.md#colors), so `rgb(127.5, 0, 0)` is `maroon`. Names that only
 * CSS Color 3 and 4 define, `transparent` and `rebeccapurple`, are not written.
 * `lab()`, `lch()`, `oklab()` and `oklch()` have no spelling here, since browsers keep more of them
 * than a hex color can, on a wide-gamut screen and in an animation.
 * A color with an alpha other than 1 and `currentColor` have no spelling here,
 * since `#rgba` and `#rrggbbaa` are CSS Color 4 too.
 *
 * @example
 * ```ts
 * minifyColor(parseColor("#FF0000")!); // "red"
 * minifyColor(parseColor("rgb(0, 0, 0)")!); // "#000"
 * minifyColor(parseColor("rgba(0, 0, 0, 0.5)")!); // undefined
 * ```
 *
 * @throws {TypeError} If a value is not finite or a name is not a named
 *   color, as in `normalizeColor`.
 */
export function minifyColor(color: SvgColor): string | undefined {
  const normalized = normalizeColor(color);
  if (wideNotations.has(color.type)) return undefined;
  if (normalized.type === "currentColor" || normalized.alpha !== 1) {
    return undefined;
  }
  let shortest = stringifyColor(normalized);
  const { red, green, blue } = normalized;
  const digits = [red, green, blue]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  for (const [name, value] of Object.entries(namedColors)) {
    if (value === digits && !newerNames.has(name)) {
      if (name.length < shortest.length) shortest = name;
    }
  }
  return shortest;
}

/**
 * Returns the color text of a use: its value, or the fallback after
 * `url(…)`. It only decides whether the new spelling is shorter, so a `)`
 * inside a quoted URL, which would make it look shorter, only leaves the
 * color as it is.
 */
const colorText = (value: string, url: string | undefined): string =>
  url === undefined ? value : value.slice(value.indexOf(")") + 1).trim();

/**
 * Writes every color in a document or element, the element itself
 * included, in its shortest spelling, where `minifyColor` gives one that is
 * shorter than the color as written.
 *
 * Colors are rewritten where `extractColors` finds them
 * (ARCHITECTURE.md#colors): presentation attributes, `style` attributes and the
 * declarations of `<style>` elements, the values of animations, and the
 * fallback color after `url(…)`.
 * Only the color changes; `!important`, other declarations, comments and
 * spacing stay as they are. Every color draws as it did, so the pass is safe in
 * the sense of ARCHITECTURE.md#what-is-safe.
 *
 * @example
 * ```ts
 * // <svg><path fill="#FF0000" style="stroke: rgb(0, 0, 0)"/></svg>
 * minifyAllColors(document);
 * // <svg><path fill="red" style="stroke: #000"/></svg>
 * ```
 */
export function minifyAllColors(parent: SvgParent): void {
  scanColors(parent, (use) => {
    if (use.color === undefined) return undefined;
    const shortest = minifyColor(use.color);
    if (shortest === undefined) return undefined;
    const written = colorText(use.value, use.url);
    return shortest.length < written.length ? shortest : undefined;
  });
}
