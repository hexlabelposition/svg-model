/**
 * A parsed SVG document: the root element and everything around it.
 *
 * @example
 * ```ts
 * // <?xml version="1.0"?>
 * // <!-- logo -->
 * // <svg/>
 * const document: SvgDocument = {
 *   type: "document",
 *   declaration: { version: "1.0" },
 *   children: [
 *     { type: "text", value: "\n" },
 *     { type: "comment", value: " logo " },
 *     { type: "text", value: "\n" },
 *     { type: "element", name: "svg", attributes: {}, children: [] },
 *   ],
 * };
 * ```
 */
export interface SvgDocument {
  /**
   * Identifies the document, the top of the tree. Check it to tell a
   * document from a node, as in {@link SvgParent}.
   */
  type: "document";
  /**
   * The `<?xml …?>` declaration at the start of the document.
   *
   * It is a field rather than a node, because it can only appear first.
   * Delete it to leave it out of the output.
   */
  declaration?: SvgXmlDeclaration;
  /**
   * The top-level nodes in source order.
   *
   * Exactly one of them is an {@link SvgElement}, the root element. The others
   * are comments, processing instructions, the doctype and the whitespace
   * between them.
   */
  children: SvgDocumentChild[];
}

/**
 * An element, such as `<circle r="8"/>`.
 *
 * @example
 * ```ts
 * // <circle cx="12" cy="12" r="8"/>
 * const circle: SvgElement = {
 *   type: "element",
 *   name: "circle",
 *   attributes: { cx: "12", cy: "12", r: "8" },
 *   children: [],
 * };
 * ```
 */
export interface SvgElement {
  /**
   * Identifies the node kind. Check it, or call `isElement()`, to narrow a node
   * to this type.
   */
  type: "element";
  /**
   * The qualified name as written in the source, prefix included.
   *
   * @example "svg", "linearGradient", "sodipodi:namedview"
   */
  name: string;
  /**
   * The attributes in source order, keyed by their qualified names.
   *
   * Values are strings with character and entity references decoded:
   * `title="a &amp; b"` becomes `{ title: "a & b" }`. Namespace declarations
   * such as `xmlns:xlink` are ordinary attributes.
   */
  attributes: Record<string, string>;
  /**
   * The child nodes in source order, including whitespace-only text.
   */
  children: SvgNode[];
  /**
   * The source range of the node, present only when it was parsed with
   * `positions: true`.
   */
  position?: SvgPosition;
}

/**
 * Character data, including whitespace between elements.
 *
 * @example
 * ```ts
 * // <text>Hello &amp; welcome</text>
 * const text: SvgText = { type: "text", value: "Hello & welcome" };
 * ```
 */
export interface SvgText {
  /**
   * Identifies the node kind. Check it, or call `isText()`, to narrow a node to
   * this type.
   */
  type: "text";
  /**
   * The text with character and entity references decoded.
   */
  value: string;
  /**
   * The source range of the node, present only when it was parsed with
   * `positions: true`.
   */
  position?: SvgPosition;
}

/**
 * A CDATA section, often used for scripts and styles.
 *
 * @example
 * ```ts
 * // <style><![CDATA[circle > rect { fill: red }]]></style>
 * const cdata: SvgCData = {
 *   type: "cdata",
 *   value: "circle > rect { fill: red }",
 * };
 * ```
 */
export interface SvgCData {
  /**
   * Identifies the node kind. Check it, or call `isCData()`, to narrow a node
   * to this type.
   */
  type: "cdata";
  /**
   * The content between `<![CDATA[` and `]]>`, as written.
   */
  value: string;
  /**
   * The source range of the node, present only when it was parsed with
   * `positions: true`.
   */
  position?: SvgPosition;
}

/**
 * A comment.
 *
 * @example
 * ```ts
 * // <!-- Generator: Sketch -->
 * const comment: SvgComment = { type: "comment", value: " Generator: Sketch " };
 * ```
 */
export interface SvgComment {
  /**
   * Identifies the node kind. Check it, or call `isComment()`, to narrow a node
   * to this type.
   */
  type: "comment";
  /**
   * The content between `<!--` and `-->`, including surrounding spaces.
   */
  value: string;
  /**
   * The source range of the node, present only when it was parsed with
   * `positions: true`.
   */
  position?: SvgPosition;
}

