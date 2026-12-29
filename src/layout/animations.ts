import {
  listElements,
  localName,
  styleTexts,
  type SvgElement,
  type SvgParent,
} from "../ast";
import {
  scanStyle,
  scanStylesheet,
  splitImportant,
  type StyleDeclaration,
} from "../shared";

const animations: ReadonlySet<string> = new Set([
  "animate",
  "animateColor",
  "animateMotion",
  "animateTransform",
  "discard",
  "set",
]);

/** Whether a declaration starts a CSS animation. */
const animates = ({ name, value }: StyleDeclaration): boolean =>
  /^(?:-webkit-)?animation(?:-name)?$/.test(name) &&
  !/^(?:none|initial|unset|revert)$/i.test(splitImportant(value).value.trim());

const isAnimated = (element: SvgElement): boolean =>
  animations.has(localName(element)) ||
  scanStyle(element.attributes.style ?? "").some(animates);

/**
 * Checks whether a document or element, the element itself included, has
 * animations: an element such as `<animate>` or `<set>`, or the CSS property
 * `animation` in a `style` attribute or a `<style>` sheet.
 *
 * Bounds and matrices do not take animations into account, so with one they
 * tell only how the drawing starts. Whether an animation ever runs is not
 * checked, nor whether the selector of a rule matches. A `transition` does not
 * count, as it needs something else to change first. Scripts, style sheets that
 * are linked or imported, and images are not looked into.
 *
 * @example
 * ```ts
 * // <svg><circle r="8"><animate attributeName="r" to="4" dur="1s"/></circle></svg>
 * hasAnimations(document); // true
 * ```
 */
export function hasAnimations(parent: SvgParent): boolean {
  const elements = listElements(parent);
  return (
    elements.some(isAnimated) ||
    styleTexts(elements).some((text) => scanStylesheet(text).some(animates))
  );
}
