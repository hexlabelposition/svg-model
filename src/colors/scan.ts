import { localName, walk, type SvgElement, type SvgParent } from "../ast";
import {
  scanStyle,
  scanStylesheet,
  splitImportant,
  trimWhitespace,
  type StyleDeclaration,
} from "../shared";
import { asciiLowercase, type SvgColor } from "./color";
import { readPaint } from "./paint";

/**
 * A property whose value is a color or a paint: the presentation attributes
 * with the `color` or `paint` value type in SVG 1.1 and SVG 2.
 */
export type SvgColorProperty =
  "color" | "fill" | "flood-color" | "lighting-color" | "stop-color" | "stroke";

/**
 * The color properties, and whether each takes a `<paint>` rather than only a
 * `<color>`. A test checks the list against the spec data, so the colors
 * module pulls no spec data into a bundle (ARCHITECTURE.md#colors).
 */
export const colorProperties: ReadonlyMap<string, boolean> = new Map([
  ["color", false],
  ["fill", true],
  ["flood-color", false],
  ["lighting-color", false],
  ["stop-color", false],
  ["stroke", true],
]);

/**
 * A color or paint written in a document: where it is written and what it
 * is.
 *
 * @example
 * ```ts
 * // <path fill="url(#g) #f00"/>
 * const use: SvgColorUse = {
 *   element: path,
 *   property: "fill",
 *   source: "attribute",
 *   value: "url(#g) #f00",
 *   color: { type: "hex", red: 255, green: 0, blue: 0, alpha: 1 },
 *   url: "#g",
 * };
 * ```
 */
export interface SvgColorUse {
  /**
   * The element it is written on: the element with the attribute or the
   * `style` attribute, the `<style>` element whose rule sets it, or the
   * animation element, such as `<animate>`.
   */
  element: SvgElement;
  /** The property it is the value of, or that the animation changes. */
  property: SvgColorProperty;
  /**
   * `"attribute"` for a presentation attribute such as `fill="red"`,
   * `"style"` for a declaration in the `style` attribute, `"stylesheet"` for
   * a declaration in a `<style>` element, `"animation"` for `from`, `to` or
   * one of the `values` of an animation element.
   */
  source: "attribute" | "style" | "stylesheet" | "animation";
  /**
   * The value as written, trimmed, without `!important`; for the `values` of
   * an animation, one of them.
   */
  value: string;
  /**
   * The color: the value itself, or the fallback color after `url(…)`. Not
   * set for `none`, `context-fill`, `context-stroke`, or `url(…)` without a
   * fallback color.
   */
  color?: SvgColor;
  /** The paint server reference inside `url(…)`, such as `#g`, unquoted. */
  url?: string;
}

/**
 * Returns the text that replaces the color of a use, or `undefined` to leave
 * it as it is. Only called for uses with a color to replace when it returns
 * a text.
 */
type Replace = (use: SvgColorUse) => string | undefined;

/**
 * A change to a text: the range from `start` to `end` is replaced with
 * `text`.
 */
interface Edit {
  start: number;
  end: number;
  text: string;
}

/**
 * Visits every color and paint written in a document or element, the
 * element itself included, in document order, and writes the replacements
 * `replace` returns where each color is written (ARCHITECTURE.md#colors).
 */
export function scanColors(parent: SvgParent, replace: Replace): void {
  if (parent.type === "element") scanElement(parent, replace);
  walk(parent, (node) => {
    if (node.type === "element") scanElement(node, replace);
    return undefined;
  });
}

