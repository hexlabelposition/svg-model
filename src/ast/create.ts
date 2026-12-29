import type { SvgElement, SvgNode } from "./types";

/**
 * Creates an element with attributes and children.
 *
 * Numbers among the attributes are written as strings, as the tree holds them,
 * and a string among the children becomes a text node. Neither needs escaping:
 * `stringify` does it. The attributes and the list of children are copied, but
 * the child nodes are not, so put each node in one place only, or `clone` it.
 *
 * Names are not checked until `stringify` writes them. The root of a file that
 * a browser opens needs `xmlns: "http://www.w3.org/2000/svg"`.
 *
 * @example
 * ```ts
 * const dot = createElement("circle", { r: 8, fill: "red" }, [
 *   createElement("title", {}, ["Dot"]),
 * ]);
 * stringify(dot); // <circle r="8" fill="red"><title>Dot</title></circle>
 *
 * getRoot(document).children.push(dot);
 * ```
 *
 * @throws {TypeError} If a number is not finite.
 */
export function createElement(
  name: string,
  attributes: Readonly<Record<string, string | number>> = {},
  children: readonly (SvgNode | string)[] = [],
): SvgElement {
  return {
    type: "element",
    name,
    attributes: Object.fromEntries(
      Object.entries(attributes).map(([key, value]) => {
        if (typeof value === "number" && !Number.isFinite(value)) {
          throw new TypeError(`Not a finite number: ${key}="${String(value)}"`);
        }
        return [key, String(value)];
      }),
    ),
    children: children.map((child) =>
      typeof child === "string" ? { type: "text", value: child } : child,
    ),
  };
}
