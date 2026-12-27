import { findAll, isElement, type SvgElement } from "../ast";
import {
  getPreserveAspectRatio,
  getStyleProperty,
  getViewBox,
  parseStyle,
} from "../attributes";
import type { SvgBounds } from "../geometry";
import { addExact, splitImportant } from "../shared";
import { readPosition, readSize, toUserUnits } from "../shapes";
import {
  getTransformMatrix,
  multiplyMatrix,
  parseTransform,
  type SvgMatrix,
  type SvgPoint,
} from "../transforms";
import {
  isTransformProperty,
  readCssTransform,
  type CssTransform,
} from "./css-transform";

/**
 * Elements that are not drawn where they are written, but where something
 * refers to them, if at all. So nothing in them has a place in the root.
 */
const unplaced: ReadonlySet<string> = new Set([
  "clipPath",
  "defs",
  "filter",
  "linearGradient",
  "marker",
  "mask",
  "pattern",
  "radialGradient",
  "symbol",
]);

/**
 * CSS properties that move an element in a way that is not read here. With
 * `none`, they do nothing.
 */
const movingProperty = /^(?:zoom|offset(?:-.*)?|-webkit-transform.*)$/;

/** What the `<style>` sheets under a root may change. */
export interface Sheets {
  /** They may move any element. */
  move: boolean;
  /** They may place or size any shape or nested `<svg>`. */
  size: boolean;
  /** They may hide or show any element. */
  display: boolean;
  /** They may fill any shape. */
  fill: boolean;
  /** They may stroke any shape or make it invisible. */
  stroke: boolean;
}

/**
 * Reads what the style sheets under a root may change, without matching their
 * selectors.
 */
export function readSheets(root: SvgElement): Sheets {
  const sheets = {
    move: false,
    size: false,
    display: false,
    fill: false,
    stroke: false,
  };
  for (const element of findAll(root, isElement)) {
    if (element.name !== "style") continue;
    const text = element.children
      .map((node) => ("value" in node ? node.value : ""))
      .join("")
      .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, " ");
    // An imported sheet may set anything.
    const imports = /@import/i.test(text);
    sheets.move ||=
      imports ||
      /(?<![\w-])(?:-webkit-)?(?:transform|transform-origin|transform-box|translate|rotate|scale|zoom|offset(?:-[a-z]+)?)\s*:/i.test(
        text,
      );
    sheets.size ||=
      imports ||
      /(?<![\w-])(?:x|y|width|height|cx|cy|r|rx|ry|d)\s*:/i.test(text);
    sheets.display ||= imports || /(?<![\w-])display\s*:/i.test(text);
    sheets.fill ||= imports || /(?<![\w-])fill\s*:/i.test(text);
    sheets.stroke ||=
      imports ||
      /(?<![\w-])(?:stroke(?:-(?:width|linecap|linejoin|miterlimit|dasharray))?|visibility|vector-effect)\s*:/i.test(
        text,
      );
  }
  return sheets;
}

export const identity = (): SvgMatrix => ({
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  e: 0,
  f: 0,
});

export const translation = ({ x, y }: SvgPoint): SvgMatrix => ({
  ...identity(),
  e: x,
  f: y,
});

/**
 * Returns the value an element sets for a property, in `style` or, after it,
 * as an attribute.
 */
export function readProperty(
  element: SvgElement,
  name: string,
): { text: string; inStyle: boolean } | undefined {
  const declared = getStyleProperty(element, name);
  if (declared !== undefined) {
    return { text: splitImportant(declared).value.trim(), inStyle: true };
  }
  const text = element.attributes[name];
  return text === undefined ? undefined : { text, inStyle: false };
}

export const isHidden = (element: SvgElement): boolean =>
  readProperty(element, "display")?.text.trim().toLowerCase() === "none";

/**
 * Returns the bounds of the geometry of an element in its own coordinates, its
 * fill box, or `undefined` when they cannot be told.
 */
