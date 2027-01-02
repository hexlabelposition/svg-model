export { hasAnimations } from "./animations";
export { removeRootDimensions } from "./dimensions";
export { fitViewBox, type FitViewBoxOptions } from "./fit";
export {
  getAllElementBounds,
  getElementBounds,
  type ElementBoundsOptions,
} from "./bounds";
export { getAllElementMatrices, getElementMatrix } from "./matrix";
export { transformElement } from "./transform";
// For other modules; not part of the package API.
export { isHidden, readSheets, type Sheets } from "./place";
export { initialPaint, measurePaint, readPaint, type Paint } from "./paint";
