import {
  clone,
  getRoot,
  listElements,
  type SvgDocument,
  type SvgElement,
} from "../ast";
import { getStyleProperty, removeStyleProperty } from "../attributes";
import {
  findKeptNames,
  findReferences,
  hasUnknownReferences,
  prefixClasses,
  prefixIds,
  selectsGlobally,
} from "../references";
import { readSize } from "../shapes";

/** An icon for `createSprite`. */
export interface SvgSpriteIcon {
  /** The id of its symbol: ASCII letters, digits, `_` and `-`. */
  id: string;
  /** The icon, which does not change. */
  document: SvgDocument;
}

const svgNamespace = "http://www.w3.org/2000/svg";

/** Ids that need no escape in a link. */
const validId = /^[\w-]+$/;

/** Attributes of a root `<svg>` that mean nothing on a symbol, or else. */
const rootOnly: ReadonlySet<string> = new Set([
  "id",
  "x",
  "y",
  "width",
  "height",
  "version",
  "baseProfile",
]);

/**
 * Returns a prefix for the names in each icon, such as `home_`. No prefix is
 * the start of another, of an id of a symbol or of a name that stays as it is
 * in some icon, so names cannot meet.
 */
function choosePrefixes(
  ids: readonly string[],
  kept: readonly string[],
): string[] {
  // `-` does not work in the timing of animations, and a digit cannot start a
  // name, so these change.
  const bases = ids.map((id) => id.replace(/-/g, "_").replace(/^(?=\d)/, "_"));
  // Every prefix ends with `_`, so these are the starts that can matter.
  const starts = (name: string): string[] =>
    Array.from(name.matchAll(/_/g), ({ index }) => name.slice(0, index + 1));
  const taken = new Set([...ids, ...bases, ...kept].flatMap(starts));
  const counts = new Map<string, number>();
  for (const base of bases) counts.set(base, (counts.get(base) ?? 0) + 1);
  const chosen = new Set<string>();
  return bases.map((base) => {
    let prefix = `${base}_`;
    // Bases that are the same, as those of `a-b` and `a_b`, all get a number.
    let isFree = counts.get(base) === 1;
    for (let n = 1; ; n++) {
      isFree &&=
        !taken.has(prefix) && !starts(prefix).some((one) => chosen.has(one));
      if (isFree) break;
      prefix = `${base}_${String(n)}_`;
      isFree = true;
    }
    chosen.add(prefix);
    for (const start of starts(prefix)) taken.add(start);
    return prefix;
  });
}

/**
 * Properties that apply to the box of a root in the page, in its pixels, so
 * they would draw something else on a symbol.
 */
const boxProperties = [
  "transform",
  "translate",
  "rotate",
  "scale",
  "clip-path",
  "mask",
  "filter",
] as const;

/**
 * Puts a prefix before the names in an icon, or returns why it cannot stand
 * next to others.
 */
function isolate(document: SvgDocument, prefix: string): string | undefined {
  if (hasUnknownReferences(document, listElements(document))) {
    return "it has a <script>, an event handler or a linked style sheet";
  }
  if (selectsGlobally(document)) {
    return "a <style> in it selects the root, or elements without a class or an id";
  }
  const root = getRoot(document);
  for (const name of boxProperties) {
    const value = getStyleProperty(root, name) ?? root.attributes[name];
    if (value !== undefined && value.trim() !== "none") {
      return `its root has the property ${name}`;
    }
  }
  if (!prefixIds(document, prefix)) {
    return "a <style> in it imports another, or selects by a part of an id";
  }
  if (!prefixClasses(document, prefix)) {
    return "a <style> in it compares classes or styles, or an animation has a name that cannot be read";
  }
  return undefined;
}

/** Whether the root of a document is an `<svg>`, whatever its prefix is. */
const hasSvgRoot = (document: SvgDocument): boolean =>
  /^(?:.*:)?svg$/.test(getRoot(document).name);

/** Turns the root of an icon into a symbol. */
function toSymbol(document: SvgDocument, id: string): SvgElement {
  const root = getRoot(document);
  const attributes: Record<string, string> = { id };
  if (root.attributes.viewBox === undefined) {
    const width = readSize(root, "width");
    const height = readSize(root, "height");
    if (
      typeof width === "number" &&
      typeof height === "number" &&
      width > 0 &&
      height > 0
    ) {
      attributes.viewBox = `0 0 ${String(width)} ${String(height)}`;
    }
  }
  const old = root.attributes.id;
  const isReferenced =
    old !== undefined && findReferences(document, old).references.length > 0;
  removeStyleProperty(root, "width");
  removeStyleProperty(root, "height");
  for (const [name, value] of Object.entries(root.attributes)) {
    if (rootOnly.has(name)) continue;
    if (name === "xmlns" && value === svgNamespace) continue;
    attributes[name] = value;
  }
  const { children } = root;
  const rename = (name: string): string => root.name.replace(/svg$/, name);
  return {
    type: "element",
    name: rename("symbol"),
    attributes,
    children: isReferenced
      ? [
          {
            type: "element",
            name: rename("g"),
            attributes: { id: old },
            children,
          },
        ]
      : children,
  };
}

