import {
  listElements,
  localName,
  styleTexts,
  type SvgElement,
  type SvgParent,
} from "../ast";
import { readProperty } from "../attributes";
import {
  initialPaint,
  isHidden,
  measurePaint,
  readPaint,
  readSheets,
  type Paint,
  type Sheets,
} from "../layout";
import { findIdReferences } from "../references";
import { isWhitespaceText } from "../shared";
import { identity } from "../transforms";
import { keepChildren } from "./children";

const shapes: ReadonlySet<string> = new Set([
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "path",
]);

/** Containers that do nothing when they are empty and nothing links to them. */
const emptiable: ReadonlySet<string> = new Set([
  "g",
  "a",
  "svg",
  "switch",
  "defs",
  "symbol",
  "marker",
  "mask",
  "pattern",
  "clipPath",
]);

/** Elements that `display="none"` hides whole. */
const displayed: ReadonlySet<string> = new Set([
  "g",
  "a",
  "svg",
  "switch",
  "use",
  "image",
  "foreignObject",
  "text",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "path",
]);

/** Paint of an element that is drawn from elsewhere, or animated. */
const unknownPaint: Paint = {
  fill: undefined,
  stroke: undefined,
  visible: undefined,
  width: undefined,
  linecap: undefined,
  linejoin: undefined,
  miterlimit: undefined,
  dashed: undefined,
};

/** Inherited properties that give a shape without paint something to do. */
const activating: readonly string[] = [
  "marker",
  "marker-start",
  "marker-mid",
  "marker-end",
  "pointer-events",
];

/** Whether an element sets one of the properties to more than `none`. */
const sets = (element: SvgElement, ...names: string[]): boolean =>
  names.some((name) => {
    const text = readProperty(element, name)?.text.trim().toLowerCase();
    return text !== undefined && text !== "none";
  });

const isAnimation = (element: SvgElement): boolean => {
  const name = localName(element);
  return name === "set" || name === "discard" || name.startsWith("animate");
};

const isAnimated = ({ children }: SvgElement): boolean =>
  children.some((child) => child.type === "element" && isAnimation(child));

/** Whether an element tells screen readers something. */
const isDescribed = ({ attributes, children }: SvgElement): boolean =>
  children.some(
    (child) =>
      child.type === "element" && /^(?:title|desc)$/.test(localName(child)),
  ) ||
  Object.keys(attributes).some(
    (name) => name === "role" || name.startsWith("aria-"),
  );

/** What is known about the document. */
interface Context {
  sheets: Sheets;
  /** A style sheet may draw an effect or use the size of any element. */
  effects: boolean;
  /** The ids something refers to. */
  referenced: ReadonlySet<string>;
}

/** What the ancestors of an element say about it. */
interface Scope {
  paint: Paint;
  /**
   * Something is placed by the size of an ancestor, such as a clip path, and
   * invisible shapes count for that size.
   */
  measured: boolean;
  /** A shape without paint may still draw markers or take clicks. */
  active: boolean;
}

/** Reads what the style sheets say, or `undefined` if anything may go. */
function readContext(parent: SvgParent): Context | undefined {
  const references = findIdReferences(parent);
  if (references === undefined) return undefined;
  const elements = listElements(parent);
  // A comment that is not closed ends with its sheet.
  const css = styleTexts(elements)
    .map((text) => text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, " "))
    .join("\n");
  // A selector may depend on which elements stand beside or in another one.
  const selectors = css.replace(/\{[^{}]*\}/g, "{}");
  if (/[+~]|:(?:nth|first|last|only|empty|blank|has)/i.test(selectors)) {
    return undefined;
  }
  const root = elements[0];
  if (root === undefined) return undefined;
  return {
    sheets: readSheets(root),
    effects:
      /(?<![\w-])(?:-webkit-)?(?:filter|mask|clip-path|marker|pointer-events|transform-box|transform-origin)/i.test(
        css,
      ),
    referenced: new Set(references.flatMap(({ ids }) => ids)),
  };
}

const isReferenced = (
  { attributes: { id } }: SvgElement,
  { referenced }: Context,
): boolean => id !== undefined && referenced.has(id);

/** Whether something else in the document needs an element or its content. */
const isNeeded = (element: SvgElement, context: Context): boolean =>
  listElements(element).some(
    (inner) =>
      isReferenced(inner, context) ||
      localName(inner) === "style" ||
      // It may animate another element.
      (isAnimation(inner) &&
        Object.keys(inner.attributes).some((name) => name.endsWith("href"))) ||
      inner.children.some(
        (child) => child.type === "comment" && child.value.startsWith("!"),
      ),
  );

