import type { SvgElement, SvgParent } from "../ast";
import { parseNumber, parseStyle, removeStyleProperty } from "../attributes";
import { findIdReferences, listElements } from "../references";
import { styleSheets } from "./tree";

/** How the values of a property are compared. */
type Kind = "color" | "number" | "length" | "keyword";

/**
 * Inherited properties, with their initial value and the other keywords that
 * are known to be valid. A value that is not known is never compared, since a
 * browser may ignore it.
 */
const inherited: ReadonlyMap<
  string,
  readonly [initial: string, kind: Kind, ...keywords: string[]]
> = new Map([
  ["fill", ["#000", "color", "none"]],
  ["fill-opacity", ["1", "number"]],
  ["fill-rule", ["nonzero", "keyword", "evenodd"]],
  ["stroke", ["none", "color", "none"]],
  ["stroke-width", ["1", "length"]],
  ["stroke-opacity", ["1", "number"]],
  ["stroke-linecap", ["butt", "keyword", "round", "square"]],
  ["stroke-linejoin", ["miter", "keyword", "round", "bevel"]],
  ["stroke-miterlimit", ["4", "number"]],
  ["stroke-dasharray", ["none", "keyword"]],
  ["stroke-dashoffset", ["0", "length"]],
  ["clip-rule", ["nonzero", "keyword", "evenodd"]],
  ["visibility", ["visible", "keyword", "hidden", "collapse"]],
  ["paint-order", ["normal", "keyword"]],
  ["marker-start", ["none", "keyword"]],
  ["marker-mid", ["none", "keyword"]],
  ["marker-end", ["none", "keyword"]],
  ["pointer-events", ["auto", "keyword"]],
  ["color-interpolation", ["srgb", "keyword", "linearrgb"]],
  ["color-interpolation-filters", ["linearrgb", "keyword", "srgb"]],
  ["color-rendering", ["auto", "keyword"]],
  ["image-rendering", ["auto", "keyword"]],
  ["shape-rendering", ["auto", "keyword"]],
  ["text-rendering", ["auto", "keyword"]],
  ["text-anchor", ["start", "keyword", "middle", "end"]],
  ["dominant-baseline", ["auto", "keyword"]],
  ["direction", ["ltr", "keyword", "rtl"]],
  ["writing-mode", ["lr-tb", "keyword"]],
  ["letter-spacing", ["normal", "keyword"]],
  ["word-spacing", ["normal", "keyword"]],
  ["font-style", ["normal", "keyword", "italic"]],
  ["font-variant", ["normal", "keyword"]],
  ["font-weight", ["normal", "keyword", "bold"]],
  ["font-stretch", ["normal", "keyword"]],
]);

/** Properties that are not inherited, with their initial value. */
const single: ReadonlyMap<string, readonly [initial: string, kind: Kind]> =
  new Map([
    ["opacity", ["1", "number"]],
    ["display", ["inline", "keyword"]],
    ["overflow", ["visible", "keyword"]],
    ["clip-path", ["none", "keyword"]],
    ["mask", ["none", "keyword"]],
    ["filter", ["none", "keyword"]],
    ["mix-blend-mode", ["normal", "keyword"]],
    ["isolation", ["auto", "keyword"]],
    ["vector-effect", ["none", "keyword"]],
    ["stop-color", ["#000", "color"]],
    ["stop-opacity", ["1", "number"]],
    ["flood-color", ["#000", "color"]],
    ["flood-opacity", ["1", "number"]],
    ["lighting-color", ["#fff", "color"]],
    ["text-decoration", ["none", "keyword"]],
    ["baseline-shift", ["baseline", "keyword"]],
  ]);

/** Properties of old drafts that no browser reads. */
const obsolete: ReadonlySet<string> = new Set([
  "enable-background",
  "solid-color",
  "solid-opacity",
]);

const shapes: ReadonlySet<string> = new Set([
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
]);

/**
 * Elements whose `display` and `overflow` browsers do not set themselves, as
 * they do for `<svg>` or `<marker>`.
 */
const plain: ReadonlySet<string> = new Set([
  "g",
  "a",
  "use",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
]);

/** What only a stroke uses. */
const strokeDetails = [
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
] as const;

