import type { SvgElement, SvgParent } from "../ast";
import { findAll, isElement } from "../ast";
import { keepChildren, prefixOf } from "./children";

/**
 * The namespaces editors write their own data in, which renderers ignore:
 * Inkscape, Sodipodi, Adobe Illustrator and its extensions, Sketch and
 * Serif (Affinity).
 */
const editorNamespaces: ReadonlySet<string> = new Set([
  "http://www.inkscape.org/namespaces/inkscape",
  "http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd",
  "http://ns.adobe.com/AdobeIllustrator/10.0/",
  "http://ns.adobe.com/AdobeSVGViewerExtensions/3.0/",
  "http://ns.adobe.com/Extensibility/1.0/",
  "http://ns.adobe.com/Flows/1.0/",
  "http://ns.adobe.com/GenericCustomNamespace/1.0/",
  "http://ns.adobe.com/Graphs/1.0/",
  "http://ns.adobe.com/ImageReplacement/1.0/",
  "http://ns.adobe.com/SaveForWeb/1.0/",
  "http://ns.adobe.com/Variables/1.0/",
  "http://ns.adobe.com/XPath/1.0/",
  "http://www.bohemiancoding.com/sketch/ns",
  "http://www.serif.com/",
]);

/** Namespace prefixes in scope, by prefix. */
type Scope = ReadonlyMap<string, string>;

/**
 * Returns the prefixes a style sheet may select by, as `inkscape\:label` or
 * `inkscape|label`, whose attributes and elements must stay.
 */
function styledPrefixes(parent: SvgParent): Set<string> {
  const prefixes = new Set<string>();
  const elements = findAll(parent, isElement);
  if (parent.type === "element") elements.unshift(parent);
  for (const element of elements) {
    if (element.name !== "style") continue;
    const text = element.children
      .map((node) => ("value" in node ? node.value : ""))
      .join("");
    for (const match of text.matchAll(/([A-Za-z_][\w.-]*)(?:\\:|\|)/g)) {
      if (match[1] !== undefined) prefixes.add(match[1]);
    }
  }
  return prefixes;
}

function cleanElement(
  element: SvgElement,
  outer: Scope,
  styled: ReadonlySet<string>,
): void {
  const scope = new Map(outer);
  for (const [name, value] of Object.entries(element.attributes)) {
    if (name.startsWith("xmlns:")) scope.set(name.slice(6), value);
  }
  const isEditor = (name: string): boolean => {
    const prefix = prefixOf(name);
    if (prefix === undefined || styled.has(prefix)) return false;
    const namespace = scope.get(prefix);
    return namespace !== undefined && editorNamespaces.has(namespace);
  };

  for (const name of Object.keys(element.attributes)) {
    const declared = name.startsWith("xmlns:") ? name.slice(6) : undefined;
    const remove =
      declared === undefined
        ? isEditor(name)
        : !styled.has(declared) &&
          editorNamespaces.has(element.attributes[name] ?? "");
    // `delete` keeps the order of the other attributes.
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    if (remove) delete element.attributes[name];
  }
  element.children = keepChildren(
    element.children,
    (node) => node.type !== "element" || !isEditor(node.name),
  );
  for (const child of element.children) {
    if (child.type === "element") cleanElement(child, scope, styled);
  }
}

/**
 * Removes the elements and attributes that editors write in their own
 * namespaces, and the declarations of those namespaces, from a document or
 * element and all its descendants.
 *
 * The namespaces are those of Inkscape and Sodipodi (`inkscape:label`,
 * `<sodipodi:namedview>`), Adobe Illustrator and its extensions (`i:`,
 * `x:`, `graph:`), Sketch and Serif (Affinity), recognized by their URI
 * whatever their prefix. Renderers ignore them, so the picture stays the
 * same, but reopening the file in the editor loses what it kept there, such
 * as layer names and guides: the pass is a context pass in the sense of
 * ARCHITECTURE.md#what-is-safe. A prefix that a `<style>` may select by, as in
 * `[inkscape\:label]`, is kept. Prefixes declared outside an element passed
 * in are not known, so pass the document to clean all of it.
 *
 * @example
 * ```ts
 * // <svg xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:version="1.3">
 * //   <g inkscape:label="Layer 1"><path d="M0 0"/></g>
 * // </svg>
 * removeEditorData(document);
 * // <svg>
 * //   <g><path d="M0 0"/></g>
 * // </svg>
 * ```
 */
export function removeEditorData(parent: SvgParent): void {
  const styled = styledPrefixes(parent);
  const scope = new Map<string, string>();
  if (parent.type === "element") {
    cleanElement(parent, scope, styled);
    return;
  }
  for (const child of parent.children) {
    if (child.type === "element") cleanElement(child, scope, styled);
  }
}
