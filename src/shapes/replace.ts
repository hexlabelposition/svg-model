import { isElement, localName, type SvgElement } from "../ast";
import { removeStyleProperty } from "../attributes";
import { stringifyPath, type SvgPathSegment } from "../paths";
import { shapeToPath } from "./shape-to-path";

/** The attributes that give each shape its outline, which `d` replaces. */
const geometry: ReadonlyMap<string, readonly string[]> = new Map([
  ["rect", ["x", "y", "width", "height", "rx", "ry"]],
  ["circle", ["cx", "cy", "r"]],
  ["ellipse", ["cx", "cy", "rx", "ry"]],
  ["line", ["x1", "y1", "x2", "y2"]],
  ["polyline", ["points"]],
  ["polygon", ["points"]],
]);

/**
 * Turns a shape into the `<path>` that draws it, in place: the element gets
 * the name `path` and the outline of {@link shapeToPath} as `d`, and loses the
 * attributes and `style` properties the outline was in, such as `cx` and `r`.
 * Its other attributes and its children stay.
 *
 * Returns `true` when the element is a `<path>` now, also when it was one
 * before, which is left as it is. Returns `false` when it changed nothing: for
 * an element that is not a shape, for a shape whose outline is not known, such
 * as one with a width of `50%`, and for one that an animation inside of it
 * gives another outline.
 *
 * Only the element is looked at. A rule of a `<style>` for the old name, such
 * as `circle { fill: red }`, no longer applies, nor does an animation elsewhere
 * that links to the element. Markers it inherits are drawn on a `<path>`, but
 * not on a `<rect>`, `<circle>` or `<ellipse>`.
 *
 * @example
 * ```ts
 * // <rect width="10" height="6" fill="red"/>
 * replaceShapeWithPath(rect); // true
 * // <path fill="red" d="M0 0 L10 0 L10 6 L0 6 Z"/>
 * ```
 */
export function replaceShapeWithPath(element: SvgElement): boolean {
  if (element.name === "path") return true;
  const outline = readOutline(element);
  if (outline === undefined) return false;
  const { names, path } = outline;

  element.name = "path";
  for (const name of names) {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete element.attributes[name];
    removeStyleProperty(element, name);
  }
  // It did nothing on the shape, but would win over the attribute on a path.
  removeStyleProperty(element, "d");
  element.attributes.d = stringifyPath(path);
  return true;
}

/**
 * Checks whether {@link replaceShapeWithPath} can turn an element into a
 * `<path>`, without changing it: whether it would return `true`, as it also
 * does for a `<path>`.
 *
 * @example
 * ```ts
 * canReplaceShapeWithPath(createElement("circle", { r: 8 })); // true
 * canReplaceShapeWithPath(createElement("circle", { r: "50%" })); // false
 * canReplaceShapeWithPath(createElement("text")); // false
 * ```
 */
export function canReplaceShapeWithPath(element: SvgElement): boolean {
  return element.name === "path" || readOutline(element) !== undefined;
}

/**
 * The outline of a basic shape and the attributes it is in, or `undefined`
 * when a path cannot replace them.
 */
function readOutline(
  element: SvgElement,
): { names: readonly string[]; path: SvgPathSegment[] } | undefined {
  const names = geometry.get(element.name);
  if (names === undefined || isOutlineAnimated(element, names)) {
    return undefined;
  }
  const path = shapeToPath(element);
  return path && { names, path };
}

/** Whether an animation in a shape changes one of the attributes. */
const isOutlineAnimated = (
  { children }: SvgElement,
  names: readonly string[],
): boolean =>
  children.some(
    (child) =>
      isElement(child) &&
      ["animate", "set"].includes(localName(child)) &&
      names.includes(child.attributes.attributeName?.trim() ?? ""),
  );
