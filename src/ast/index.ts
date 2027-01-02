export type {
  SvgCData,
  SvgChild,
  SvgComment,
  SvgDoctype,
  SvgDocument,
  SvgDocumentChild,
  SvgElement,
  SvgInstruction,
  SvgNode,
  SvgParent,
  SvgPosition,
  SvgSourcePoint,
  SvgText,
  SvgXmlDeclaration,
} from "./types";
export { clone } from "./clone";
export { createElement } from "./create";
export {
  isCData,
  isComment,
  isDoctype,
  isElement,
  isInstruction,
  isText,
} from "./guards";
export { removeElement, removeElements } from "./remove";
export { getRoot } from "./root";
export { find, findAll, findAllElements, findElement, walk } from "./walk";
// For other modules; not part of the package API.
export { listElements, localName, styleTexts } from "./elements";
