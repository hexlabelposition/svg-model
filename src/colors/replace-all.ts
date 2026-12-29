import {
  getRoot,
  isElement,
  listElements,
  localName,
  type SvgElement,
  type SvgParent,
} from "../ast";
import { readProperty, setStyleProperty } from "../attributes";
import { drawnIds } from "../references";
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
 * A `<mask>` keeps its colors, since they say what it hides, and so does what
 * it is drawn with, such as a gradient or the target of a `<use>`, even if
 * something outside of the mask uses it as well. Selectors are not matched, so
 * a rule of a `<style>` is changed for every element, also in a mask, and what
 * only such a rule refers to is not kept. A gradient gets the same color at every stop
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

  // Everything is read before the first color is replaced.
  const inheritedBy = new Map<SvgElement, Inherited>();
  /** The elements that are black when nothing sets a `fill`. */
  const black: SvgElement[] = [];
  const visit = (element: SvgElement, inherited: Inherited): void => {
    inheritedBy.set(element, inherited);
    const own = { ...inherited };
    for (const property of inheritedProperties) {
      const text = readProperty(element, property)?.text;
      if (text !== undefined && !isInherit(property, text)) {
        own[property] = text;
      }
    }
    if (own.fill === undefined && filled.has(localName(element))) {
      black.push(element);
    }
    for (const child of element.children) {
      if (isElement(child)) visit(child, own);
    }
  };
  visit(root, {});
  const { kept, pinned } = findKept(root, inheritedBy);

  let count = 0;
  for (const element of inheritedBy.keys()) {
    if (kept.has(element)) continue;
    scanElement(element, (use) => {
      if (use.color === undefined || isTransparent(use.color)) return undefined;
      count++;
      return replacement;
    });
  }
  const addsFill =
    parent.type === "document" &&
    localName(root) === "svg" &&
    black.some((element) => !kept.has(element));
  if (addsFill) {
    root.attributes.fill = replacement;
    count++;
  }

  // What the kept elements inherited may have another color now.
  for (const element of pinned) {
    const inherited = inheritedBy.get(element) ?? {};
    for (const property of inheritedProperties) {
      const text =
        inherited[property] ??
        (property === "fill" && addsFill ? "black" : undefined);
      if (text === undefined) continue;
      const own = readProperty(element, property);
      if (own !== undefined && !isInherit(property, own.text)) continue;
      if (own?.inStyle) setStyleProperty(element, property, text);
      else element.attributes[property] = text;
    }
  }
  return count;
}

/** Whether a value of an inherited property means the inherited one. */
const isInherit = (property: string, text: string): boolean =>
  /^\s*(?:inherit|unset)\s*$/i.test(text) ||
  (property === "color" && /^\s*currentcolor\s*$/i.test(text));

/**
 * Elements that inherit from their parents wherever they are used. What a
 * `<use>` draws inherits from the `<use>`.
 */
const inheritsInPlace: ReadonlySet<string> = new Set([
  "mask",
  "linearGradient",
  "radialGradient",
  "pattern",
  "filter",
  "marker",
  "clipPath",
]);

/**
 * Finds the elements that keep their colors: masks, and what they are drawn
 * with, such as a gradient or the target of a `<use>`, with everything inside.
 * Those that are `pinned` have to keep what they inherit, too.
 */
function findKept(
  root: SvgElement,
  inheritedBy: ReadonlyMap<SvgElement, Inherited>,
): { kept: ReadonlySet<SvgElement>; pinned: readonly SvgElement[] } {
  const kept = new Set<SvgElement>();
  const pinned: SvgElement[] = [];
  const byId = new Map<string, SvgElement>();
  for (const element of inheritedBy.keys()) {
    const { id } = element.attributes;
    if (id !== undefined && !byId.has(id)) byId.set(id, element);
  }
  const keepTargets = (element: SvgElement): void => {
    for (const id of drawnIds(element)) {
      const target = byId.get(id);
      // Nothing can be drawn with the root, which it is in itself.
      if (target !== undefined && target !== root) keep(target);
    }
  };
  const keep = (element: SvgElement): void => {
    if (kept.has(element)) return;
    const inner = listElements(element);
    for (const one of inner) kept.add(one);
    if (inheritsInPlace.has(localName(element))) {
      pinned.push(element);
      // It may inherit a gradient.
      const attributes = { ...inheritedBy.get(element) };
      keepTargets({ type: "element", name: "g", attributes, children: [] });
    }
    inner.forEach(keepTargets);
  };
  for (const element of inheritedBy.keys()) {
    if (localName(element) === "mask") keep(element);
  }
  return { kept, pinned };
}
