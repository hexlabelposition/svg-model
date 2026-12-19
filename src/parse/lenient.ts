import type {
  SvgCData,
  SvgComment,
  SvgDocument,
  SvgElement,
  SvgInstruction,
  SvgText,
} from "../ast";
import {
  replaceInvalidXmlChars,
  isNameStartChar,
  isXmlChar,
  isXmlWhitespace,
  scanName,
} from "../shared";
import { isDeclarationStart, readDeclaration } from "./declaration";
import { readDoctype } from "./doctype";
import {
  Entities,
  predefined,
  readReference,
  scanCharReference,
} from "./entities";
import { SvgParseError } from "./errors";
import { MAX_DEPTH, MAX_INPUT_LENGTH } from "./limits";
import { attributeChunk, setAttribute } from "./parse";
import { Scanner } from "./scanner";

const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/";

/**
 * Namespaces declared for prefixes that are used without a declaration. Other
 * prefixes get a URN of their own.
 */
const knownNamespaces = new Map([
  ["xlink", "http://www.w3.org/1999/xlink"],
  ["svg", "http://www.w3.org/2000/svg"],
]);

interface OpenElement {
  element: SvgElement;
  /**
   * The namespace declarations to restore when the element closes.
   */
  namespaceMark: number;
  /**
   * Whether the element is dropped, as an element after the root is.
   */
  dropped: boolean;
}

/**
 * The state of one `parseLenient` call.
 */
interface State {
  scanner: Scanner;
  document: SvgDocument;
  open: OpenElement[];
  entities: Entities;
  prefixes: string[];
  uris: string[];
  /**
   * Prefixes used without a declaration, declared on the root at the end.
   */
  undeclared: Set<string>;
  root: SvgElement | undefined;
  doctype: boolean;
}

/**
 * Parses SVG markup that may not be well-formed XML, repairing what `parse()`
 * would reject.
 *
 * The result is always a tree that `stringify()` writes and `parse()` reads
 * back unchanged. Well-formed input gives the same tree as `parse()`. Other
 * input is repaired:
 *
 * - Undeclared prefixes, such as `xlink:href` without `xmlns:xlink`, are
 *   declared on the root element.
 * - Unknown entities such as `&nbsp;` and a `&` that starts no reference are
 *   kept as text.
 * - Attribute values may be unquoted or left out, and the first of repeated
 *   attributes is kept.
 * - Unclosed elements are closed, and end tags that match no open element are
 *   skipped.
 * - Unterminated comments and processing instructions run to the end of the
 *   input, and an unterminated CDATA section becomes text; `--` in a comment
 *   becomes `- -`.
 * - Text and elements outside the root element are dropped; the root is the
 *   first element.
 * - Characters not allowed in XML become U+FFFD.
 *
 * Security checks are not relaxed: external entities are never loaded and the
 * resource limits of `parse()` apply. Declared entities are expanded as
 * `parse()` expands them.
 *
 * @example
 * ```ts
 * const document = parseLenient('<svg><use xlink:href="#a"></svg>');
 * stringify(document);
 * // <svg xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"/></svg>
 * ```
 *
 * @throws {SvgParseError} If the input has no element (`MISSING_ROOT`),
 *   exceeds a resource limit, or refers to an external entity or to a declared
 *   entity that contains markup or is itself malformed.
 */
export function parseLenient(input: string): SvgDocument {
  if (typeof input !== "string") {
    throw new TypeError("parseLenient() expects a string");
  }
  if (input.length > MAX_INPUT_LENGTH) {
    new Scanner(input).fail(
      "MAX_INPUT_LENGTH_EXCEEDED",
      `Input is longer than ${String(MAX_INPUT_LENGTH)} characters`,
      MAX_INPUT_LENGTH,
    );
  }

  // Characters not allowed in XML, lone surrogates included, become U+FFFD.
  // The length stays the same, so offsets in errors still point into the
  // input.
  const scanner: Scanner = new Scanner(replaceInvalidXmlChars(input));
  if (scanner.peek() === 0xfeff) scanner.pos = 1;

  const state: State = {
    scanner,
    document: { type: "document", children: [] },
    open: [],
    entities: new Entities(),
    prefixes: [],
    uris: [],
    undeclared: new Set(),
    root: undefined,
    doctype: false,
  };

  if (isDeclarationStart(scanner)) readMisplacedDeclaration(state);

  const length = scanner.input.length;
  while (scanner.pos < length) {
    if (scanner.peek() === 0x3c) readMarkup(state);
    else add(state, { type: "text", value: readText(state) });
  }

  const root = state.root;
  if (root === undefined) {
    scanner.fail("MISSING_ROOT", "The document has no root element");
  }
  for (const prefix of state.undeclared) {
    setAttribute(
      root.attributes,
      `xmlns:${prefix}`,
      knownNamespaces.get(prefix) ?? undeclaredNamespace(prefix),
    );
  }
  return state.document;
}

