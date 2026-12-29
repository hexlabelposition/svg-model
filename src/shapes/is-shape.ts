import type { SvgChild, SvgElement } from "../ast";

/** The names of the elements that draw an outline. */
const names = [
  "circle",
  "ellipse",
  "line",
  "path",
  "polygon",
  "polyline",
  "rect",
] as const;

/** An element that draws an outline: a basic shape or a `<path>`. */
export type SvgShape = SvgElement & {
  /** The name of the shape. */
  name: (typeof names)[number];
};

/**
 * Checks whether a node is a shape: a `<rect>`, `<circle>`, `<ellipse>`,
 * `<line>`, `<polyline>`, `<polygon>` or `<path>`.
 *
 * Text, images and `<use>` are drawn too, but have no outline of their own.
 * Only the name counts: a shape may still draw nothing, or have an outline that
 * `shapeToPath` cannot tell. A name with a prefix, such as `svg:rect`, is not
 * recognized, as in `shapeToPath`.
 *
 * @example
 * ```ts
 * for (const shape of findAll(document, isShape)) {
 *   shape.attributes.stroke = "red";
 * }
 * ```
 */
export function isShape(node: SvgChild): node is SvgShape {
  return (
    node.type === "element" && (names as readonly string[]).includes(node.name)
  );
}
