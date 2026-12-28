export { prefixClasses } from "./classes";
export { findReferences, type SvgReference, type SvgReferences } from "./find";
export { prefixIds } from "./prefix";
// Internal: used by other modules, not exported from src/index.ts.
export {
  findIdReferences,
  fragmentIds,
  hasUnknownReferences,
  linkedIds,
  listElements,
  localName,
  styleTexts,
} from "./scan";
export { selectsGlobally } from "./selectors";
