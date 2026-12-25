export { prefixClasses } from "./classes";
export { findReferences, type SvgReference, type SvgReferences } from "./find";
export { prefixIds } from "./prefix";
// Internal: used by `layout` and `optimize`, not exported from src/index.ts.
export { findIdReferences, fragmentIds, listElements } from "./scan";