/**
 * The namespace declared for an undeclared prefix that is not known.
 */
function undeclaredNamespace(prefix: string): string {
  return `urn:svg-model:undeclared:${prefix}`;
}

/**
 * Adds a node to the open element, or to the document outside the root.
 * Adjacent text is joined, as `parse()` would read it back.
 */
function add(
  state: State,
  node: SvgElement | SvgText | SvgComment | SvgInstruction | SvgCData,
): void {
  const parent = state.open.at(-1)?.element;
  if (node.type === "text" && node.value === "") return;

  if (parent !== undefined) {
    const last = parent.children.at(-1);
    if (node.type === "text" && last?.type === "text") last.value += node.value;
    else parent.children.push(node);
    return;
  }

  // Outside the root, only whitespace, comments and processing instructions
  // are kept.
  const children = state.document.children;
  if (node.type === "text") {
    if (!isDocumentWhitespace(node.value)) return;
    const last = children.at(-1);
    if (last?.type === "text") last.value += node.value;
    else children.push(node);
  } else if (node.type === "comment" || node.type === "instruction") {
    children.push(node);
  }
}

function isDocumentWhitespace(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    if (!isXmlWhitespace(text.charCodeAt(index))) return false;
  }
  return true;
}

/**
 * Reads text up to the next `<`, decoding references inside elements.
 */
function readText(state: State): string {
  const { scanner } = state;
  const input = scanner.input;
  const end = nextIndex(input, "<", scanner.pos);

  if (state.open.length === 0) {
    const value = scanner.slice(scanner.pos, end);
    scanner.pos = end;
    return value;
  }

  let value = "";
  let chunkStart = scanner.pos;
  while (scanner.pos < end) {
    if (input.charCodeAt(scanner.pos) === 0x26) {
      value += scanner.slice(chunkStart, scanner.pos);
      value += readReferenceLenient(state, false);
      chunkStart = scanner.pos;
    } else {
      scanner.pos++;
    }
  }
  return value + scanner.slice(chunkStart, end);
}

/**
 * Reads a reference at `&`. A `&` that starts no well-formed reference and a
 * reference to an unknown entity are kept as text; a character reference to a
 * character not allowed in XML gives U+FFFD.
 */
function readReferenceLenient(state: State, inAttribute: boolean): string {
  const { scanner, entities } = state;
  const input = scanner.input;
  const start = scanner.pos;

  if (input.charCodeAt(start + 1) === 0x23) {
    const reference = scanCharReference(input, start);
    if (reference === undefined) {
      scanner.pos++;
      return "&";
    }
    scanner.pos = reference.end;
    return isXmlChar(reference.code)
      ? String.fromCodePoint(reference.code)
      : "\uFFFD";
  }

  const nameEnd = scanName(input, start + 1);
  if (nameEnd === start + 1 || input.charCodeAt(nameEnd) !== 0x3b) {
    scanner.pos++;
    return "&";
  }
  const name = input.slice(start + 1, nameEnd);
  const builtIn = predefined.get(name);
  if (builtIn !== undefined) {
    scanner.pos = nameEnd + 1;
    return builtIn;
  }
  if (entities.has(name)) return readReference(scanner, entities, inAttribute);
  scanner.pos = nameEnd + 1;
  return input.slice(start, nameEnd + 1);
}

/**
 * Reads what starts with `<`: a tag, a comment, a CDATA section, a doctype or
 * a processing instruction. A `<` that starts none of them is text.
 */
function readMarkup(state: State): void {
  const { scanner } = state;
  const input = scanner.input;
  const next = input.charCodeAt(scanner.pos + 1);

  if (next === 0x2f) {
    readEndTag(state);
  } else if (next === 0x21) {
    readDeclarationMarkup(state);
  } else if (next === 0x3f) {
    if (isDeclarationStart(scanner)) readMisplacedDeclaration(state);
    else readInstruction(state);
  } else if (isNameStartChar(input.codePointAt(scanner.pos + 1) ?? 0)) {
    readStartTag(state);
  } else {
    scanner.pos++;
    add(state, { type: "text", value: "<" });
  }
}

