export { prefixClasses } from "./classes";
export { findReferences, type SvgReference, type SvgReferences } from "./find";
export { indexReferences, type SvgReferenceIndex } from "./reference-index";
export { prefixIds } from "./prefix";
export { hasScripts } from "./scripts";
// For other modules; not part of the package API.
export { findKeptNames } from "./kept";
export {
  drawnIds,
  findIdReferences,
  hasUnknownReferences,
  linkedIds,
} from "./scan";
export { selectsGlobally } from "./selectors";
