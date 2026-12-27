import { isElement, type SvgElement } from "../ast";
import { parseNumber } from "../attributes";
import {
  getPathBounds,
  getStrokeEdges,
  transformPath,
  type Edges,
  type Stroke,
} from "../geometry";
import type { SvgNormalizedPathSegment } from "../paths";
import { addExact } from "../shared";
import { shapeToPath, toUserUnits } from "../shapes";
import type { SvgMatrix } from "../transforms";
import { isHidden, readProperty, type Sheets } from "./matrix";

/**
 * The properties that decide what of a shape is painted. All are inherited. A
 * value that cannot be told, or is not valid, is `undefined`.
 */
export type Paint = {
  readonly [Name in keyof Stroke]: Stroke[Name] | undefined;
} & {
  readonly fill: boolean | undefined;
  readonly stroke: boolean | undefined;
  readonly visible: boolean | undefined;
};

/** What an element has when nothing sets it. */
export const initialPaint: Paint = {
  fill: true,
  stroke: false,
  visible: true,
  width: 1,
  linecap: "butt",
  linejoin: "miter",
  miterlimit: 4,
  dashed: false,
};

/**
 * Whether a paint draws something. Any other value than `none` counts, also a
 * transparent color or a gradient that does not exist.
 */
const readPainted = (text: string): boolean | undefined =>
  text.includes("var(") ? undefined : text !== "none";

const readWidth = (text: string): number | undefined => {
  const width = toUserUnits(text, false);
  return width === undefined || width < 0 ? undefined : width;
};

const readLimit = (text: string): number | undefined => {
  const limit = parseNumber(text);
  return limit === undefined || limit < 0 ? undefined : limit;
};

/** Returns the paint of an element, given that of its parent. */
export function readPaint(element: SvgElement, inherited: Paint): Paint {
  const read = <Name extends keyof Paint>(
    key: Name,
    property: string,
    parse: (text: string) => Paint[Name] | undefined,
  ): Paint[Name] | undefined => {
    const text = readProperty(element, property)?.text.trim().toLowerCase();
    if (text === undefined || text === "inherit" || text === "unset") {
      return inherited[key];
    }
    return text === "initial" ? initialPaint[key] : parse(text);
  };
  return {
    fill: read("fill", "fill", readPainted),
    stroke: read("stroke", "stroke", readPainted),
    visible: read("visible", "visibility", (text) =>
      text === "visible"
        ? true
        : text === "hidden" || text === "collapse"
          ? false
          : undefined,
    ),
    width: read("width", "stroke-width", readWidth),
    linecap: read("linecap", "stroke-linecap", (text) =>
      text === "butt" || text === "round" || text === "square"
        ? text
        : undefined,
    ),
    linejoin: read("linejoin", "stroke-linejoin", (text) =>
      text === "miter" || text === "round" || text === "bevel"
        ? text
        : undefined,
    ),
    miterlimit: read("miterlimit", "stroke-miterlimit", readLimit),
    dashed: read("dashed", "stroke-dasharray", (text) =>
      text.includes("var(") ? undefined : text !== "none",
    ),
  };
}

/**
 * Returns the subpaths that may enclose an area: those with a curve or at
 * least two lines. The others have nothing to fill.
 */
function removeLines(
  path: readonly SvgNormalizedPathSegment[],
): SvgNormalizedPathSegment[] {
  const result: SvgNormalizedPathSegment[] = [];
  let subpath: SvgNormalizedPathSegment[] = [];
  let edges = 0;
  const flush = () => {
    if (edges > 1) result.push(...subpath);
    subpath = [];
    edges = 0;
  };
  for (const segment of path) {
    if (segment.type === "M") flush();
    if (segment.type === "L") edges++;
    else if (segment.type !== "M" && segment.type !== "Z") edges += 2;
    subpath.push(segment);
  }
  flush();
  return result;
}

/** Whether the width of a stroke may depend on the size of the page. */
const keepsStrokeWidth = (element: SvgElement): boolean =>
  /non-scaling-stroke|var\(/i.test(
    readProperty(element, "vector-effect")?.text ?? "none",
  );

/** Whether an element has characters of its own, not only in its children. */
export const hasOwnText = ({ children }: SvgElement): boolean =>
  children.some(
    (node) =>
      (node.type === "text" || node.type === "cdata") &&
      node.value.trim() !== "",
  );

/**
 * Returns how far the widest stroke in a text reaches out of its letters, half
 * its width: `null` when no letter is painted, `undefined` when that cannot be
 * told. Each `<tspan>` may have a paint of its own.
 */
export function measureTextStroke(
  text: SvgElement,
  paint: Paint,
  sheets: Sheets,
): number | null | undefined {
  if (sheets.stroke) return undefined;
  let result: number | null = null;
  const stack: [SvgElement, Paint, boolean][] = [
    [text, paint, keepsStrokeWidth(text)],
  ];
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    const [element, own, keepsWidth] = next;
    for (const child of element.children) {
      if (isElement(child) && !isHidden(child)) {
        stack.push([
          child,
          readPaint(child, own),
          keepsWidth || keepsStrokeWidth(child),
        ]);
      }
    }
    if (!hasOwnText(element) || own.visible === false) continue;
    const fill = sheets.fill || own.fill;
    const { visible, stroke, width } = own;
    if (visible === undefined || fill === undefined || stroke === undefined) {
      return undefined;
    }
    if (stroke && width !== 0) {
      if (width === undefined || keepsWidth) return undefined;
      result = Math.max(result ?? 0, width / 2);
    } else if (fill) {
      result ??= 0;
    }
  }
  return result;
}

/**
 * Returns the edges of what a shape paints, its fill and its stroke, through
 * the matrix from it to the root: `null` when it paints nothing, `undefined`
 * when that cannot be told.
 */
export function measurePaint(
  element: SvgElement,
  matrix: SvgMatrix,
  paint: Paint,
  sheets: Sheets,
): Edges | null | undefined {
  const { visible, width, linecap, linejoin, miterlimit, dashed } = paint;
  if (sheets.stroke) return undefined;
  if (visible !== true) return visible === false ? null : undefined;

  const path = shapeToPath(element);
  if (path === undefined) return undefined;
  // It is drawn as a line without a width.
  if (matrix.a * matrix.d === matrix.b * matrix.c) return null;

  const fill = sheets.fill || paint.fill;
  if (fill === undefined || paint.stroke === undefined) return undefined;
  const edges: Edges[] = [];
  if (fill) {
    const bounds = getPathBounds(transformPath(removeLines(path), matrix));
    if (bounds !== undefined && bounds.width > 0 && bounds.height > 0) {
      const { x, y } = bounds;
      edges.push({
        left: x,
        top: y,
        right: addExact(x, bounds.width),
        bottom: addExact(y, bounds.height),
      });
    }
  }
  if (paint.stroke && width !== 0) {
    if (
      width === undefined ||
      linecap === undefined ||
      linejoin === undefined ||
      miterlimit === undefined ||
      dashed === undefined ||
      keepsStrokeWidth(element)
    ) {
      return undefined;
    }
    const stroke = getStrokeEdges(
      path,
      { width, linecap, linejoin, miterlimit, dashed },
      matrix,
    );
    if (stroke !== undefined) edges.push(stroke);
  }
  const [first, second = first] = edges;
  if (first === undefined || second === undefined) return null;
  const result = {
    left: Math.min(first.left, second.left),
    top: Math.min(first.top, second.top),
    right: Math.max(first.right, second.right),
    bottom: Math.max(first.bottom, second.bottom),
  };
  return Object.values(result).every(Number.isFinite) ? result : undefined;
}
