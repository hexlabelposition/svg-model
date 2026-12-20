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
function isTextContainer(name: string): boolean {
  // A switch compares the characters; a set would hash every name, which
  // costs more on names freshly read by `parse`.
  switch (name) {
    case "text":
    case "tspan":
    case "textPath":
    case "tref":
    case "altGlyph":
    case "style":
    case "script":
    case "title":
    case "desc":
    case "metadata":
    case "foreignObject":
      return true;
    default:
      return false;
  }
}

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
 * Whether an element keeps its content as it is, whatever the content: a
 * prefixed element, one of the text containers above, or an element with
 * `xml:space="preserve"`.
 */
export function keepsContent(element: Omit<ElementShape, "children">): boolean {
  return (
    element.name.includes(":") ||
    isTextContainer(element.name) ||
    element.attributes["xml:space"] === "preserve"
  );
}

/**
 * Whether a child makes content mixed, so that whitespace next to it may be
 * drawn: CDATA or text other than whitespace.
 */
export function isMixedContent(
  child: { type: string } | { type: string; value: string },
): boolean {
  return (
    child.type === "cdata" ||
    (child.type === "text" &&
      "value" in child &&
      !isWhitespaceText(child.value))
  );
}

/**
 * Whether the whitespace-only text among the children of an element is only
 * formatting, so that it can be removed or replaced: the element does not
 * keep its content (`keepsContent`) and none of its children makes the
 * content mixed (`isMixedContent`).
 *
 * When this is false, the content is kept as it is, nested elements included.
 */
export function hasElementOnlyContent(element: ElementShape): boolean {
  if (keepsContent(element)) return false;
  for (const child of element.children) {
    if (isMixedContent(child)) return false;
  }
  return true;
}
