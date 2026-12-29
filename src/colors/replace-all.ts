import {
  getRoot,
  isElement,
  localName,
  type SvgElement,
  type SvgParent,
} from "../ast";
import { readProperty } from "../attributes";
import type { SvgColor } from "./color";
import { normalizeColor } from "./normalize";
import { formatGiven } from "./replace";
import { scanElement } from "./scan";

/** The color properties that elements inherit. */
const inheritedProperties = ["fill", "stroke", "color"] as const;

/** What elements inherit, as it was written; `undefined` for the default. */
type Inherited = Partial<Record<(typeof inheritedProperties)[number], string>>;

/** Elements that are filled black when nothing sets a `fill`. */
const filled: ReadonlySet<string> = new Set([
  "circle",
  "ellipse",
  "path",
  "polygon",
  "polyline",
  "rect",
  "text",
]);

const isTransparent = (color: SvgColor): boolean => {
  const normalized = normalizeColor(color);
  return normalized.type === "hex" && normalized.alpha === 0;
};

/**
 * Replaces every color of a document or element, the element itself included,
 * with one color, and returns how many colors were written.
 *
 * What is not visible stays so: `none` and transparent colors are kept. Other
 * colors are replaced where `extractColors` finds them, in the way of
 * {@link replaceColor}, with their alpha, while `opacity` and the like stay.
 *
 * In a document, shapes without any `fill`, which are black, get the color
 * too: it is written as the `fill` of the root. An element alone does not tell
 * what it inherits, so there only written colors are replaced.
 *
 * The content of a `<mask>` keeps its colors, since they say what the mask
 * hides. Selectors are not matched, so a rule of a `<style>` is changed for
 * every element, also in a mask. A gradient gets the same color at every stop
 * with a `stop-color`.
 *
 * @example
 * ```ts
 * // <svg><path d="M0 0h9v9z"/><path fill="none" stroke="red" d="M0 0h9"/></svg>
 * replaceAllColors(document, "currentColor"); // 2
 * // <svg fill="currentColor"><path d="M0 0h9v9z"/>
 * //   <path fill="none" stroke="currentColor" d="M0 0h9"/></svg>
 * ```
 *
 * @throws {TypeError} If the color is a string that is not a color, or an
 *   `SvgColor` with a value `stringifyColor` cannot write, or if a document
 *   does not have one root element, as in `getRoot`.
 */
export function replaceAllColors(
  parent: SvgParent,
  color: SvgColor | string,
): number {
  const replacement = formatGiven(color);
  const root = parent.type === "document" ? getRoot(parent) : parent;
  const masks: [SvgElement, Inherited][] = [];
  /** The shapes that are black because nothing sets a `fill`. */
  const black: SvgElement[] = [];
  let count = 0;

  const visit = (element: SvgElement, inherited: Inherited): void => {
    const name = localName(element);
    if (name === "mask") {
      masks.push([element, inherited]);
      return;
    }
    // Read before the colors are replaced.
    const own = { ...inherited };
    for (const property of inheritedProperties) {
      const text = readProperty(element, property)?.text;
      if (text !== undefined && text.trim() !== "inherit") own[property] = text;
    }
    if (own.fill === undefined && filled.has(name)) black.push(element);
    scanElement(element, (use) => {
      if (use.color === undefined || isTransparent(use.color)) return undefined;
      count++;
      return replacement;
    });
    for (const child of element.children) {
      if (isElement(child)) visit(child, own);
    }
  };
  visit(root, {});

  const addsFill =
    parent.type === "document" && root.name === "svg" && black.length > 0;
  if (addsFill) {
    root.attributes.fill = replacement;
    count++;
  }
  for (const [mask, inherited] of masks) {
    if (addsFill) inherited.fill ??= "black";
    for (const property of inheritedProperties) {
      const text = inherited[property];
      if (text !== undefined && readProperty(mask, property) === undefined) {
        mask.attributes[property] = text;
      }
    }
  }
  return count;
}
