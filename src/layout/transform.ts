import type { SvgElement } from "../ast";
import { parseStyle } from "../attributes";
import { addExact } from "../shared";
import {
  getTransformMatrix,
  parseTransform,
  stringifyTransform,
  type SvgMatrix,
  type SvgTransformFunction,
} from "../transforms";

/** The elements that browsers draw with their attribute `transform`. */
const transformable: ReadonlySet<string> = new Set([
  "a",
  "circle",
  "clipPath",
  "ellipse",
  "foreignObject",
  "g",
  "image",
  "line",
  "path",
  "polygon",
  "polyline",
  "rect",
  "switch",
  "text",
  "use",
]);

/**
 * Properties that replace the attribute, are applied around it, or move the
 * point it is applied at.
 */
const moving = /^(?:-webkit-)?(?:transform|translate|rotate|scale|zoom|offset)/;

/** Lists with more functions are written as one matrix. */
const maxFunctions = 3;

const doesNothing = (fn: SvgTransformFunction): boolean => {
  const { a, b, c, d, e, f } = getTransformMatrix([fn]);
  return a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0;
};

/** Writes two functions as one, or returns `undefined` if they differ. */
function merge(
  one: SvgTransformFunction,
  two: SvgTransformFunction,
): SvgTransformFunction | undefined {
  if (one.type === "translate" && two.type === "translate") {
    const y = addExact(one.y ?? 0, two.y ?? 0);
    return { type: "translate", x: addExact(one.x, two.x), y };
  }
  if (one.type === "scale" && two.type === "scale") {
    const y = (one.y ?? one.x) * (two.y ?? two.x);
    return { type: "scale", x: one.x * two.x, y };
  }
  if (one.type === "rotate" && two.type === "rotate") {
    const { cx = 0, cy = 0 } = one;
    if (cx !== (two.cx ?? 0) || cy !== (two.cy ?? 0)) return undefined;
    return { ...one, angle: addExact(one.angle, two.angle) };
  }
  return undefined;
}

/**
 * Shortens a list, so that it stays readable but does not grow without end,
 * or returns `undefined` if its numbers get too large.
 */
function shorten(
  functions: readonly SvgTransformFunction[],
): SvgTransformFunction[] | undefined {
  const matrix = getTransformMatrix(functions);
  if (!Object.values(matrix).every(Number.isFinite)) return undefined;
  const list: SvgTransformFunction[] = [];
  for (const next of functions) {
    if (doesNothing(next)) continue;
    const last = list.at(-1);
    const merged = last && merge(last, next);
    if (merged === undefined) {
      list.push(next);
      continue;
    }
    list.pop();
    if (!doesNothing(merged)) list.push(merged);
  }
  return list.length > maxFunctions ? [{ type: "matrix", ...matrix }] : list;
}

/**
 * Moves, scales or turns an element: adds a transform to the one it has.
 *
 * The new transform is in the coordinates around the element and is applied
 * after its own. So `translate(10 0)` moves it by 10 to the right, also when it
 * is turned or scaled already, and `rotate(45 12 12)` turns it around the point
 * 12, 12 of its parent. It is a transform list, or a matrix.
 *
 * The functions stay as they are written, but two translations, scales or
 * rotations in a row become one, and a list of more than three functions
 * becomes a matrix, so the attribute does not grow with each call. It is
 * removed when nothing is left of it.
 *
 * Returns `true` when the element is transformed. Returns `false` when it
 * changed nothing, because the attribute would not do what is asked for: the
 * element does not take it, such as `<svg>`, `<tspan>` or a gradient; the one it
 * has does not parse; there is a `transform-origin`; or its `style` has
 * `transform`, `rotate` or the like. A `<style>` sheet and animations are not
 * taken into account.
 *
 * To write a transform into the coordinates of a path, use `transformPath`.
 *
 * @example
 * ```ts
 * // <rect transform="scale(2)" width="5" height="5"/>
 * transformElement(rect, "translate(10 0)"); // true
 * // <rect transform="translate(10 0) scale(2)" width="5" height="5"/>
 * ```
 *
 * @throws {TypeError} If the new transform is not a valid transform list, or a
 *   number of the matrix is not finite.
 */
export function transformElement(
  element: SvgElement,
  transform: string | SvgMatrix,
): boolean {
  const added =
    typeof transform === "string"
      ? parseTransform(transform)
      : [{ type: "matrix" as const, ...transform }];
  if (added === undefined) {
    throw new TypeError(`Not a valid transform: ${JSON.stringify(transform)}`);
  }
  // Checks the numbers of a matrix, whatever the element is.
  stringifyTransform(added);

  const { attributes } = element;
  const own = parseTransform(attributes.transform ?? "");
  if (
    own === undefined ||
    !transformable.has(element.name) ||
    attributes["transform-origin"] !== undefined ||
    Object.keys(parseStyle(attributes.style ?? "")).some((name) =>
      moving.test(name),
    )
  ) {
    return false;
  }
  const list = shorten([...added, ...own]);
  if (list === undefined) return false;
  if (list.length === 0) delete attributes.transform;
  else attributes.transform = stringifyTransform(list);
  return true;
}