const markers = ["marker-start", "marker-mid", "marker-end"] as const;

/** Attributes that are not properties, with their default value. */
const defaults: ReadonlyMap<string, Readonly<Record<string, string>>> = new Map(
  [
    ["svg", { x: "0", y: "0", preserveAspectRatio: "xMidYMid meet" }],
    ["symbol", { preserveAspectRatio: "xMidYMid meet" }],
    ["image", { x: "0", y: "0", preserveAspectRatio: "xMidYMid meet" }],
    ["use", { x: "0", y: "0" }],
    ["rect", { x: "0", y: "0" }],
    ["circle", { cx: "0", cy: "0" }],
    ["ellipse", { cx: "0", cy: "0" }],
    ["line", { x1: "0", y1: "0", x2: "0", y2: "0" }],
    ["clipPath", { clipPathUnits: "userSpaceOnUse" }],
    [
      "mask",
      { maskUnits: "objectBoundingBox", maskContentUnits: "userSpaceOnUse" },
    ],
    [
      "filter",
      { filterUnits: "objectBoundingBox", primitiveUnits: "userSpaceOnUse" },
    ],
  ],
);

/** Drawn with what they inherit where they stand, whoever refers to them. */
const placed: ReadonlySet<string> = new Set([
  "clipPath",
  "mask",
  "pattern",
  "marker",
  "filter",
  "linearGradient",
  "radialGradient",
]);

/**
 * Elements that are left as they are, with what is in them: `fill` means
 * something else on an animation, and `font-style` on a `<font-face>`.
 */
const isForeign = (name: string): boolean =>
  name.startsWith("animate") ||
  name === "set" ||
  name === "font-face" ||
  name === "foreignObject" ||
  name === "metadata";

const black: ReadonlySet<string> = new Set([
  "black",
  "#000",
  "#000000",
  "rgb(0,0,0)",
]);

/**
 * Returns a value in one spelling for all that mean the same, or `undefined`
 * for one that is not known to be valid.
 */
function normalize(
  text: string,
  initial: string,
  kind: Kind,
  keywords: readonly string[] = [],
): string | undefined {
  const value = text.trim().toLowerCase();
  if (value === initial || keywords.includes(value)) return value;
  if (kind === "color") {
    if (black.has(value.replace(/\s+/g, ""))) return "#000";
    if (value === "white" || value === "#ffffff") return "#fff";
    return /^#(?:[\da-f]{3}|[\da-f]{6})$/.test(value) ? value : undefined;
  }
  if (kind === "number" || kind === "length") {
    const number = parseNumber(
      kind === "length" ? value.replace(/px$/, "") : value,
    );
    // Most of them do not take a negative number.
    return number !== undefined && number >= 0 ? String(number) : undefined;
  }
  return undefined;
}

/** The values of inherited properties, `undefined` for one not known. */
type Values = ReadonlyMap<string, string | undefined>;

/** What is known about the document. */
interface Context {
  /** Attributes and properties that an animation sets. */
  animated: ReadonlySet<string>;
  /** Whether an animation or a style sheet may set a property. */
  isSet: (name: string) => boolean;
  /** The ids something refers to. */
  referenced: ReadonlySet<string>;
  /** Whether `xml:space` may change a text. */
  hasText: boolean;
}

/** What the ancestors of an element say about it. */
interface Scope {
  values: Values;
  /** It may be drawn again, by a `<use>`. */
  reused: boolean;
  /** Its shapes clip. */
  clips: boolean;
}