/** Does what {@link scanColors} does for one element, without its children. */
export function scanElement(element: SvgElement, replace: Replace): void {
  const { attributes } = element;
  const animated = animatedProperty(element);
  for (const [name, text] of Object.entries(attributes)) {
    if (name === "style") {
      attributes.style = scanDeclarations(
        text,
        scanStyle(text),
        element,
        "style",
        replace,
      );
    } else if (colorProperties.has(name)) {
      const property = name as SvgColorProperty;
      const edit = scanValue(text, 0, element, property, "attribute", replace);
      if (edit !== undefined) attributes[name] = applyEdits(text, [edit]);
    } else if (
      animated !== undefined &&
      (name === "from" || name === "to" || name === "values")
    ) {
      const edits: Edit[] = [];
      let start = 0;
      for (const value of name === "values" ? text.split(";") : [text]) {
        const edit = scanValue(
          value,
          start,
          element,
          animated,
          "animation",
          replace,
        );
        if (edit !== undefined) edits.push(edit);
        start += value.length + 1;
      }
      if (edits.length > 0) attributes[name] = applyEdits(text, edits);
    }
  }

  if (localName(element) === "style" && isCss(element)) {
    for (const child of element.children) {
      if (child.type !== "text" && child.type !== "cdata") continue;
      child.value = scanDeclarations(
        child.value,
        scanStylesheet(child.value),
        element,
        "stylesheet",
        replace,
      );
    }
  }
}

/** The elements that animate a color. */
const colorAnimations: ReadonlySet<string> = new Set([
  "animate",
  "animateColor",
  "set",
]);

/**
 * Returns the color property an animation element sets, or `undefined` for
 * another element or property. With `additive="sum"`, the values are added to
 * the color below, so they are not the colors that show.
 */
function animatedProperty(element: SvgElement): SvgColorProperty | undefined {
  const { attributes } = element;
  if (!colorAnimations.has(localName(element))) return undefined;
  if (trimWhitespace(attributes.additive ?? "") === "sum") return undefined;
  const property = trimWhitespace(attributes.attributeName ?? "");
  return colorProperties.has(property)
    ? (property as SvgColorProperty)
    : undefined;
}

/**
 * Visits the color or paint a text is, if it is one, and returns the edit that
 * writes its replacement. `offset` is where the text starts in the whole one.
 */
function scanValue(
  text: string,
  offset: number,
  element: SvgElement,
  property: SvgColorProperty,
  source: SvgColorUse["source"],
  replace: Replace,
): Edit | undefined {
  const found = readPaint(text, colorProperties.get(property) === true);
  if (found === undefined) return undefined;
  const { value, color, url, start, end } = found;
  const replacement = replace({
    element,
    property,
    source,
    value,
    ...(color !== undefined && { color }),
    ...(url !== undefined && { url }),
  });
  if (replacement === undefined || color === undefined) return undefined;
  return { start: offset + start, end: offset + end, text: replacement };
}

/**
 * Visits the colors in the given declarations of a `style` attribute or a
 * style sheet and returns the text with the replacements written.
 */
function scanDeclarations(
  text: string,
  declarations: readonly StyleDeclaration[],
  element: SvgElement,
  source: "style" | "stylesheet",
  replace: Replace,
): string {
  const edits: Edit[] = [];
  for (const { name, value, valueStart } of declarations) {
    if (!colorProperties.has(name)) continue;
    const edit = scanValue(
      // Without `!important`, the value still starts at `valueStart`.
      splitImportant(value).value,
      valueStart,
      element,
      name as SvgColorProperty,
      source,
      replace,
    );
    if (edit !== undefined) edits.push(edit);
  }
  return applyEdits(text, edits);
}

/**
 * Whether a `<style>` element holds CSS: its `type` is missing, empty or
 * `text/css`.
 */
function isCss(element: SvgElement): boolean {
  const type = element.attributes.type;
  if (type === undefined) return true;
  const lower = asciiLowercase(trimWhitespace(type));
  return lower === "" || lower === "text/css";
}

/**
 * Applies edits that do not overlap and are sorted by position.
 */
function applyEdits(text: string, edits: readonly Edit[]): string {
  let result = text;
  // From the end, so earlier positions stay valid.
  for (const { start, end, text: replacement } of [...edits].reverse()) {
    result = result.slice(0, start) + replacement + result.slice(end);
  }
  return result;
}
