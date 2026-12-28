import {
  listElements,
  styleTexts,
  type SvgElement,
  type SvgParent,
} from "../ast";
import { parseStyle, readProperty } from "../attributes";
import { hasUnknownReferences } from "../references";
import { splitImportant } from "../shared";

/**
 * Elements whose children are drawn in their own coordinates, through their
 * `transform` only. Any other element, such as `<defs>`, `<symbol>`,
 * `<marker>`, `<pattern>`, `<clipPath>`, `<mask>` or a nested `<svg>`, may
 * draw its children elsewhere or at another scale, so passes that depend on
 * where a path is drawn leave paths inside it alone.
 */
export const containers: ReadonlySet<string> = new Set(["g", "a", "switch"]);

/**
 * CSS properties that move or scale an element besides its `transform`
 * attribute.
 */
export const movingProperties: readonly string[] = [
  "transform",
  "translate",
  "rotate",
  "scale",
  "zoom",
  "offset",
];

/** Animations that move or scale the element they are in. */
export const movingAnimations: ReadonlySet<string> = new Set([
  "animateTransform",
  "animateMotion",
]);

/**
 * Returns the text of every `<style>` in a document or element, lowercase, or
 * `undefined` when something else may change any element: a `<script>`, an
 * event handler, or a style sheet that is imported or linked.
 */
export function styleSheets(parent: SvgParent): string | undefined {
  const elements = listElements(parent);
  if (hasUnknownReferences(parent, elements)) return undefined;
  const text = styleTexts(elements).join("\n").toLowerCase();
  return text.includes("@import") ? undefined : text;
}

/** Whether a text mentions any of some names, such as CSS properties. */
export const mentions = (text: string, names: readonly string[]): boolean =>
  names.some((name) => text.includes(name));

/** Whether an element has an id that an `href` links to. */
export const isLinked = (
  element: SvgElement,
  linked: ReadonlySet<string>,
): boolean =>
  element.attributes.id !== undefined && linked.has(element.attributes.id);

/**
 * Returns the value an element declares for a property, in its `style`
 * attribute or as a presentation attribute, the first winning, or `undefined`
 * when it declares none. Browsers ignore an attribute with `!important`, which
 * only a declaration may have.
 */
export function declaredValue(
  element: SvgElement,
  property: string,
): string | undefined {
  const found = readProperty(element, property);
  if (found === undefined) return undefined;
  const { text, inStyle } = found;
  return !inStyle && splitImportant(text).important ? undefined : text.trim();
}

/** Whether an element's `style` attribute sets a property that moves it. */
export const isStyledToMove = (element: SvgElement): boolean => {
  const { style } = element.attributes;
  if (style === undefined) return false;
  return Object.keys(parseStyle(style)).some((name) =>
    movingProperties.some((moving) => name.startsWith(moving)),
  );
};

/**
 * Returns the value of an inherited property for an element: what the
 * element or its nearest ancestor declares, skipping `inherit`.
 */
export function inheritedValue(
  chain: readonly SvgElement[],
  property: string,
): string | undefined {
  for (let index = chain.length - 1; index >= 0; index--) {
    const element = chain[index];
    if (element === undefined) continue;
    const value = declaredValue(element, property);
    if (value !== undefined && value !== "inherit") return value;
  }
  return undefined;
}

/** Children that draw and change nothing. */
const descriptive: ReadonlySet<string> = new Set(["title", "desc", "metadata"]);

/** Whether a path has a child, such as an animation, that may change it. */
export const isAnimated = (path: SvgElement): boolean =>
  path.children.some(
    (node) => node.type === "element" && !descriptive.has(node.name),
  );

/** Whether a paint, a marker or an effect is missing. */
export const isNone = (value: string | undefined): boolean =>
  value === undefined || value === "none";
