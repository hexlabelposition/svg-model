import type { SvgChild, SvgElement, SvgParent } from "../ast";
import { localName } from "../references";
import { isMixedContent, isWhitespaceText, keepsContent } from "../shared";

/** Whether a node is whitespace-only text. */
const isWhitespace = (node: SvgChild): boolean =>
  node.type === "text" && isWhitespaceText(node.value);

/** What one walk over the tree finds. */
interface Scan {
  /** A `<script>` or an event handler attribute. */
  scripted: boolean;
  /**
   * A style sheet that may select elements by whether they are empty, which
   * whitespace text changes: `:empty`, `:blank` or `@import`.
   */
  selectsEmpty: boolean;
  /** Elements with formatting whitespace among their children. */
  found: SvgElement[];
}

/**
 * Walks an element and its descendants. `kept` is whether an ancestor keeps
 * its content as it is, which keeps this one's too.
 */
function scan(element: SvgElement, kept: boolean, result: Scan): void {
  const name = localName(element);
  if (name === "script") result.scripted = true;
  for (const attribute of Object.keys(element.attributes)) {
    if (attribute.startsWith("on")) result.scripted = true;
  }

  // One loop over the children reads what the rules of `shared` need.
  let whitespace = false;
  let mixed = false;
  for (const child of element.children) {
    if (child.type === "text" && isWhitespaceText(child.value)) {
      whitespace = true;
    } else if (isMixedContent(child)) {
      mixed = true;
    }
  }
  if (name === "style") {
    for (const child of element.children) {
      if ("value" in child && /:empty|:blank|@import/i.test(child.value)) {
        result.selectsEmpty = true;
      }
    }
  }

  // The same as `!hasElementOnlyContent(element)`; a kept element keeps its
  // descendants as they are too.
  const keeps = kept || mixed || keepsContent(element);
  if (whitespace && !keeps) result.found.push(element);
  for (const child of element.children) {
    if (child.type === "element") scan(child, keeps, result);
  }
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
 * ARCHITECTURE.md#what-is-safe.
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
  const result: Scan = { scripted: false, selectsEmpty: false, found: [] };
  if (parent.type === "element") {
    scan(parent, false, result);
  } else {
    for (const child of parent.children) {
      if (child.type === "element") scan(child, false, result);
      // A style sheet linked with `<?xml-stylesheet?>` may select anything.
      if (child.type === "instruction" && child.target === "xml-stylesheet") {
        result.selectsEmpty = true;
      }
    }
  }
  if (result.scripted) return;

  if (parent.type === "document") {
    parent.children = parent.children.filter((node) => !isWhitespace(node));
  }
  for (const element of result.found) {
    const children = element.children.filter((node) => !isWhitespace(node));
    if (children.length === 0 && result.selectsEmpty) continue;
    element.children = children;
  }
}
