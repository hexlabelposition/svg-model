/**
 * Whitespace rules shared by the pass that removes formatting whitespace and
 * by pretty printing: where whitespace-only text between elements can be
 * removed or added without changing what the document draws or means.
 */

/**
 * Elements whose content is text, or is read as text or markup by something
 * other than the SVG renderer, where whitespace is never changed, nested
 * elements included: text content elements lay out every space, `<style>`
 * and `<script>` are CSS and JavaScript, `<title>` and `<desc>` are read by
 * screen readers, `<metadata>` holds RDF literals, and `<foreignObject>` holds
 * HTML, where a space between inline elements is drawn.
 */
const textContainers: ReadonlySet<string> = new Set([
  "text",
  "tspan",
  "textPath",
  "tref",
  "altGlyph",
  "style",
  "script",
  "title",
  "desc",
  "metadata",
  "foreignObject",
]);

/**
 * The fields of an element and its children that the rules read, so that
 * `shared` does not depend on the node types of `ast`.
 */
interface ElementShape {
  name: string;
  attributes: Record<string, string>;
  children: readonly ({ type: string } | { type: string; value: string })[];
}

/**
 * Whether a text is empty or only XML whitespace: space, tab, line feed and
 * carriage return.
 */
export function isWhitespaceText(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const char = value.charCodeAt(index);
    if (char !== 0x20 && char !== 0x9 && char !== 0xa && char !== 0xd) {
      return false;
    }
  }
  return true;
}

/**
 * Whether the whitespace-only text among the children of an element is only
 * formatting, so that it can be removed or replaced: the element is an SVG
 * element without a prefix, is not one of the text containers above, is not
 * under `xml:space="preserve"` itself, and has no CDATA and no text but
 * whitespace.
 *
 * When this is false, the content is kept as it is, nested elements included.
 */
export function hasElementOnlyContent(element: ElementShape): boolean {
  if (element.name.includes(":") || textContainers.has(element.name)) {
    return false;
  }
  if (element.attributes["xml:space"] === "preserve") return false;
  return element.children.every(
    (child) =>
      child.type !== "cdata" &&
      (child.type !== "text" ||
        ("value" in child && isWhitespaceText(child.value))),
  );
}