/**
 * Reads `<!…>`: a comment, a CDATA section or a doctype. Other markup is
 * dropped.
 */
function readDeclarationMarkup(state: State): void {
  const { scanner } = state;
  const input = scanner.input;
  const start = scanner.pos;

  if (scanner.startsWith("<!--")) {
    let valueEnd: number;
    if (input.startsWith(">", start + 4)) {
      valueEnd = start + 4;
      scanner.pos = start + 5;
    } else if (input.startsWith("->", start + 4)) {
      valueEnd = start + 4;
      scanner.pos = start + 6;
    } else {
      valueEnd = nextIndex(input, "-->", start + 4);
      scanner.pos = Math.min(valueEnd + 3, input.length);
    }
    add(state, {
      type: "comment",
      value: repairComment(scanner.slice(start + 4, valueEnd)),
    });
    return;
  }

  if (scanner.startsWith("<![CDATA[")) {
    const end = input.indexOf("]]>", start + 9);
    if (end === -1) {
      // Written back as CDATA, a value that ends with `]` would read back
      // shorter, so an unterminated section becomes text.
      scanner.pos = input.length;
      add(state, {
        type: "text",
        value: scanner.slice(start + 9, input.length),
      });
    } else {
      scanner.pos = end + 3;
      add(state, { type: "cdata", value: scanner.slice(start + 9, end) });
    }
    return;
  }

  if (input.slice(start, start + 9).toUpperCase() === "<!DOCTYPE") {
    if (!state.doctype && state.root === undefined) {
      const result = attempt(scanner, () => readDoctype(scanner));
      if (result !== undefined) {
        state.document.children.push(result.doctype);
        state.entities = result.entities;
        state.doctype = true;
        return;
      }
    }
    skipDoctype(scanner);
    return;
  }

  scanner.pos = Math.min(nextIndex(input, ">", start) + 1, input.length);
}

/**
 * Makes a comment writable: `--` becomes `- -`, and a trailing `-` is
 * followed by a space.
 */
function repairComment(value: string): string {
  const repaired = value.replace(/-(?=-)/g, "- ");
  return repaired.endsWith("-") ? `${repaired} ` : repaired;
}

/**
 * Skips a doctype that is malformed or not allowed where it is, with its
 * internal subset.
 */
function skipDoctype(scanner: Scanner): void {
  const input = scanner.input;
  let depth = 0;
  let index = scanner.pos + 9;
  while (index < input.length) {
    const char = input.charCodeAt(index++);
    if (char === 0x5b) depth++;
    else if (char === 0x5d) depth--;
    else if (char === 0x3e && depth <= 0) break;
  }
  scanner.pos = index;
}

/**
 * Runs a reader of `parse()` and returns its result, or `undefined` after a
 * syntax error, with the position restored. Other errors, such as limits,
 * are thrown.
 */
function attempt<T>(scanner: Scanner, read: () => T): T | undefined {
  const start = scanner.pos;
  try {
    return read();
  } catch (error) {
    if (
      error instanceof SvgParseError &&
      (error.code === "MALFORMED_XML" || error.code === "UNSUPPORTED_ENTITY")
    ) {
      scanner.pos = start;
      return undefined;
    }
    throw error;
  }
}

/**
 * Reads `<?xml …?>` where it is allowed: first in the document, after
 * whitespace at most. Elsewhere, or when malformed, it is dropped.
 */
function readMisplacedDeclaration(state: State): void {
  const { scanner, document } = state;
  const first =
    document.declaration === undefined &&
    document.children.every((child) => child.type === "text");
  if (first) {
    const declaration = attempt(scanner, () => readDeclaration(scanner));
    if (declaration !== undefined) {
      document.declaration = declaration;
      return;
    }
  }
  skipInstruction(scanner);
}

/**
 * Reads `<?target value?>`. One with a target that is not a name without a
 * colon, or that is `xml`, is dropped.
 */
