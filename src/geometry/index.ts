export { getPathBounds, type SvgBounds } from "./bounds";
export { getPathLength } from "./length";
export { measurePath, type SvgPathMeasure } from "./measure";
export { getPointAtLength, type SvgPathPoint } from "./point";
export { simplifyPath } from "./simplify";
export { transformPath } from "./transform";
// Internal: used by `layout`, not exported from src/index.ts.
export { getStrokeEdges, type Edges, type Stroke } from "./stroke";
