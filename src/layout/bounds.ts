import type { SvgElement } from "../ast";
import { getPathBounds, transformPath, type SvgBounds } from "../geometry";
import type { SvgPathSegment } from "../paths";
import { fragmentIds, listElements } from "../references";
import { addExact } from "../shared";
import { readPosition, readSize, shapeToPath } from "../shapes";
import { multiplyMatrix, type SvgMatrix } from "../transforms";
import {
  findPath,
  identity,
  placeElement,
  readProperty,
  readSheets,
  readViewport,
  translation,
  type Sheets,
} from "./matrix";

/** Elements that draw their children. */
const containers: ReadonlySet<string> = new Set(["svg", "g", "a", "switch"]);

const shapes: ReadonlySet<string> = new Set([
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "path",
]);

/** Whether an element of a name draws something, itself or its children. */
const isDrawn = (name: string): boolean =>
  containers.has(name) ||
  shapes.has(name) ||
  name === "use" ||
  name === "image" ||
  name === "foreignObject" ||
  name === "text";

/** Whether a prefixed name may be one of those: `svg:g`, not `inkscape:grid`. */
const isPrefixedDrawn = (name: string): boolean =>
  name.includes(":") && isDrawn(name.slice(name.indexOf(":") + 1));

/**
 * The most elements one call measures in `<use>` elements. A few of them, one
 * inside another, can draw billions.
 */
const maxCopies = 500_000;

/**
 * The most elements one inside another, through `<use>` too, so that a long
 * chain does not overflow the stack.
 */
const maxDepth = 1500;

/** The edges of a rectangle. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The box of what an element draws, `null` when it draws nothing, and
 * `undefined` when that cannot be told.
 */
type Extent = Box | null | undefined;

/** What one call knows about the document. */
interface Context {
  root: SvgElement;
  sheets: Sheets;
  /** The elements by id, the first one with it; made for the first `<use>`. */
  ids?: Map<string, SvgElement>;
  /** The elements being measured, to find a `<use>` that draws itself. */
  active: Set<SvgElement>;
  depth: number;
  /** How many elements were measured in a `<use>`. */
  copies: number;
  /** Takes the box of each element that is not drawn by a `<use>`. */
  found?: (element: SvgElement, box: Box) => void;
}

const createContext = (root: SvgElement): Context => ({
  root,
  sheets: readSheets(root),
  active: new Set(),
  depth: 0,
  copies: 0,
});

const toBounds = ({ left, top, right, bottom }: Box): SvgBounds => ({
  x: left,
  y: top,
  width: addExact(right, -left),
  height: addExact(bottom, -top),
});

/** Returns the box of path data drawn through a matrix. */
function measurePath(
  path: readonly SvgPathSegment[] | undefined,
  matrix: SvgMatrix,
): Extent {
  if (path === undefined) return undefined;
  // Movetos alone draw nothing.
  if (path.every(({ type }) => type === "M")) return null;
  const bounds = getPathBounds(transformPath(path, matrix));
  if (bounds === undefined) return null;
  const { x, y, width, height } = bounds;
  const box = {
    left: x,
    top: y,
    right: addExact(x, width),
    bottom: addExact(y, height),
  };
  return Object.values(box).every(Number.isFinite) ? box : undefined;
}

/** Returns the box of an `<image>` or a `<foreignObject>`. */
function measureFrame(element: SvgElement, matrix: SvgMatrix): Extent {
  const x = readPosition(element, "x");
  const y = readPosition(element, "y");
  let width = readSize(element, "width");
  let height = readSize(element, "height");
  if (element.name === "foreignObject") {
    if (width === "auto") width = 0;
    if (height === "auto") height = 0;
  }
  // The size of an image without one is in its file.
  if (
    x === undefined ||
    y === undefined ||
    typeof width !== "number" ||
    typeof height !== "number"
  ) {
    return undefined;
  }
  if (width <= 0 || height <= 0) return null;
  const right = addExact(x, width);
  const bottom = addExact(y, height);
  return measurePath(
    [
      { type: "M", x, y },
      { type: "L", x: right, y },
      { type: "L", x: right, y: bottom },
      { type: "L", x, y: bottom },
    ],
    matrix,
  );
}

const hasText = (element: SvgElement): boolean =>
  element.children.some((node) =>
    node.type === "element"
      ? hasText(node)
      : (node.type === "text" || node.type === "cdata") &&
        node.value.trim() !== "",
  );

/** What browsers accept in `requiredExtensions`. */
const extensions: ReadonlySet<string> = new Set([
  "http://www.w3.org/1999/xhtml",
  "http://www.w3.org/1998/Math/MathML",
]);