function readInstruction(state: State): void {
  const { scanner } = state;
  const input = scanner.input;
  const targetStart = scanner.pos + 2;
  const targetEnd = scanName(input, targetStart);
  const target = input.slice(targetStart, targetEnd);

  if (target === "" || target.includes(":") || target.toLowerCase() === "xml") {
    skipInstruction(scanner);
    return;
  }

  let valueStart = targetEnd;
  while (isXmlWhitespace(input.charCodeAt(valueStart))) valueStart++;
  const end = nextIndex(input, "?>", valueStart);
  scanner.pos = Math.min(end + 2, input.length);
  add(state, {
    type: "instruction",
    target,
    value: scanner.slice(valueStart, end),
  });
}

/**
 * Skips a processing instruction up to `?>`, or up to `>` if there is no
 * `?>`.
 */
function skipInstruction(scanner: Scanner): void {
  const input = scanner.input;
  let end = input.indexOf("?>", scanner.pos + 2);
  if (end === -1) end = nextIndex(input, ">", scanner.pos + 2) - 1;
  scanner.pos = Math.min(end + 2, input.length);
}

/**
 * Reads `</name …>` and closes the innermost open element of that name, with
 * the elements inside it. An end tag that matches no open element is skipped.
 */
function readEndTag(state: State): void {
  const { scanner, open } = state;
  const input = scanner.input;
  const nameStart = scanner.pos + 2;
  const name = input.slice(nameStart, scanName(input, nameStart));
  scanner.pos = Math.min(nextIndex(input, ">", nameStart) + 1, input.length);
  if (name === "") return;

  for (let index = open.length - 1; index >= 0; index--) {
    const current = open[index];
    if (current?.element.name === name) {
      resetNamespaces(state, current.namespaceMark);
      open.length = index;
      return;
    }
  }
}

/**
 * Reads a start tag or an empty-element tag. A tag whose name is not a valid
 * qualified name is text.
 */
function readStartTag(state: State): void {
  const { scanner, open } = state;
  const input = scanner.input;
  const start = scanner.pos;
  const nameEnd = scanName(input, start + 1);
  const name = input.slice(start + 1, nameEnd);
  const colon = qualifiedNameColon(name);

  if (colon === -2 || name.startsWith("xmlns:")) {
    scanner.pos++;
    add(state, { type: "text", value: "<" });
    return;
  }
  if (open.length >= MAX_DEPTH) {
    scanner.fail(
      "MAX_DEPTH_EXCEEDED",
      `Elements are nested deeper than ${String(MAX_DEPTH)} levels`,
    );
  }

  const parent = open.at(-1);
  const dropped =
    parent === undefined ? state.root !== undefined : parent.dropped;
  const namespaceMark = state.prefixes.length;
  scanner.pos = nameEnd;
  const attributes: Record<string, string> = {};
  // Prefixed attribute names, checked once all declarations of the tag are
  // known.
  const prefixed: string[] = [];
  let selfClosing = false;

  for (;;) {
    scanner.skipWhitespace();
    const char = scanner.peek();

    if (Number.isNaN(char)) break;
    if (char === 0x3e) {
      scanner.pos++;
      break;
    }
    if (char === 0x2f) {
      scanner.pos++;
      if (scanner.peek() === 0x3e) {
        scanner.pos++;
        selfClosing = true;
        break;
      }
      continue;
    }

    const attributeEnd = scanName(input, scanner.pos);
    if (attributeEnd === scanner.pos) {
      scanner.pos += (input.codePointAt(scanner.pos) ?? 0) > 0xffff ? 2 : 1;
      continue;
    }
    const attribute = input.slice(scanner.pos, attributeEnd);
    scanner.pos = attributeEnd;
    scanner.skipWhitespace();
    let value = "";
    if (scanner.peek() === 0x3d) {
      scanner.pos++;
      scanner.skipWhitespace();
      value = readAttributeValue(state);
    }

    if (
      Object.hasOwn(attributes, attribute) ||
      qualifiedNameColon(attribute) === -2 ||
      !declare(state, attribute, value)
    ) {
      continue;
    }
    setAttribute(attributes, attribute, value);
    if (attribute.includes(":") && !attribute.startsWith("xmlns:")) {
      prefixed.push(attribute);
    }
  }

  if (!dropped) {
    if (colon !== -1) resolve(state, name.slice(0, colon));
    checkAttributes(state, attributes, prefixed);
  }

  const element: SvgElement = {
    type: "element",
    name,
    attributes,
    children: [],
  };
  if (parent === undefined && !dropped) {
    state.root = element;
    state.document.children.push(element);
  } else if (parent !== undefined && !dropped) {
    parent.element.children.push(element);
  }

  if (selfClosing) resetNamespaces(state, namespaceMark);
  else open.push({ element, namespaceMark, dropped });
}