export type FillBox = (element: SvgElement) => SvgBounds | undefined;

/** The percentages the keywords of `transform-origin` stand for, by axis. */
const horizontal: Readonly<Record<string, string>> = {
  left: "0%",
  center: "50%",
  right: "100%",
};
const vertical: Readonly<Record<string, string>> = {
  top: "0%",
  center: "50%",
  bottom: "100%",
};

const replaceKeyword = (
  keywords: Readonly<Record<string, string>>,
  text: string,
): string => (Object.hasOwn(keywords, text) ? keywords[text] : text) ?? text;

/**
 * Splits a `transform-origin` into its position on both axes, with keywords as
 * percentages, or returns `undefined` when it is not valid.
 */
function splitOrigin(text: string): [string, string] | undefined {
  const parts = text.trim().toLowerCase().split(/\s+/);
  let [first = "", second = "center"] = parts;
  // The third one is a depth.
  const depth = parts[2] ?? "0";
  if (parts.length > 3 || toUserUnits(depth, false) === undefined) {
    return undefined;
  }
  // `top` alone and `top left`: two keywords may be in any order.
  if (
    Object.hasOwn(vertical, first) &&
    (Object.hasOwn(horizontal, second) || parts.length === 1)
  ) {
    [first, second] = [second, first];
  }
  return [replaceKeyword(horizontal, first), replaceKeyword(vertical, second)];
}

/**
 * Returns the point the transform of an element is applied around, or
 * `undefined` when it depends on the size of the viewport. `box` is what the
 * origin is relative to, if known.
 */
function readOrigin(
  element: SvgElement,
  box: SvgBounds | undefined,
): SvgPoint | undefined {
  const { x: left, y: top, width, height } = box ?? { x: 0, y: 0 };
  const origin = readProperty(element, "transform-origin");
  if (origin === undefined) return { x: left, y: top };
  const parts = splitOrigin(origin.text);
  if (parts === undefined) return undefined;
  const x = toUserUnits(parts[0], origin.inStyle, width);
  const y = toUserUnits(parts[1], origin.inStyle, height);
  if (x === undefined || y === undefined) return undefined;
  return { x: addExact(left, x), y: addExact(top, y) };
}

/**
 * Returns the matrix of the transform of an element around its origin, or
 * `undefined` when it does not parse or CSS sets it to what cannot be told.
 */
function readTransform(
  element: SvgElement,
  fillBox: FillBox,
): SvgMatrix | undefined {
  const { style, transform } = element.attributes;
  let text = transform;
  const css: CssTransform = {};
  if (style !== undefined) {
    for (const [name, value] of Object.entries(parseStyle(style))) {
      const isRead = isTransformProperty(name);
      if (!isRead && !movingProperty.test(name)) continue;
      const declared = splitImportant(value).value.trim();
      // It wins over the attribute.
      if (name === "transform") text = undefined;
      if (declared.toLowerCase() === "none") continue;
      if (!isRead) return undefined;
      css[name] = declared;
    }
  }
  const functions = parseTransform(text ?? "");
  if (functions === undefined) return undefined;
  const attribute = getTransformMatrix(functions);
  if (functions.length === 0 && Object.keys(css).length === 0) return attribute;

  let box: SvgBounds | undefined;
  const reference = readProperty(element, "transform-box");
  if (reference !== undefined && !/^\s*view-box\s*$/i.test(reference.text)) {
    // Only CSS sets it. Browsers differ in the box of a nested <svg>.
    const isKnown =
      reference.inStyle &&
      reference.text.toLowerCase() === "fill-box" &&
      element.name !== "svg";
    box = isKnown ? fillBox(element) : undefined;
    if (box === undefined) return undefined;
  }
  const matrix = readCssTransform(css, attribute, box);
  if (matrix === undefined) return undefined;
  const origin = readOrigin(element, box);
  if (origin === undefined) return undefined;
  if (origin.x === 0 && origin.y === 0) return matrix;
  return multiplyMatrix(
    multiplyMatrix(translation(origin), matrix),
    translation({ x: -origin.x, y: -origin.y }),
  );
}

