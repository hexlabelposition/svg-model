import { listElements, type SvgElement } from "../ast";
import {
  getPathBounds,
  transformPath,
  type Edges,
  type SvgBounds,
} from "../geometry";
import type { SvgPathSegment } from "../paths";
import { fragmentIds } from "../references";
import { addExact } from "../shared";
import { readPosition, readSize, shapeToPath } from "../shapes";
import { multiplyMatrix, type SvgMatrix } from "../transforms";
import {
  findPath,
  identity,
  isHidden,
  placeElement,
  readSheets,
  readViewport,
  translation,
  type FillBox,
  type Sheets,
} from "./place";
import {
  hasOwnText,
  initialPaint,
  measurePaint,
  measureTextStroke,
  readPaint,
  type Paint,
} from "./paint";

/** Options of {@link getElementBounds} and {@link getElementBoundsMap}. */
export interface ElementBoundsOptions {
  /**
   * Measure what is painted instead of the geometry: with the stroke, and
   * without shapes that have neither a fill nor a stroke, or are hidden by
   * `visibility`. The default is `false`.
   */
  painted?: boolean;
  /**
   * Returns the box of a `<text>` in its own coordinates, as `getBBox()` of
   * its node on a page gives it, or `undefined` when it is not known. Called
   * for each text that is not empty, but not for one that a `<use>` draws,
   * which may have another font there. Without this function, a text makes the
   * bounds `undefined`.
   */
  measureText?: (text: SvgElement) => SvgBounds | undefined;
}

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

/** How many levels a fill box counts as, since it takes more of the stack. */
const fillBoxDepth = 4;

/**
 * The box of what an element draws, `null` when it draws nothing, and
 * `undefined` when that cannot be told.
 */
type Extent = Edges | null | undefined;

/**
 * What measures paint, `undefined` for the geometry. It is passed on, so that a
 * bundle with only the matrices does not contain it.
 */
interface Painter {
  measurePaint: typeof measurePaint;
  measureTextStroke: typeof measureTextStroke;
  readPaint: typeof readPaint;
}

/** What one call knows about the document. */
interface Context {
  root: SvgElement;
  /** Measures only what is painted, with the stroke. */
  painter: Painter | undefined;
  measureText: ElementBoundsOptions["measureText"] | undefined;
  sheets: Sheets;
  /** The elements by id, the first one with it; made for the first `<use>`. */
  ids?: Map<string, SvgElement>;
  /** The elements being measured, to find a `<use>` that draws itself. */
  active: Set<SvgElement>;
  depth: number;
  /** How many elements were measured in a `<use>`. */
  copies: number;
  /** Takes the box of each element that is not drawn by a `<use>`. */
  found?: ((element: SvgElement, box: Edges) => void) | undefined;
  /** The fill boxes that were measured, and those in a `<use>`. */
  boxes: Map<SvgElement, SvgBounds | undefined>;
  copiedBoxes: Map<SvgElement, SvgBounds | undefined>;
}

const createContext = (
  root: SvgElement,
  sheets: Sheets,
  painter?: Painter,
  measureText?: ElementBoundsOptions["measureText"],
): Context => ({
  root,
  painter,
  measureText,
  sheets,
  active: new Set(),
  depth: 0,
  copies: 0,
  boxes: new Map(),
  copiedBoxes: new Map(),
});

const readOptions = (
  root: SvgElement,
  { painted = false, measureText }: ElementBoundsOptions,
): Context =>
  createContext(
    root,
    readSheets(root),
    painted ? { measurePaint, measureTextStroke, readPaint } : undefined,
    measureText,
  );

