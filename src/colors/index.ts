export {
  parseColor,
  stringifyColor,
  type SvgColor,
  type SvgCurrentColor,
  type SvgHexColor,
  type SvgHslColor,
  type SvgHwbColor,
  type SvgLabColor,
  type SvgNamedColor,
  type SvgOklchColor,
  type SvgRgbColor,
} from "./color";
export type { SvgColorName } from "./named";
export { minifyColor, minifyColors } from "./minify";
export { normalizeColor } from "./normalize";
export { extractColors } from "./extract";
export { replaceColor } from "./replace";
export type { SvgColorProperty, SvgColorUse } from "./scan";