/**
 * Returns the matrix from the content of a nested `<svg>` to its parent, or
 * `undefined` when it depends on the viewport or nothing is drawn.
 *
 * A `<use>` that draws an `<svg>` or a `<symbol>` sets its size over its own.
 */
export function readViewport(
  svg: SvgElement,
  use?: SvgElement,
): SvgMatrix | undefined {
  const x = readPosition(svg, "x");
  const y = readPosition(svg, "y");
  if (x === undefined || y === undefined) return undefined;
  if (svg.attributes.viewBox === undefined) return translation({ x, y });

  const box = getViewBox(svg);
  const readSide = (name: "width" | "height") => {
    const side = use === undefined ? "auto" : readSize(use, name);
    return side === "auto" ? readSize(svg, name) : side;
  };
  const width = readSide("width");
  const height = readSide("height");
  if (
    box === undefined ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    !(width > 0 && height > 0 && box.width > 0 && box.height > 0)
  ) {
    return undefined;
  }
  const ratio =
    svg.attributes.preserveAspectRatio === undefined
      ? { align: "xMidYMid", meetOrSlice: "meet" }
      : getPreserveAspectRatio(svg);
  if (ratio === undefined) return undefined;

  let a = width / box.width;
  let d = height / box.height;
  let left = 0;
  let top = 0;
  if (ratio.align !== "none") {
    a = d = ratio.meetOrSlice === "meet" ? Math.min(a, d) : Math.max(a, d);
    // The share of the free space before the box: `xMidYMax` is 0.5 and 1.
    const share = (axis: string): number =>
      ratio.align.includes(`${axis}Min`)
        ? 0
        : ratio.align.includes(`${axis}Mid`)
          ? 0.5
          : 1;
    left = share("x") * (width - box.width * a);
    top = share("Y") * (height - box.height * d);
  }
  return {
    a,
    b: 0,
    c: 0,
    d,
    e: x + left - box.x * a,
    f: y + top - box.y * d,
  };
}

/**
 * Returns the matrix from an element to the root, given that of its parent,
 * or `undefined` when it cannot be known, and then neither can those of the
 * elements inside. `use` is the `<use>` that draws the element, if any.
 */
export function placeElement(
  parent: SvgElement,
  outer: SvgMatrix,
  inText: boolean,
  element: SvgElement,
  sheets: Sheets,
  fillBox: FillBox,
  use?: SvgElement,
): SvgMatrix | undefined {
  const { name } = element;
  if (
    unplaced.has(name) ||
    // HTML is laid out by CSS.
    parent.name === "foreignObject" ||
    // `svg:g` is a group and `sodipodi:guide` is not; which is which depends
    // on the namespaces.
    name.includes(":")
  ) {
    return undefined;
  }
  // The parts of a text have no transform of their own.
  if (inText) return { ...outer };
  if (sheets.move) return undefined;

  const transform = readTransform(element, fillBox);
  if (transform === undefined) return undefined;
  let matrix = multiplyMatrix(outer, transform);
  if (name === "svg") {
    const viewport = sheets.size ? undefined : readViewport(element, use);
    if (viewport === undefined) return undefined;
    matrix = multiplyMatrix(matrix, viewport);
  }
  return Object.values(matrix).every(Number.isFinite) ? matrix : undefined;
}

/**
 * Finds the elements from a child of the root down to an element, or returns
 * `undefined` when the root does not contain it.
 */
export function findPath(
  root: SvgElement,
  element: SvgElement,
): SvgElement[] | undefined {
  for (const child of root.children) {
    if (child.type !== "element") continue;
    if (child === element) return [child];
    const path = findPath(child, element);
    if (path !== undefined) {
      path.unshift(child);
      return path;
    }
  }
  return undefined;
}
