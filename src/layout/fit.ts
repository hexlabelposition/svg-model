import { getRoot, type SvgDocument, type SvgElement } from "../ast";
import { getPreserveAspectRatio, getViewBox, parseStyle } from "../attributes";
import type { Edges } from "../geometry";
import { listElements } from "../references";
import { addExact } from "../shared";
import { readSize } from "../shapes";
import { getElementBounds } from "./bounds";

/** Options of {@link fitViewBox}. */
export interface FitViewBoxOptions {
  /**
   * The space to leave on each side, in the units of the `viewBox`. The
   * default is 0.
   */
  padding?: number;
}

/** Properties that draw outside of the shape, or move it over time. */
const effect =
  /^(?:-webkit-)?(?:filter|marker(?:-(?:start|mid|end))?|animation(?:-name)?)$/i;

/** Attributes and properties whose percentages are of the `viewBox`. */
const relative =
  /^(?:x|y|width|height|x1|y1|x2|y2|cx|cy|r|rx|ry|fx|fy|fr|dx|dy|stroke-width|stroke-dasharray|stroke-dashoffset|transform|transform-origin|translate)$/i;

/** A percentage other than 0. */
const percentage = /[1-9][\d.]*(?:e[+-]?\d+)?%/i;

/** What of a paint server is a share of the `viewBox` when it is missing. */
const relativeDefaults: ReadonlyMap<string, readonly string[]> = new Map([
  ["linearGradient", ["x2"]],
  ["radialGradient", ["cx", "cy", "r"]],
  ["mask", ["x", "y", "width", "height"]],
]);

/** Whether the coordinates of a gradient, pattern or mask are of the drawing. */
const usesUserSpace = ({ attributes }: SvgElement): boolean =>
  [
    attributes.gradientUnits,
    attributes.patternUnits,
    attributes.maskUnits,
  ].includes("userSpaceOnUse");

const isPaintServer = (name: string): boolean =>
  name === "pattern" || relativeDefaults.has(name);

/** Whether a side is not set, so that it is 100% of the `viewBox`. */
const lacksSize = (element: SvgElement): boolean =>
  readSize(element, "width") === "auto" ||
  readSize(element, "height") === "auto";

/**
 * Whether something is drawn outside of its bounds, or changes when the
 * `viewBox` does.
 */
function dependsOnViewBox(root: SvgElement): boolean {
  const elements = listElements(root);
  const servers = elements.filter(({ name }) => isPaintServer(name));
  // A gradient without its own units takes those of the one it links to.
  const inUserSpace = servers.some(usesUserSpace);
  const symbols = elements.some(
    (element) => element.name === "symbol" && lacksSize(element),
  );
  return elements.some((element) => {
    const { attributes, children } = element;
    const name = element.name.slice(element.name.indexOf(":") + 1);
    if (name === "script" || name === "set" || name.startsWith("animate")) {
      return true;
    }
    if (name === "style") {
      const text = children
        .map((node) => ("value" in node ? node.value : ""))
        .join("");
      return /@import|@keyframes|(?:filter|marker(?:-\w+)?)\s*:/i.test(text);
    }
    // They are cut at their size, which is that of the viewBox.
    if (name === "svg" && element !== root && lacksSize(element)) return true;
    if (name === "use" && symbols && lacksSize(element)) return true;

    const server = isPaintServer(name);
    if (
      usesUserSpace(element) &&
      relativeDefaults.get(name)?.some((key) => attributes[key] === undefined)
    ) {
      return true;
    }
    const values = Object.entries(attributes);
    if (attributes.style !== undefined) {
      values.push(...Object.entries(parseStyle(attributes.style)));
    }
    return values.some(
      ([key, value]) =>
        (effect.test(key) && !/^\s*none\s*$/i.test(value)) ||
        (relative.test(key) &&
          percentage.test(value) &&
          element !== root &&
          (!server || inUserSpace)),
    );
  });
}

/**
 * Moves the edges of a cut drawing apart until they have at least the
 * proportions of the old `viewBox` on an axis where it is cut.
 *
 * A page shows a `viewBox` of other proportions with free space on two sides,
 * and what is outside of the `viewBox` is visible there. So there must be none
 * on the sides where the drawing was cut.
 */
function keepCut(box: Edges, old: Edges, drawn: Edges): void {
  const sides = [old.right - old.left, old.bottom - old.top] as const;
  const ratio = sides[0] / sides[1];
  // So little is not seen, and would leave the space in many icons.
  const slack = Math.max(...sides) / 1000;
  const width = (box.bottom - box.top) * ratio;
  const height = (box.right - box.left) / ratio;
  if (drawn.left < old.left - slack) {
    box.right = Math.min(old.right, Math.max(box.right, box.left + width));
  } else if (drawn.right > old.right + slack) {
    box.left = Math.max(old.left, Math.min(box.left, box.right - width));
  }
  if (drawn.top < old.top - slack) {
    box.bottom = Math.min(old.bottom, Math.max(box.bottom, box.top + height));
  } else if (drawn.bottom > old.bottom + slack) {
    box.top = Math.max(old.top, Math.min(box.top, box.bottom - height));
  }
}