/**
 * A processing instruction.
 *
 * The XML declaration `<?xml …?>` is not one: it is stored in
 * {@link SvgDocument.declaration}.
 *
 * @example
 * ```ts
 * // <?xml-stylesheet href="style.css"?>
 * const instruction: SvgInstruction = {
 *   type: "instruction",
 *   target: "xml-stylesheet",
 *   value: 'href="style.css"',
 * };
 * ```
 */
export interface SvgInstruction {
  /**
   * Identifies the node kind. Check it, or call `isInstruction()`, to narrow a
   * node to this type.
   */
  type: "instruction";
  /**
   * The name right after `<?`.
   */
  target: string;
  /**
   * Everything after the target and the whitespace that follows it, up to
   * `?>`.
   */
  value: string;
  /**
   * The source range of the node, present only when it was parsed with
   * `positions: true`.
   */
  position?: SvgPosition;
}

/**
 * A document type declaration. It can only appear at the top level.
 *
 * @example
 * ```ts
 * // <!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
 * const doctype: SvgDoctype = {
 *   type: "doctype",
 *   value:
 *     'svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"',
 * };
 * ```
 */
export interface SvgDoctype {
  /**
   * Identifies the node kind. Check it, or call `isDoctype()`, to narrow a node
   * to this type.
   */
  type: "doctype";
  /**
   * Everything between `<!DOCTYPE` and the closing `>`, as written, including
   * the internal subset in square brackets.
   */
  value: string;
  /**
   * The source range of the node, present only when it was parsed with
   * `positions: true`.
   */
  position?: SvgPosition;
}

/**
 * A node that can appear inside an element.
 *
 * Unlike {@link SvgDocumentChild}, it can be CDATA but never a doctype.
 */
export type SvgNode =
  SvgElement | SvgText | SvgCData | SvgComment | SvgInstruction;

/**
 * A node that can appear at the top level of a document.
 *
 * Unlike {@link SvgNode}, it can be a doctype but never CDATA.
 */
export type SvgDocumentChild =
  SvgElement | SvgText | SvgComment | SvgInstruction | SvgDoctype;

/**
 * A node that has children: the document or an element.
 *
 * Traversal helpers pass it to callbacks as the parent of the current node.
 */
export type SvgParent = SvgDocument | SvgElement;

/**
 * A node that can appear in any `children` array: {@link SvgNode} or
 * {@link SvgDocumentChild}.
 */
export type SvgChild = SvgNode | SvgDocumentChild;

/**
 * The fields of the XML declaration.
 *
 * @example
 * ```ts
 * // <?xml version="1.0" encoding="UTF-8" standalone="no"?>
 * const declaration: SvgXmlDeclaration = {
 *   version: "1.0",
 *   encoding: "UTF-8",
 *   standalone: "no",
 * };
 * ```
 */
export interface SvgXmlDeclaration {
  /**
   * The XML version, usually `"1.0"`.
   */
  version: string;
  /**
   * The declared encoding, as written. It is informational only: the input of
   * `parse()` is already a decoded string.
   */
  encoding?: string;
  /**
   * The declared standalone status.
   */
  standalone?: "yes" | "no";
}

/**
 * A point in the parsed source.
 *
 * `line` and `column` start at 1 and `offset` at 0, as in `SvgParseError`.
 * Columns and offsets count UTF-16 code units, like string indexes. Line
 * breaks are `\n`, `\r\n` and `\r`.
 */
export interface SvgSourcePoint {
  /**
   * The line, starting at 1.
   */
  line: number;
  /**
   * The column, starting at 1.
   */
  column: number;
  /**
   * The index in the source string, starting at 0.
   */
  offset: number;
}

/**
 * The source range of a node, added by `parse()` with `positions: true`.
 *
 * `start` is the first character of the node and `end` the character after
 * it, so `source.slice(start.offset, end.offset)` is the node as written. An
 * element covers its start tag, its content and its end tag; text covers the
 * text as written, before references are decoded.
 *
 * Positions describe the parsed source only: `stringify()` ignores them, and
 * they are not updated when the tree changes.
 *
 * @example
 * ```ts
 * const source = '<svg>\n  <rect width="10"/>\n</svg>';
 * const [, rect] = getRoot(parse(source, { positions: true })).children;
 * rect.position;
 * // {
 * //   start: { line: 2, column: 3, offset: 8 },
 * //   end: { line: 2, column: 21, offset: 26 },
 * // }
 * ```
 */
export interface SvgPosition {
  /**
   * The first character of the node.
   */
  start: SvgSourcePoint;
  /**
   * The character after the node.
   */
  end: SvgSourcePoint;
}
