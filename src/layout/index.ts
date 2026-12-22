export { fitViewBox, type FitViewBoxOptions } from "./fit";
export {
  getElementBounds,
  getElementBoundsMap,
  type ElementBoundsOptions,
} from "./bounds";
export { getElementMatrices, getElementMatrix } from "./matrix";
// Internal: used by `optimize`, not exported from src/index.ts.
export { isHidden } from "./bounds";
export { identity, readProperty, readSheets, type Sheets } from "./matrix";
export { initialPaint, measurePaint, readPaint, type Paint } from "./paint";