const toBounds = ({ left, top, right, bottom }: Edges): SvgBounds => ({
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

/** Returns the box around a rectangle drawn through a matrix. */
function measureBox(
  { x, y, width, height }: SvgBounds,
  matrix: SvgMatrix,
): Extent {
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
  return measureBox({ x, y, width, height }, matrix);
}

const hasText = (element: SvgElement): boolean =>
  hasOwnText(element) ||
  element.children.some((node) => node.type === "element" && hasText(node));

/** Returns the box of a `<text>`, as the caller measured it. */
function measureTextBox(
  element: SvgElement,
  matrix: SvgMatrix,
  { painter, measureText, sheets }: Context,
  copied: boolean,
  paint: Paint,
): Extent {
  if (!hasText(element)) return null;
  // In a <use>, it may inherit another font than where it was measured.
  if (measureText === undefined || copied) return undefined;
  let margin = 0;
  if (painter) {
    const stroke = painter.measureTextStroke(element, paint, sheets);
    if (stroke === undefined || stroke === null) return stroke;
    if (matrix.a * matrix.d === matrix.b * matrix.c) return null;
    margin = stroke;
  }
  const box = measureText(element);
  if (box === undefined) return undefined;
  const { x, y, width, height } = box;
  // getBBox() gives zeros for a node that is not rendered.
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  ) {
    return undefined;
  }
  return measureBox(
    {
      x: addExact(x, -margin),
      y: addExact(y, -margin),
      width: addExact(width, 2 * margin),
      height: addExact(height, 2 * margin),
    },
    matrix,
  );
}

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

/** Returns the box of what a `<use>` draws. */
function measureUse(
  use: SvgElement,
  matrix: SvgMatrix,
  context: Context,
  paint: Paint,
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
      measureElement(
        target,
        multiplyMatrix(outer, viewport),
        context,
        true,
        paint,
      )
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
  const fillBox: FillBox = (element) => measureFillBox(element, context, true);
  const inner = placeElement(
    parent,
    outer,
    false,
    target,
    sheets,
    fillBox,
    use,
  );
  return inner && measureElement(target, inner, context, true, paint);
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
  inherited: Paint,
): Extent {
  const { root, painter, sheets, active } = context;
  const paint = painter ? painter.readPaint(element, inherited) : inherited;
  if (copied && ++context.copies > maxCopies) return undefined;
  if (context.depth >= maxDepth) return undefined;
  const { name } = element;
  let extent: Extent;
  if (shapes.has(name)) {
    if (sheets.size) {
      extent = undefined;
    } else if (painter) {
      extent = painter.measurePaint(element, matrix, paint, sheets);
    } else {
      extent = measurePath(shapeToPath(element), matrix);
    }
  } else if (name === "image" || name === "foreignObject") {
    extent = sheets.size ? undefined : measureFrame(element, matrix);
    if (extent && painter && paint.visible !== true) {
      extent = paint.visible === false ? null : undefined;
    }
    if (extent && painter && sheets.stroke) extent = undefined;
  } else if (name === "text") {
    extent = measureTextBox(element, matrix, context, copied, paint);
  } else {
    active.add(element);
    context.depth++;
    if (name === "use") {
      extent = sheets.size
        ? undefined
        : measureUse(element, matrix, context, paint);
    } else if (containers.has(name) || element === root || copied) {
      extent = measureChildren(element, matrix, context, copied, paint);
    } else {
      extent = null;
    }
    context.depth--;
    active.delete(element);
  }
  if (extent && !copied) context.found?.(element, extent);
  return extent;
}

/**
 * Returns the bounds of the geometry of an element in its own coordinates.
 * They are kept, as those of nested elements need each other.
 */
function measureFillBox(
  element: SvgElement,
  context: Context,
  copied: boolean,
): SvgBounds | undefined {
  const boxes = copied ? context.copiedBoxes : context.boxes;
  if (boxes.has(element)) return boxes.get(element);
  const { painter, found } = context;
  context.painter = context.found = undefined;
  context.depth += fillBoxDepth;
  const extent = measureElement(
    element,
    identity(),
    context,
    copied,
    initialPaint,
  );
  context.depth -= fillBoxDepth;
  context.painter = painter;
  context.found = found;
  const box = extent ? toBounds(extent) : undefined;
  boxes.set(element, box);
  return box;
}

/** Returns what gives the fill boxes of the elements under a root. */
export function createFillBox(root: SvgElement, sheets: Sheets): FillBox {
  const context = createContext(root, sheets);
  return (element) => measureFillBox(element, context, false);
}

/** Returns the box around the boxes of the children of an element. */
function measureChildren(
  parent: SvgElement,
  matrix: SvgMatrix,
  context: Context,
  copied: boolean,
  paint: Paint,
): Extent {
  let box: Edges | null = null;
  let known = true;
  const fillBox: FillBox = (element) =>
    measureFillBox(element, context, copied);
  for (const child of parent.children) {
    if (child.type !== "element") continue;
    const shown = isShown(parent, child, context);
    if (shown === false) continue;
    const inner =
      shown &&
      placeElement(parent, matrix, false, child, context.sheets, fillBox);
    // The others are measured too, as each may have a box of its own.
    const extent =
      inner === undefined
        ? undefined
        : measureElement(child, inner, context, copied, paint);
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
 * On a page, `measureText` can give the box of a text. The bounds then have
 * the box around it, which is larger than the letters when it is rotated.
 *
 * With `painted`, the bounds are those of what is painted: with the stroke,
 * its joins and caps, and without invisible shapes, such as the empty square
 * behind many icons. A stroke set in a `<style>` makes them `undefined`. What
 * the ancestors of the root set is not known, only what is in it.
 *
 * For many elements, use {@link getElementBoundsMap}. Coordinates are not
 * rounded (ARCHITECTURE.md#element-bounds).
 *
 * @example
 * ```ts
 * // <svg><g transform="scale(2)"><rect x="5" width="10" height="10"/></g></svg>
 * getElementBounds(root, group); // { x: 10, y: 0, width: 20, height: 20 }
 * getElementBounds(rect, rect); // { x: 5, y: 0, width: 10, height: 10 }
 *
 * // <line x1="2" y1="5" x2="8" y2="5" stroke="red" stroke-width="2"/>
 * getElementBounds(root, line); // { x: 2, y: 5, width: 6, height: 0 }
 * getElementBounds(root, line, { painted: true });
 * // { x: 2, y: 4, width: 6, height: 2 }
 *
 * // With `nodes`, a Map from the elements to their nodes on the page:
 * getElementBounds(root, group, {
 *   measureText: (text) => nodes.get(text)?.getBBox(),
 * });
 * ```
 */
export function getElementBounds(
  root: SvgElement,
  element: SvgElement,
  options: ElementBoundsOptions = {},
): SvgBounds | undefined {
  const path = element === root ? [] : findPath(root, element);
  if (path === undefined) return undefined;
  const context = readOptions(root, options);
  const fillBox: FillBox = (inner) => measureFillBox(inner, context, false);
  let paint = initialPaint;
  let matrix: SvgMatrix | undefined = identity();
  let parent = root;
  for (const next of path) {
    if (isShown(parent, next, context) !== true) return undefined;
    matrix = placeElement(parent, matrix, false, next, context.sheets, fillBox);
    if (matrix === undefined) return undefined;
    if (context.painter) paint = readPaint(parent, paint);
    context.active.add(parent);
    context.depth++;
    parent = next;
  }
  const extent = measureElement(element, matrix, context, false, paint);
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
  options: ElementBoundsOptions = {},
): Map<SvgElement, SvgBounds> {
  const bounds = new Map<SvgElement, SvgBounds>();
  const context = readOptions(root, options);
  context.found = (element, box) => {
    bounds.set(element, toBounds(box));
  };
  measureElement(root, identity(), context, false, initialPaint);
  return bounds;
}