/** Rounds the edges outwards, to 10⁻⁴ of the larger side or finer. */
function roundOut({ left, top, right, bottom }: Edges): Edges {
  const size = Math.max(right - left, bottom - top);
  const places = Math.min(100, Math.max(0, Math.ceil(4 - Math.log10(size))));
  const round = (value: number, direction: 1 | -1): number => {
    const near = Number(value.toFixed(places));
    // Noise of the calculation does not move an edge.
    if ((value - near) * direction <= size * 1e-9) return near + 0;
    return addExact(near, direction * Number(`1e-${String(places)}`));
  };
  return {
    left: round(left, -1),
    top: round(top, -1),
    right: round(right, 1),
    bottom: round(bottom, 1),
  };
}

/**
 * Sets the `viewBox` of a document to what is painted, so that no empty space
 * is left around it. `width` and `height` stay, so the drawing is shown
 * larger, in the middle of the same size.
 *
 * The bounds are those of {@link getElementBounds} with `painted`, with the
 * stroke and without invisible shapes. The `viewBox` only gets smaller: what
 * was cut at its edge stays cut. When a document has none, it gets one around
 * the whole drawing. Edges are rounded outwards, to a ten-thousandth of the
 * size or finer.
 *
 * Returns `true` when the `viewBox` fits, also when it did before, and `false`
 * when it changed nothing because that might spoil the drawing: the bounds are
 * not known, as with a text; nothing is painted; there are markers, filters,
 * animations or a `<script>`; a percentage, also a default one, depends on the
 * `viewBox`; or `preserveAspectRatio` is `none` or `slice`
 * (docs/MODULES.md#fit-the-viewbox).
 *
 * @example
 * ```ts
 * // <svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12"/></svg>
 * fitViewBox(document); // true: viewBox="4 6 16 12"
 * fitViewBox(document, { padding: 1 }); // true: viewBox="3 5 18 14"
 * ```
 *
 * @throws {RangeError} If the padding is negative or not finite.
 * @throws {TypeError} If the document does not have one root element, as
 *   `getRoot` throws.
 */
export function fitViewBox(
  document: SvgDocument,
  { padding = 0 }: FitViewBoxOptions = {},
): boolean {
  if (!(padding >= 0 && Number.isFinite(padding))) {
    throw new RangeError(`Not a valid padding: ${String(padding)}`);
  }
  const root = getRoot(document);
  if (root.name !== "svg") return false;

  const { attributes } = root;
  const old = getViewBox(root);
  if (attributes.viewBox !== undefined) {
    if (old === undefined || !(old.width > 0 && old.height > 0)) return false;
  }
  if (attributes.preserveAspectRatio !== undefined) {
    const ratio = getPreserveAspectRatio(root);
    if (ratio?.align === "none" || ratio?.meetOrSlice === "slice") {
      return false;
    }
  }
  const bounds = getElementBounds(root, root, { painted: true });
  if (bounds === undefined || dependsOnViewBox(root)) return false;

  const drawn = roundOut({
    left: bounds.x,
    top: bounds.y,
    right: addExact(bounds.x, bounds.width),
    bottom: addExact(bounds.y, bounds.height),
  });
  let box = { ...drawn };
  if (old !== undefined) {
    const edges = {
      left: old.x,
      top: old.y,
      right: addExact(old.x, old.width),
      bottom: addExact(old.y, old.height),
    };
    const cut = (): void => {
      box = {
        left: Math.max(edges.left, box.left),
        top: Math.max(edges.top, box.top),
        right: Math.min(edges.right, box.right),
        bottom: Math.min(edges.bottom, box.bottom),
      };
    };
    cut();
    // Nothing of it is visible.
    if (!(box.right > box.left && box.bottom > box.top)) return false;
    keepCut(box, edges, drawn);
    box = roundOut(box);
    cut();
  }
  const x = addExact(box.left, -padding);
  const y = addExact(box.top, -padding);
  const width = addExact(addExact(box.right, padding), -x);
  const height = addExact(addExact(box.bottom, padding), -y);
  if (!(width > 0 && height > 0 && Number.isFinite(width + height))) {
    return false;
  }
  if (
    old?.x !== x ||
    old.y !== y ||
    old.width !== width ||
    old.height !== height
  ) {
    attributes.viewBox = [x, y, width, height].join(" ");
  }
  return true;
}