/**
 * Whether the conditions of an element hold, or `undefined` when that depends
 * on the reader, as `systemLanguage` does.
 */
function meetsConditions({ attributes }: SvgElement): boolean | undefined {
  const { requiredExtensions, systemLanguage } = attributes;
  if (requiredExtensions !== undefined) {
    const names = requiredExtensions.trim().split(/\s+/);
    if (!names.every((name) => extensions.has(name))) return false;
  }
  if (systemLanguage === undefined) return true;
  return systemLanguage.trim() === "" ? false : undefined;
}

/**
 * Whether an element is drawn when its parent is, or `undefined` when that
 * cannot be told.
 */
function isShown(
  parent: SvgElement,
  element: SvgElement,
  { root, sheets, active }: Context,
): boolean | undefined {
  // A <symbol> draws its children only while a <use> draws it.
  const draws =
    parent === root ||
    containers.has(parent.name) ||
    (parent.name === "symbol" && active.has(parent));
  if (!draws) return false;
  const { name } = element;
  if (!isDrawn(name)) return isPrefixedDrawn(name) ? undefined : false;
  if (parent.name === "switch") {
    // Only the first child whose conditions hold is drawn, also when that is
    // one that draws nothing.
    for (const child of parent.children) {
      if (child === element) break;
      if (child.type !== "element") continue;
      if (child.name.includes(":")) {
        if (isPrefixedDrawn(child.name)) return undefined;
        continue;
      }
      const meets = meetsConditions(child);
      if (meets === undefined) return undefined;
      if (!meets) continue;
      // Browsers differ in whether they pass over the others, such as <title>.
      const { name } = child;
      const counts = isDrawn(name) || name === "defs" || name === "symbol";
      return counts ? false : undefined;
    }
  }
  const meets = meetsConditions(element);
  if (meets !== true) return meets;
  return sheets.display ? undefined : !isHidden(element);
}

const isHidden = (element: SvgElement): boolean =>
  readProperty(element, "display")?.text.trim().toLowerCase() === "none";

/** Returns the box of what a `<use>` draws. */
function measureUse(
  use: SvgElement,
  matrix: SvgMatrix,
  context: Context,
): Extent {
  const { root, sheets, active } = context;
  const href = (use.attributes.href ?? use.attributes["xlink:href"])?.trim();
  if (href === undefined || href === "" || href === "#") return null;
  // Another file.
  if (!href.startsWith("#")) return undefined;

  if (context.ids === undefined) {
    context.ids = new Map();
    for (const element of listElements(root)) {
      const { id } = element.attributes;
      if (id !== undefined && !context.ids.has(id))
        context.ids.set(id, element);
    }
  }
  const { ids } = context;
  const id = fragmentIds(href.slice(1)).find((name) => ids.has(name));
  const target = id === undefined ? undefined : ids.get(id);
  // The element may be outside of a root that is only a part of a document.
  if (target === undefined) return root.name === "svg" ? null : undefined;
  if (active.has(target)) return null;

  const x = readPosition(use, "x");
  const y = readPosition(use, "y");
  if (x === undefined || y === undefined) return undefined;
  const outer = multiplyMatrix(matrix, translation({ x, y }));

  if (target.name === "symbol") {
    if (sheets.display || sheets.size || sheets.move) return undefined;
    if (isHidden(target)) return null;
    // Browsers differ in what they support of these.
    const { attributes } = target;
    if (
      ["x", "y", "refX", "refY", "transform"].some(
        (name) => attributes[name] !== undefined,
      ) ||
      /transform|translate|rotate|scale|zoom|offset|(?<![\w-])[xy]\s*:/i.test(
        attributes.style ?? "",
      )
    ) {
      return undefined;
    }
    const viewport = readViewport(target, use);
    return (
      viewport &&
      measureElement(target, multiplyMatrix(outer, viewport), context, true)
    );
  }

  const parent: SvgElement = {
    type: "element",
    name: "g",
    attributes: {},
    children: [target],
  };
  const shown = isShown(parent, target, context);
  if (shown !== true) return shown === undefined ? undefined : null;
  const inner = placeElement(parent, outer, false, target, sheets, use);
  return inner && measureElement(target, inner, context, true);
}

/**
 * Returns the box of an element, given the matrix from it to the root.
 *
 * @param copied - Whether a `<use>` draws it, so its box is not its own.
 */