/**
 * Puts icons into one document, each as a `<symbol>` that a page draws with
 * `<use href="sprite.svg#home"/>`. The documents passed in do not change.
 *
 * The attributes of the root of an icon move to its symbol, so a `fill` or
 * `stroke` there still applies. `width` and `height` do not: the page sets the
 * size. Without a `viewBox`, the symbol gets one of that size, if both are
 * positive lengths. Ids, classes and `@keyframes` get a prefix made of the id of the icon, as `prefixIds` and
 * `prefixClasses` add it, so that icons do not take each other's gradients and
 * styles. A class without a rule in its icon stays, and no prefix makes one of
 * another icon the same.
 *
 * Icons are not optimized; `optimizeDocument` can do that before. To put the
 * sprite into an HTML page, hide it with `width="0" height="0"` and
 * `style="position:absolute"`, since gradients in an element with
 * `display:none` may not be drawn (ARCHITECTURE.md#sprites).
 *
 * @example
 * ```ts
 * // home: <svg viewBox="0 0 24 24" fill="none"><path d="M3 9h18"/></svg>
 * stringify(createSprite([{ id: "home", document: home }]));
 * // <svg xmlns="http://www.w3.org/2000/svg"><symbol id="home" viewBox="0 0 24 24" fill="none"><path d="M3 9h18"/></symbol></svg>
 * ```
 *
 * @throws {TypeError} If an id is repeated or has other characters than ASCII
 *   letters, digits, `_` and `-`, or the root of a document is not an `<svg>`.
 * @throws {Error} If an icon would change others or lose its own styles: with
 *   a `<script>`, an event handler attribute, a style sheet that is imported
 *   or linked, or a `<style>` with a selector that has no class or id, such as
 *   `path`, that selects the root, as `svg` does, or that `prefixIds` or
 *   `prefixClasses` cannot read, or with a `transform`, `clip-path`, `mask`,
 *   `filter`, `translate`, `rotate` or `scale` on the root, which work in
 *   pixels of the page there, or with a reference to an id that only a symbol
 *   of the sprite has. The message has the id of the icon.
 */
export function createSprite(icons: readonly SvgSpriteIcon[]): SvgDocument {
  const seen = new Set<string>();
  for (const { id } of icons) {
    if (!validId.test(id)) {
      throw new TypeError(`Not a valid icon id: ${JSON.stringify(id)}`);
    }
    if (seen.has(id)) {
      throw new TypeError(`Two icons have the id ${JSON.stringify(id)}`);
    }
    seen.add(id);
  }
  const kept = icons.map(({ document }) => findKeptNames(document));
  const prefixes = choosePrefixes(
    icons.map(({ id }) => id),
    kept.flatMap(({ ids, classes }) => [...ids, ...classes]),
  );
  const symbols = icons.map(({ id, document }, index) => {
    const icon = clone(document);
    if (!hasSvgRoot(icon)) {
      throw new TypeError(
        `The root of the icon ${JSON.stringify(id)} is not an <svg>, but <${getRoot(icon).name}>`,
      );
    }
    const taken = [...(kept[index]?.ids ?? [])].find((name) => seen.has(name));
    const problem =
      isolate(icon, prefixes[index] ?? "") ??
      (taken === undefined
        ? undefined
        : `it refers to the id ${JSON.stringify(taken)}, which is not in it, but is the id of an icon`);
    if (problem !== undefined) {
      throw new Error(
        `The icon ${JSON.stringify(id)} cannot be in a sprite: ${problem}`,
      );
    }
    return toSymbol(icon, id);
  });
  return {
    type: "document",
    children: [
      {
        type: "element",
        name: "svg",
        attributes: { xmlns: svgNamespace },
        children: symbols,
      },
    ],
  };
}

/**
 * Checks whether {@link createSprite} takes an icon, without changing it:
 * whether its root is an `<svg>`, and nothing in it would change other icons or
 * lose its own styles in a sprite. Its id and the other icons are not known
 * here, so whether the id is valid, and whether the icon refers to that of
 * another, is not checked.
 *
 * To tell why an icon cannot be in a sprite, call `createSprite` with it alone
 * and read the message of the error.
 *
 * @example
 * ```ts
 * canAddToSprite(parse('<svg><path d="M3 9h18"/></svg>')); // true
 * canAddToSprite(parse("<svg><style>path { fill: red }</style></svg>")); // false
 * ```
 *
 * @throws {TypeError} If the document does not have exactly one root element.
 */
export function canAddToSprite(document: SvgDocument): boolean {
  if (!hasSvgRoot(document)) return false;
  const { ids, classes } = findKeptNames(document);
  const [prefix = ""] = choosePrefixes(["a"], [...ids, ...classes]);
  return isolate(clone(document), prefix) === undefined;
}
