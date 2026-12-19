import type { SvgChild, SvgElement, SvgParent } from "../ast";
import { findAll, isElement } from "../ast";
import { hasElementOnlyContent, isWhitespaceText } from "../shared";

/** Whether a node is whitespace-only text. */
const isWhitespace = (node: SvgChild): boolean =>
  node.type === "text" && isWhitespaceText(node.value);

/**
 * Whether style sheets may select elements by whether they are empty, which
 * whitespace text changes: `:empty`, `:blank`, an imported style sheet, or one
 * linked with `<?xml-stylesheet?>`.
 */
function selectsEmpty(
  parent: SvgParent,
  elements: readonly SvgElement[],
): boolean {
  if (
    parent.type === "document" &&
    parent.children.some(
      (node) => node.type === "instruction" && node.target === "xml-stylesheet",
    )
  ) {
    return true;
  }
  return elements.some(
    (element) =>
      element.name === "style" &&
      element.children.some(
        (node) => "value" in node && /:empty|:blank|@import/i.test(node.value),
      ),
  );
}

/**
 * Removes the whitespace-only text that only formats a document or element:
 * the line breaks and indentation between elements, and around the root
 * element.
 *
 * Whitespace is kept where it may be drawn or read: in `<text>` and the other
 * text content elements, `<style>`, `<script>`, `<title>`, `<desc>`,
 * `<metadata>` and `<foreignObject>`, with everything inside them; under
 * `xml:space="preserve"`; in elements with other text or CDATA; and in
 * elements with a prefix, such as editor data. An element whose only child is
 * whitespace keeps it when a style sheet may select it with `:empty`. A
 * document with a `<script>` or an event handler attribute is left as it is,
 * since a script may read the text nodes.
 *
 * The picture stays the same, so the pass is safe in the sense of
 * docs/OPTIMIZE.md.
 *
 * @example
 * ```ts
 * // <svg>
 * //   <g>
 * //     <path d="M0 0h1"/>
 * //   </g>
 * // </svg>
 * removeFormattingWhitespace(document);
 * // <svg><g><path d="M0 0h1"/></g></svg>
 * ```
 */
export function removeFormattingWhitespace(parent: SvgParent): void {
  const elements = findAll(parent, isElement);
  if (parent.type === "element") elements.unshift(parent);
  const scripted = elements.some(
    (element) =>
      element.name === "script" ||
      Object.keys(element.attributes).some((name) => name.startsWith("on")),
  );
  if (scripted) return;
  const keepsEmpty = selectsEmpty(parent, elements);

  if (parent.type === "document") {
    parent.children = parent.children.filter((node) => !isWhitespace(node));
  }
  // Elements below one whose content is kept are skipped with it.
  const skipped = new Set<SvgElement>();
  for (const element of elements) {
    if (skipped.has(element) || !hasElementOnlyContent(element)) {
      for (const child of element.children) {
        if (child.type === "element") skipped.add(child);
      }
      continue;
    }
    const children = element.children.filter((node) => !isWhitespace(node));
    if (children.length === 0 && keepsEmpty) continue;
    element.children = children;
  }
}