function measureElement(
  element: SvgElement,
  matrix: SvgMatrix,
  context: Context,
  copied: boolean,
): Extent {
  const { root, sheets, active } = context;
  if (copied && ++context.copies > maxCopies) return undefined;
  if (context.depth >= maxDepth) return undefined;
  const { name } = element;
  let extent: Extent;
  if (shapes.has(name)) {
    extent = sheets.size
      ? undefined
      : measurePath(shapeToPath(element), matrix);
  } else if (name === "image" || name === "foreignObject") {
    extent = sheets.size ? undefined : measureFrame(element, matrix);
  } else if (name === "text") {
    extent = hasText(element) ? undefined : null;
  } else {
    active.add(element);
    context.depth++;
    if (name === "use") {
      extent = sheets.size ? undefined : measureUse(element, matrix, context);
    } else if (containers.has(name) || element === root || copied) {
      extent = measureChildren(element, matrix, context, copied);
    } else {
      extent = null;
    }
    context.depth--;
    active.delete(element);
  }
  if (extent && !copied) context.found?.(element, extent);
  return extent;
}

/** Returns the box around the boxes of the children of an element. */
function measureChildren(
  parent: SvgElement,
  matrix: SvgMatrix,
  context: Context,
  copied: boolean,
): Extent {
  let box: Box | null = null;
  let known = true;
  for (const child of parent.children) {
    if (child.type !== "element") continue;
    const shown = isShown(parent, child, context);
    if (shown === false) continue;
    const inner =
      shown && placeElement(parent, matrix, false, child, context.sheets);
    // The others are measured too, as each may have a box of its own.
    const extent =
      inner === undefined
        ? undefined
        : measureElement(child, inner, context, copied);
    if (extent === undefined) {
      known = false;
    } else if (extent !== null) {
      box =
        box === null
          ? extent
          : {
              left: Math.min(box.left, extent.left),
              top: Math.min(box.top, extent.top),
              right: Math.max(box.right, extent.right),
              bottom: Math.max(box.bottom, extent.bottom),
            };
    }
  }
  return known ? box : undefined;
}

/**
 * Returns the bounds of what an element draws, in the coordinates of a root
 * that contains it: of a shape, or of everything in a group.
 *
 * The bounds are those of the geometry, as `getBBox()` measures it, and tight,
 * also around rotated curves: the stroke, markers and filters are not
 * included, and what a clip path, a mask or the edge of a nested `<svg>` hides
 * is. The root is as for {@link getElementMatrix}; with the element as its own
 * root, the bounds are in the coordinates of the element.
 *
 * Returns `undefined` when the element draws nothing, such as an empty group,
 * and when its bounds cannot be told from the document: its matrix is
 * `undefined`, a size is relative or set in a `<style>`, or it has a text,
 * whose size depends on the font, or a `<use>` of another file. A group with
 * one such element has no bounds.
 *
 * For many elements, use {@link getElementBoundsMap}. Coordinates are not
 * rounded (docs/MODULES.md#element-bounds).
 *
 * @example
 * ```ts
 * // <svg><g transform="scale(2)"><rect x="5" width="10" height="10"/></g></svg>
 * getElementBounds(root, group); // { x: 10, y: 0, width: 20, height: 20 }
 * getElementBounds(rect, rect); // { x: 5, y: 0, width: 10, height: 10 }
 * ```
 */
export function getElementBounds(
  root: SvgElement,
  element: SvgElement,
): SvgBounds | undefined {
  const path = element === root ? [] : findPath(root, element);
  if (path === undefined) return undefined;
  const context = createContext(root);
  let matrix: SvgMatrix | undefined = identity();
  let parent = root;
  for (const next of path) {
    if (isShown(parent, next, context) !== true) return undefined;
    matrix = placeElement(parent, matrix, false, next, context.sheets);
    if (matrix === undefined) return undefined;
    context.active.add(parent);
    context.depth++;
    parent = next;
  }
  const extent = measureElement(element, matrix, context, false);
  return extent ? toBounds(extent) : undefined;
}

/**
 * Returns the bounds of every element under a root, itself included, in one
 * pass: for each, the result of {@link getElementBounds}. An element for which
 * that is `undefined` is not in the map.
 *
 * The map describes the document as it was: it does not follow later changes.
 *
 * @example
 * ```ts
 * // <svg><g transform="scale(2)"><rect x="5" width="10" height="10"/></g></svg>
 * const bounds = getElementBoundsMap(root);
 * bounds.get(rect); // { x: 10, y: 0, width: 20, height: 20 }
 * ```
 */
export function getElementBoundsMap(
  root: SvgElement,
): Map<SvgElement, SvgBounds> {
  const bounds = new Map<SvgElement, SvgBounds>();
  const context = createContext(root);
  context.found = (element, box) => {
    bounds.set(element, toBounds(box));
  };
  measureElement(root, identity(), context, false);
  return bounds;
}