/**
 * Returns the index of the colon in a qualified name, -1 if it has none, or
 * -2 if it is not a valid qualified name, such as `a:b:c` or `a:`.
 */
function qualifiedNameColon(name: string): number {
  const colon = name.indexOf(":");
  if (colon === -1) return -1;
  const local = name.codePointAt(colon + 1);
  if (
    colon === 0 ||
    local === undefined ||
    !isNameStartChar(local) ||
    name.includes(":", colon + 1)
  ) {
    return -2;
  }
  return colon;
}

/**
 * Handles an `xmlns` or `xmlns:prefix` attribute and returns whether it is
 * kept. Declarations that `parse()` rejects are dropped; other attributes are
 * always kept.
 */
function declare(state: State, name: string, uri: string): boolean {
  if (name === "xmlns") {
    return uri !== XML_NAMESPACE && uri !== XMLNS_NAMESPACE;
  }
  if (!name.startsWith("xmlns:")) return true;

  const prefix = name.slice(6);
  if (
    prefix === "xmlns" ||
    uri === "" ||
    (prefix === "xml") !== (uri === XML_NAMESPACE) ||
    uri === XMLNS_NAMESPACE
  ) {
    return false;
  }
  state.prefixes.push(prefix);
  state.uris.push(uri);
  return true;
}

function resetNamespaces(state: State, mark: number): void {
  state.prefixes.length = mark;
  state.uris.length = mark;
}

/**
 * Returns the namespace of a prefix. A prefix without a declaration in scope
 * is recorded, to be declared on the root, and gets the namespace it will be
 * declared with.
 */
function resolve(state: State, prefix: string): string {
  if (prefix === "xml") return XML_NAMESPACE;
  for (let index = state.prefixes.length - 1; index >= 0; index--) {
    if (state.prefixes[index] === prefix) return state.uris[index] ?? "";
  }
  state.undeclared.add(prefix);
  return knownNamespaces.get(prefix) ?? undeclaredNamespace(prefix);
}

/**
 * Resolves the prefixes of attribute names and drops an attribute that has
 * the same local name in the same namespace as an earlier one.
 */
function checkAttributes(
  state: State,
  attributes: Record<string, string>,
  prefixed: string[],
): void {
  const seen = new Set<string>();
  for (const name of prefixed) {
    const colon = name.indexOf(":");
    const key = `${resolve(state, name.slice(0, colon))} ${name.slice(colon + 1)}`;
    if (seen.has(key)) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete attributes[name];
    } else {
      seen.add(key);
    }
  }
}

/**
 * Reads an attribute value: quoted, or unquoted up to whitespace or `>`. A
 * quoted value without its closing quote ends at the next `>`.
 */
function readAttributeValue(state: State): string {
  const { scanner } = state;
  const input = scanner.input;
  const quote = scanner.peek();
  let start: number;
  let end: number;
  let after: number;

  if (quote === 0x22 || quote === 0x27) {
    start = scanner.pos + 1;
    end = input.indexOf(quote === 0x22 ? '"' : "'", start);
    if (end === -1) {
      end = nextIndex(input, ">", start);
      after = end;
    } else {
      after = end + 1;
    }
  } else {
    start = scanner.pos;
    end = start;
    while (end < input.length) {
      const char = input.charCodeAt(end);
      if (isXmlWhitespace(char) || char === 0x3e) break;
      end++;
    }
    after = end;
  }

  let value = "";
  let chunkStart = start;
  let whitespace = false;
  scanner.pos = start;
  while (scanner.pos < end) {
    const char = input.charCodeAt(scanner.pos);
    if (char === 0x26) {
      value += attributeChunk(input, chunkStart, scanner.pos, whitespace);
      whitespace = false;
      value += readReferenceLenient(state, true);
      chunkStart = scanner.pos;
    } else {
      if (char === 0x9 || char === 0xa || char === 0xd) whitespace = true;
      scanner.pos++;
    }
  }
  scanner.pos = after;
  return value + attributeChunk(input, chunkStart, end, whitespace);
}

/**
 * Returns the index of `text` at or after `from`, or the end of the input.
 */
function nextIndex(input: string, text: string, from: number): number {
  const index = input.indexOf(text, from);
  return index === -1 ? input.length : index;
}