/** Whether a shape, an image or a text that is not animated paints nothing. */
function isUnpainted(
  element: SvgElement,
  scope: Scope,
  { sheets, effects }: Context,
): boolean {
  if (
    effects ||
    scope.measured ||
    scope.active ||
    sets(element, "filter", ...activating)
  ) {
    return false;
  }
  const paint = readPaint(element, scope.paint);
  const hidden = !sheets.stroke && paint.visible === false;
  if (!shapes.has(element.name)) {
    // A part of a text may be visible.
    return (
      hidden &&
      !listElements(element).some(
        (inner) =>
          isAnimation(inner) ||
          (inner !== element &&
            readProperty(inner, "visibility") !== undefined),
      )
    );
  }
  if (hidden) return true;
  const colorless =
    !sheets.stroke &&
    !sheets.fill &&
    (paint.stroke === false || paint.width === 0) &&
    paint.fill === false;
  return (
    colorless ||
    (!sheets.size && measurePaint(element, identity(), paint, sheets) === null)
  );
}

/** Removes what is invisible in an element, and returns whether it is empty. */
function clean(parent: SvgElement, scope: Scope, context: Context): boolean {
  const { sheets, effects } = context;
  // Without a child, a <switch> would draw the next one.
  const fixed = parent.name === "switch";
  const removed = new Set<SvgElement>();

  for (const child of parent.children) {
    if (child.type !== "element") continue;
    const { name } = child;
    const animated = isAnimated(child);
    const referenced = isReferenced(child, context);
    if (
      displayed.has(name) &&
      !animated &&
      !sheets.display &&
      isHidden(child)
    ) {
      if (!isNeeded(child, context)) removed.add(child);
      continue;
    }
    if (shapes.has(name) || name === "image" || name === "text") {
      if (
        !animated &&
        !isDescribed(child) &&
        !isNeeded(child, context) &&
        isUnpainted(child, scope, context)
      ) {
        removed.add(child);
      }
      continue;
    }
    if (!emptiable.has(name)) continue;

    // The shapes of a <clipPath> clip whatever their paint is.
    const empty =
      name === "clipPath"
        ? isEmpty(child)
        : clean(
            child,
            enter(parent, child, scope, animated, referenced),
            context,
          );
    if (
      empty &&
      !referenced &&
      !effects &&
      !isDescribed(child) &&
      // A filter may draw by itself.
      !sets(child, "filter")
    ) {
      removed.add(child);
    }
  }
  if (!fixed && removed.size > 0) {
    parent.children = keepChildren(
      parent.children,
      (node) => node.type !== "element" || !removed.has(node),
    );
  }
  return isEmpty(parent);
}

const isEmpty = ({ children }: SvgElement): boolean =>
  children.every(
    (child) => child.type === "text" && isWhitespaceText(child.value),
  );

/** Returns what holds for the children of a container. */
function enter(
  parent: SvgElement,
  element: SvgElement,
  scope: Scope,
  animated: boolean,
  referenced: boolean,
): Scope {
  const { name } = element;
  // These are drawn with the paint of where they stand, others with that of a
  // <use>, which may be in another file.
  const placed = name === "mask" || name === "pattern" || name === "marker";
  const reused =
    !placed && (referenced || name === "symbol" || parent.name === "defs");
  return {
    paint: animated
      ? unknownPaint
      : readPaint(element, reused ? unknownPaint : scope.paint),
    measured:
      scope.measured ||
      reused ||
      sets(element, "clip-path", "mask", "filter", "transform-box"),
    active: scope.active || sets(element, ...activating),
  };
}

/**
 * Removes the elements that draw nothing from a document or element: shapes
 * without a fill and a stroke, such as the empty square behind many icons, or
 * without a size, what `display="none"` or `visibility` hides, and containers
 * such as `<g>` and `<defs>` with nothing in them.
 *
 * What something refers to is kept, and so are animated elements, transparent
 * ones, elements with a `<title>` or an ARIA attribute, the children of a
 * `<switch>`, and shapes that draw markers, take clicks through
 * `pointer-events` or count for the size of a group with a clip path, mask or
 * filter. A document with a `<script>`, an event handler, a linked style sheet
 * or a selector such as `:nth-child` is left as it is, and so is whatever a
 * `<style>` may make visible.
 *
 * The picture stays the same, so the pass is safe in the sense of
 * ARCHITECTURE.md#what-is-safe. A page that shows a hidden element, or links to
 * one from outside, no longer finds it, and neither does an editor find hidden
 * layers. Pass the document: for an element, what its ancestors set is not
 * known, and less is removed.
 *
 * @example
 * ```ts
 * // <svg><path stroke="none" fill="none" d="M0 0h24v24H0z"/><path d="M2 2h9v9"/></svg>
 * removeInvisibleElements(document);
 * // <svg><path d="M2 2h9v9"/></svg>
 * ```
 */
export function removeInvisibleElements(parent: SvgParent): void {
  const context = readContext(parent);
  if (context === undefined) return;
  const isDocument = parent.type === "document";
  const roots = isDocument ? parent.children : [parent];
  for (const root of roots) {
    if (root.type !== "element") continue;
    const scope: Scope = {
      paint: isDocument ? initialPaint : unknownPaint,
      measured: !isDocument,
      active: false,
    };
    // Its own children are cleaned; the element itself always stays.
    clean(root, enter(root, root, scope, isAnimated(root), false), context);
  }
}
