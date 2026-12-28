import type {
  SvgChild,
  SvgDocument,
  SvgElement,
  SvgXmlDeclaration,
} from "../ast";
import {
  hasElementOnlyContent,
  isEncodingName,
  isXmlVersion,
  isXmlWhitespace,
  scanName,
} from "../shared";
import { checkRaw, escapeAttribute, escapeText } from "./escape";

/**
 * Options of `stringify()`.
 */
export interface StringifyOptions {
  /**
   * Puts each element, comment and processing instruction of element-only
   * content on its own line, indented, in place of the whitespace-only text
   * there. Content where whitespace may be drawn or read is written as it is,
   * by the rules of `removeFormattingWhitespace`. Defaults to `false`.
   */
  pretty?: boolean;
  /**
   * The number of spaces per level of indentation with `pretty`, a
   * non-negative integer. Defaults to `2`; ignored without `pretty`.
   */
  indent?: number;
}

/**
 * Indentation with `pretty`: the step per level and that of the current line.
 */
interface Format {
  step: string;
  prefix: string;
}

/**
 * Writes a document or a single node as SVG markup.
 *
 * By default the tree is written as it is: no indentation is added and no
 * whitespace is removed. With `pretty: true`, the whitespace-only text of
 * element-only content is replaced by line breaks and indentation, and the
 * top-level nodes are put on lines of their own; text, and content where
 * whitespace may be drawn or read, such as `<text>` or `xml:space="preserve"`,
 * is never changed. Text and attribute values are escaped where needed, attributes are
 * written in double quotes, and elements without children are written as
 * `<name/>`. For any document from `parse()`, `parse(stringify(document))` is
 * deeply equal to `document`.
 *
 * Trees built or edited by hand are checked, so the output is always
 * well-formed XML that `parse()` reads back to the same tree.
 *
 * @example
 * ```ts
 * const document = parse('<svg viewBox="0 0 24 24"><circle r="8"/></svg>');
 * getRoot(document).attributes.fill = "currentColor";
 * stringify(document);
 * // '<svg viewBox="0 0 24 24" fill="currentColor"><circle r="8"/></svg>'
 *
 * // A single element, without anything around the root.
 * stringify(getRoot(document));
 *
 * stringify(parse("<svg><g><rect/></g></svg>"), { pretty: true });
 * // <svg>
 * //   <g>
 * //     <rect/>
 * //   </g>
 * // </svg>
 * ```
 *
 * @throws {TypeError} If the tree cannot be written so that it reads back the
 *   same: a name that is not a valid XML name, a character not allowed in
 *   XML, `--` in a comment, `]]>` in CDATA, `?>` in a processing instruction,
 *   text other than spaces, tabs and line feeds outside the root element, or a document without
 *   exactly one root element.
 * @throws {RangeError} If `indent` is not a non-negative integer.
 */
export function stringify(
  node: SvgDocument | SvgChild,
  options: StringifyOptions = {},
): string {
  const format =
    options.pretty === true
      ? { step: " ".repeat(indentOf(options)), prefix: "" }
      : undefined;
  return node.type === "document"
    ? writeDocument(node, format)
    : writeChild(node, "", format);
}

function indentOf(options: StringifyOptions): number {
  const indent = options.indent ?? 2;
  if (!Number.isInteger(indent) || indent < 0) {
    throw new RangeError(
      `indent must be a non-negative integer, got ${String(indent)}`,
    );
  }
  return indent;
}

function writeDocument(document: SvgDocument, format?: Format): string {
  let output =
    document.declaration === undefined
      ? ""
      : writeDeclaration(document.declaration);
  let root = false;

  for (const child of document.children) {
    if (child.type === "element") {
      if (root) throw new TypeError("Document has more than one root element");
      root = true;
    } else if (child.type === "doctype" && root) {
      throw new TypeError("The doctype must come before the root element");
    } else if (child.type === "text" && !isDocumentWhitespace(child.value)) {
      throw new TypeError(
        "Text outside the root element must be spaces, tabs or line feeds",
      );
    }
    if (format === undefined) {
      output = writeChild(child, output);
    } else if (child.type !== "text") {
      // Each top-level node on its own line, in place of the text between.
      output = writeChild(child, output === "" ? "" : `${output}\n`, format);
    }
  }

  if (!root) throw new TypeError("Document has no root element");
  return output;
}

