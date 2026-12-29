export {
  parseColor,
  stringifyColor,
  type SvgColor,
  type SvgCurrentColor,
  type SvgHexColor,
  type SvgHslColor,
  type SvgHwbColor,
  type SvgLabColor,
  type SvgLchColor,
  type SvgNamedColor,
  type SvgOklabColor,
  type SvgOklchColor,
  type SvgRgbColor,
} from "./color";
export type { SvgColorName } from "./named";
export { minifyColor, minifyAllColors } from "./minify";
export { normalizeColor } from "./normalize";
export { extractColors } from "./extract";
export { replaceColor } from "./replace";
export { replaceAllColors } from "./replace-all";
export { isSameColor } from "./same";
export { getUniqueColors } from "./unique";
export type { SvgColorProperty, SvgColorUse } from "./scan";