/** Reads the document, or returns `undefined` if nothing can be told. */
function readContext(parent: SvgParent): Context | undefined {
  const references = findIdReferences(parent);
  if (references === undefined) return undefined;
  const elements = listElements(parent);
  const [root] = elements;
  if (root === undefined) return undefined;
  const css = styleSheets(root);
  // An attribute selector, or an escape that may hide a name.
  if (css === undefined || /[[\\]/.test(css)) return undefined;
  if (/(?<![\w-])all\s*:/.test(css)) return undefined;
  const animated = new Set(
    elements.map(({ attributes }) => attributes.attributeName ?? ""),
  );
  return {
    animated,
    isSet: (name) => {
      if (animated.has(name) || css.includes(name)) return true;
      const shorthand = /^(?:marker|font|mask|text-decoration)(?=-)/.exec(name);
      return (
        shorthand !== null &&
        (animated.has(shorthand[0]) || css.includes(shorthand[0]))
      );
    },
    referenced: new Set(references.flatMap(({ ids }) => ids)),
    hasText: elements.some(({ name }) =>
      /(?:^|:)(?:text|foreignObject)$/.test(name),
    ),
  };
}

const unknownValues: Values = new Map();

/** Removes an attribute, and keeps the order of the others. */
function removeAttribute(element: SvgElement, name: string): void {
  if (!Object.hasOwn(element.attributes, name)) return;
  element.attributes = Object.fromEntries(
    Object.entries(element.attributes).filter(([key]) => key !== name),
  );
}

/** Removes a property from `style`, with a `;` that is left at the end. */
function dropDeclaration(element: SvgElement, name: string): void {
  const { style } = element.attributes;
  removeStyleProperty(element, name);
  const rest = element.attributes.style;
  if (rest !== undefined && rest !== style) {
    element.attributes.style = rest.replace(/(?<!\\);\s*$/, "");
  }
}

/** Removes a property from an element, wherever it is set. */
function drop(element: SvgElement, name: string): void {
  dropDeclaration(element, name);
  removeAttribute(element, name);
}

/**
 * Removes the properties of an element that change nothing, and returns the
 * values its children inherit.
 */
function cleanProperties(
  element: SvgElement,
  scope: Scope,
  context: Context,
): Values {
  const { attributes } = element;
  const style =
    attributes.style === undefined ? {} : parseStyle(attributes.style);
  const declared = new Map(Object.entries({ ...attributes, ...style }));
  // It sets every property, and is set in the order they are written.
  if ("all" in style) return unknownValues;
  const names = [...declared.keys()];
  const values = new Map(scope.values);

  for (const [name, text] of declared) {
    if (obsolete.has(name)) {
      if (!context.isSet(name)) drop(element, name);
      continue;
    }
    const own = single.get(name);
    if (own !== undefined) {
      if (
        !context.isSet(name) &&
        normalize(text, ...own) === own[0] &&
        ((name !== "display" && name !== "overflow") ||
          plain.has(element.name)) &&
        // Another name or a part of the same property, set before or after.
        !names.some(
          (other) =>
            other.startsWith(`${name}-`) || other.startsWith("-webkit-"),
        )
      ) {
        drop(element, name);
      }
      continue;
    }
    const property = inherited.get(name);
    if (property === undefined) {
      // A shorthand, or a part that a shorthand resets.
      if (name === "font") {
        for (const key of inherited.keys()) {
          if (key.startsWith("font-")) values.delete(key);
        }
      }
      if (name.startsWith("font-variant-")) values.delete("font-variant");
      continue;
    }
    if (context.isSet(name)) {
      values.delete(name);
      continue;
    }
    const [initial, kind, ...keywords] = property;
    const before = scope.values.get(name);
    const lower = text.trim().toLowerCase();
    const value =
      lower === "inherit" || lower === "unset"
        ? before
        : normalize(text, initial, kind, keywords);
    values.set(name, value);
    const isPart =
      ("font" in style && name.startsWith("font-")) ||
      ("marker" in style && name.startsWith("marker-")) ||
      (name === "font-variant" &&
        names.some((other) => other.startsWith("font-variant-")));
    if (isPart) values.delete(name);
    else if (value !== undefined && value === before) drop(element, name);
  }

  if ("marker" in style) {
    const isNone = style.marker.trim().toLowerCase() === "none";
    if (
      isNone &&
      markers.every(
        (name) =>
          !context.isSet(name) &&
          scope.values.get(name) === "none" &&
          !names.includes(name),
      )
    ) {
      dropDeclaration(element, "marker");
    } else {
      for (const name of markers) values.delete(name);
    }
  }
  if (shapes.has(element.name)) {
    cleanUnused(element, { ...scope, values }, context);
  }
  return values;
}

/** Removes what describes a stroke or a fill that a shape does not have. */
function cleanUnused(
  element: SvgElement,
  { values, reused, clips }: Scope,
  { isSet }: Context,
): void {
  const has = (name: string, value: string): boolean =>
    !isSet(name) && values.get(name) === value;
  const remove = (names: readonly string[]): void => {
    for (const name of names) if (!isSet(name)) drop(element, name);
  };
  // With other `pointer-events`, a stroke that is not painted takes clicks.
  if (has("pointer-events", "auto")) {
    // The size of a marker is that of the stroke, painted or not.
    if (has("stroke", "none") && markers.every((name) => has(name, "none"))) {
      remove(strokeDetails);
    }
    if (has("fill", "none")) {
      remove(clips ? ["fill-opacity"] : ["fill-opacity", "fill-rule"]);
    }
  }
  if (!clips && !reused) remove(["clip-rule"]);
}

/** Removes the attributes of an element that say what holds without them. */
function cleanAttributes(element: SvgElement, context: Context): void {
  const { attributes, name } = element;
  // No browser reads it.
  if (name === "svg") delete attributes.version;
  if (!context.hasText) delete attributes["xml:space"];
  for (const [key, value] of Object.entries(defaults.get(name) ?? {})) {
    const text = attributes[key]?.trim();
    if (text === undefined || context.animated.has(key)) continue;
    if (
      value === "0" ? /^[+-]?0(?:\.0+)?(?:px|%)?$/.test(text) : text === value
    ) {
      removeAttribute(element, key);
    }
  }
}

function clean(element: SvgElement, scope: Scope, context: Context): void {
  const { name, children } = element;
  if (isForeign(name)) return;
  const prefixed = name.includes(":");
  if (!prefixed) cleanAttributes(element, context);
  const values = prefixed
    ? unknownValues
    : cleanProperties(element, scope, context);
  for (const child of children) {
    if (child.type !== "element") continue;
    const { id } = child.attributes;
    const reused =
      !placed.has(child.name) &&
      ((id !== undefined && context.referenced.has(id)) ||
        child.name === "symbol" ||
        name === "defs");
    clean(
      child,
      {
        values: reused ? unknownValues : values,
        reused: scope.reused || reused,
        clips: scope.clips || child.name === "clipPath",
      },
      context,
    );
  }
}

/**
 * Removes the attributes and `style` declarations of a document or element
 * that change nothing, which editors write by the dozen:
 *
 * - a property with its initial value, such as `fill-opacity="1"`, or the
 *   value it inherits anyway;
 * - what describes a stroke or a fill that a shape does not have, such as
 *   `stroke-width` without a stroke, and `clip-rule` outside a `<clipPath>`;
 * - `x`, `y` and other attributes with their default value, `version`,
 *   `enable-background`, and `xml:space` in a document without text.
 *
 * What an animation or a `<style>` sets is kept, whatever its value, and so is
 * an inherited property of an element that a `<use>` may draw, which inherits
 * from the `<use>` too. A document with a `<script>`, an event handler, a linked
 * style sheet or an attribute selector is left as it is.
 *
 * The picture stays the same, so the pass is safe in the sense of
 * ARCHITECTURE.md#what-is-safe. In a page, an inline SVG inherits from the
 * elements around it, so there an icon without its `fill="#000"` takes the
 * `fill` of the page. Pass the document: for an element, what it inherits is
 * not known, and less is removed.
 *
 * @example
 * ```ts
 * // <svg version="1.1"><path style="fill:red;fill-opacity:1;stroke:none;stroke-width:2" d="M0 0h9v9"/></svg>
 * removeRedundantAttributes(document);
 * // <svg><path style="fill:red" d="M0 0h9v9"/></svg>
 * ```
 */
export function removeRedundantAttributes(parent: SvgParent): void {
  const context = readContext(parent);
  if (context === undefined) return;
  const isDocument = parent.type === "document";
  const values: Values = isDocument
    ? new Map([...inherited].map(([name, [initial]]) => [name, initial]))
    : unknownValues;
  for (const root of isDocument ? parent.children : [parent]) {
    if (root.type !== "element") continue;
    const reused = !isDocument;
    clean(root, { values, reused, clips: reused }, context);
  }
}