function writeDeclaration(declaration: SvgXmlDeclaration): string {
  const { version, encoding } = declaration;
  // Typed as a string, since hand-built trees can hold any value.
  const standalone: string | undefined = declaration.standalone;
  if (!isXmlVersion(version)) {
    throw new TypeError(`Invalid XML version ${JSON.stringify(version)}`);
  }
  let output = `<?xml version="${version}"`;

  if (encoding !== undefined) {
    if (!isEncodingName(encoding)) {
      throw new TypeError(`Invalid encoding name ${JSON.stringify(encoding)}`);
    }
    output += ` encoding="${encoding}"`;
  }
  if (standalone !== undefined) {
    if (standalone !== "yes" && standalone !== "no") {
      throw new TypeError("standalone must be 'yes' or 'no'");
    }
    output += ` standalone="${standalone}"`;
  }

  return `${output}?>`;
}

/**
 * Appends a node to `output` and returns the result. With `format`, an
 * element with element-only content is written on indented lines.
 */
function writeChild(node: SvgChild, output: string, format?: Format): string {
  switch (node.type) {
    case "element":
      return writeElement(node, output, format);
    case "text":
      return output + escapeText(node.value);
    case "cdata":
      checkRaw(node.value, "CDATA section");
      if (node.value.includes("]]>")) {
        throw new TypeError("A CDATA section cannot contain ']]>'");
      }
      return `${output}<![CDATA[${node.value}]]>`;
    case "comment":
      checkRaw(node.value, "comment");
      if (node.value.includes("--") || node.value.endsWith("-")) {
        throw new TypeError("A comment cannot contain '--' or end with '-'");
      }
      return `${output}<!--${node.value}-->`;
    case "instruction":
      return output + writeInstruction(node.target, node.value);
    case "doctype":
      checkRaw(node.value, "doctype");
      return `${output}<!DOCTYPE ${node.value}>`;
    default:
      throw new TypeError(
        `Unknown node type ${JSON.stringify((node as { type: unknown }).type)}`,
      );
  }
}

function writeElement(
  element: SvgElement,
  output: string,
  format: Format | undefined,
): string {
  checkName(element.name, "element");
  let result = `${output}<${element.name}`;

  for (const name of Object.keys(element.attributes)) {
    const value = element.attributes[name];
    checkName(name, "attribute");
    if (typeof value !== "string") {
      throw new TypeError(`Value of attribute '${name}' must be a string`);
    }
    result += ` ${name}="${escapeAttribute(value)}"`;
  }

  if (format !== undefined && hasElementOnlyContent(element)) {
    // All text here is whitespace, replaced by the line breaks below.
    const children = element.children.filter((node) => node.type !== "text");
    if (children.length === 0) return `${result}/>`;
    const inner: Format = {
      step: format.step,
      prefix: format.prefix + format.step,
    };
    result += ">";
    for (const child of children) {
      result = writeChild(child, `${result}\n${inner.prefix}`, inner);
    }
    return `${result}\n${format.prefix}</${element.name}>`;
  }

  if (element.children.length === 0) return `${result}/>`;

  // Content that is not element-only is written as it is, descendants
  // included, since whitespace in them may be drawn too.
  result += ">";
  for (const child of element.children) result = writeChild(child, result);
  return `${result}</${element.name}>`;
}

function writeInstruction(target: string, value: string): string {
  checkName(target, "processing instruction target");
  if (target.toLowerCase() === "xml") {
    throw new TypeError("A processing instruction target cannot be 'xml'");
  }
  if (value === "") return `<?${target}?>`;

  checkRaw(value, "processing instruction");
  if (value.includes("?>")) {
    throw new TypeError("A processing instruction cannot contain '?>'");
  }
  if (isXmlWhitespace(value.charCodeAt(0))) {
    throw new TypeError(
      "A processing instruction value cannot start with whitespace",
    );
  }
  return `<?${target} ${value}?>`;
}

/**
 * Names known to be valid. Documents repeat a few names many times, and a set
 * lookup is faster than scanning the name again. Validity depends on the name
 * only, so the cache never changes a result; it is cleared when full, so
 * arbitrary names cannot grow it without bound.
 */
const validNames = new Set<string>();
const MAX_VALID_NAMES = 1024;

function checkName(name: string, kind: string): void {
  if (validNames.has(name)) return;
  if (name === "" || scanName(name, 0) !== name.length) {
    throw new TypeError(`Invalid ${kind} name ${JSON.stringify(name)}`);
  }
  if (validNames.size >= MAX_VALID_NAMES) validNames.clear();
  validNames.add(name);
}

/**
 * Checks that text can stand outside the root element. `\r` is not allowed:
 * `parse()` would turn it into `\n`, and the reference `&#13;` is not allowed
 * there.
 */
function isDocumentWhitespace(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const char = text.charCodeAt(index);
    if (char !== 0x20 && char !== 0x9 && char !== 0xa) return false;
  }
  return true;
}
