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
import {
  reportRepairs,
  type FoundRepair,
  type SvgRepair,
  type SvgRepairCode,
} from "./repairs";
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

/**
 * Options of `parseLenient()`.
 */
export interface ParseLenientOptions {
  /**
   * Called for each repair, in the order of the input, once parsing is done:
   * not at all for well-formed input, nor when `parseLenient()` throws.
   */
  onRepair?: (repair: SvgRepair) => void;
}

export interface OpenElement {
  element: SvgElement;
  /**
   * Where the start tag begins.
   */
  offset: number;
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
export interface State {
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
  /**
   * What was repaired, or `undefined` when nobody asks.
   */
  repairs: FoundRepair[] | undefined;
  /**
   * Whether the start tag being read is that of a dropped element.
   */
  dropping: boolean;
}

/**
 * Records a repair, unless it is in an element that is dropped as a whole.
 */
export function report(
  state: State,
  code: SvgRepairCode,
  offset: number,
  name?: string,
): void {
  if (
    state.repairs === undefined ||
    state.dropping ||
    state.open.at(-1)?.dropped === true
  ) {
    return;
  }
  state.repairs.push(
    name === undefined || name === ""
      ? { code, offset }
      : { code, name, offset },
  );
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
 * With `onRepair`, each repair is reported ({@link SvgRepair}). Input that
 * `parse()` accepts has none, and other input at least one.
 *
 * @example
 * ```ts
 * const document = parseLenient('<svg><use xlink:href="#a"></svg>');
 * stringify(document);
 * // <svg xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"/></svg>
 *
 * const repairs: SvgRepair[] = [];
 * parseLenient("<svg><g></svg>", {
 *   onRepair: (repair) => repairs.push(repair),
 * });
 * // [{ code: "UNCLOSED_ELEMENT", name: "g", line: 1, column: 6, offset: 5 }]
 * ```
 *
 * @throws {SvgParseError} If the input has no element (`MISSING_ROOT`),
 *   exceeds a resource limit, or refers to an external entity or to a declared
 *   entity that contains markup or is itself malformed.
 */
export function parseLenient(
  input: string,
  options: ParseLenientOptions = {},
): SvgDocument {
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
    repairs: options.onRepair && [],
    dropping: false,
  };
  if (state.repairs !== undefined && scanner.input !== input) {
    for (let index = 0; index < input.length; index++) {
      if (input.charCodeAt(index) !== scanner.input.charCodeAt(index)) {
        report(state, "INVALID_CHARACTER", index);
      }
    }
  }

  if (isDeclarationStart(scanner)) readDeclarationLenient(state, true);

  const length = scanner.input.length;
  while (scanner.pos < length) {
    const offset = scanner.pos;
    if (scanner.peek() === 0x3c) readMarkup(state);
    else add(state, { type: "text", value: readText(state) }, offset);
  }
  closeElements(state, 0);

  const root = state.root;
  if (root === undefined) {
    scanner.fail("MISSING_ROOT", "The document has no root element");
  }
  declareUndeclared(state, root);
  if (options.onRepair !== undefined && state.repairs !== undefined) {
    reportRepairs(input, state.repairs, options.onRepair);
  }
  return state.document;
}

/**
 * Closes the open elements from an index on, which have no end tag.
 */
function closeElements({ open, repairs }: State, from: number): void {
  if (repairs !== undefined) {
    for (const { element, offset, dropped } of open.slice(from)) {
      if (dropped) continue;
      repairs.push({ code: "UNCLOSED_ELEMENT", name: element.name, offset });
    }
  }
  open.length = Math.min(open.length, from);
}

/**
 * Declares the prefixes that were used without a declaration on the root.
 */
export function declareUndeclared(state: State, root: SvgElement): void {
  for (const prefix of state.undeclared) {
    setAttribute(
      root.attributes,
      `xmlns:${prefix}`,
      knownNamespaces.get(prefix) ?? undeclaredNamespace(prefix),
    );
  }
}

/**
 * The namespace declared for an undeclared prefix that is not known.
 */
function undeclaredNamespace(prefix: string): string {
  return `urn:svg-model:undeclared:${prefix}`;
}

/**
 * Adds a node to the open element, or to the document outside the root.
 * Adjacent text is joined, as `parse()` would read it back. `offset` is where
 * the node starts.
 */
export function add(
  state: State,
  node: SvgText | SvgComment | SvgInstruction | SvgCData,
  offset: number,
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
    if (!isDocumentWhitespace(node.value)) {
      report(state, "DROPPED_CONTENT", offset);
      return;
    }
    const last = children.at(-1);
    if (last?.type === "text") last.value += node.value;
    else children.push(node);
  } else if (node.type === "cdata") {
    report(state, "DROPPED_CONTENT", offset);
  } else {
    children.push(node);
  }
}

/**
 * Reads a `<` that starts no markup as text.
 */
export function addLessThan(state: State): void {
  const offset = state.scanner.pos++;
  // Outside the root, it is dropped, which add() reports.
  if (state.open.length > 0) report(state, "INVALID_TEXT", offset);
  add(state, { type: "text", value: "<" }, offset);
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

  if (state.repairs !== undefined) {
    let index = scanner.next("]]>", scanner.pos);
    while (index < end) {
      report(state, "INVALID_TEXT", index);
      index = scanner.next("]]>", index + 1);
    }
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
      report(state, "INVALID_REFERENCE", start);
      scanner.pos++;
      return "&";
    }
    scanner.pos = reference.end;
    if (isXmlChar(reference.code)) return String.fromCodePoint(reference.code);
    report(state, "INVALID_REFERENCE", start);
    return "\uFFFD";
  }

  const nameEnd = scanName(input, start + 1);
  if (nameEnd === start + 1 || input.charCodeAt(nameEnd) !== 0x3b) {
    report(state, "INVALID_REFERENCE", start);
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
  report(state, "UNDEFINED_ENTITY", start, name);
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
    if (isDeclarationStart(scanner)) readDeclarationLenient(state, false);
    else readInstruction(state);
  } else if (isNameStartChar(input.codePointAt(scanner.pos + 1) ?? 0)) {
    readStartTag(state);
  } else {
    addLessThan(state);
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
      report(state, "INVALID_COMMENT", start);
    } else if (input.startsWith("->", start + 4)) {
      valueEnd = start + 4;
      scanner.pos = start + 6;
      report(state, "INVALID_COMMENT", start);
    } else {
      valueEnd = nextIndex(input, "-->", start + 4);
      scanner.pos = Math.min(valueEnd + 3, input.length);
      if (valueEnd === input.length) {
        report(state, "UNTERMINATED_MARKUP", start);
      }
    }
    const written = scanner.slice(start + 4, valueEnd);
    const value = repairComment(written);
    if (value !== written) report(state, "INVALID_COMMENT", start);
    add(state, { type: "comment", value }, start);
    return;
  }

  if (scanner.startsWith("<![CDATA[")) {
    const end = input.indexOf("]]>", start + 9);
    if (end === -1) {
      // Written back as CDATA, a value that ends with `]` would read back
      // shorter, so an unterminated section becomes text.
      scanner.pos = input.length;
      report(state, "UNTERMINATED_MARKUP", start);
      const value = scanner.slice(start + 9, input.length);
      add(state, { type: "text", value }, start);
    } else {
      scanner.pos = end + 3;
      const value = scanner.slice(start + 9, end);
      add(state, { type: "cdata", value }, start);
    }
    return;
  }

  if (input.slice(start, start + 9).toUpperCase() === "<!DOCTYPE") {
    if (!state.doctype && state.root === undefined) {
      const result = attempt(scanner, () => readDoctype(scanner));
      if (result !== undefined) {
        // In lowercase, as in HTML.
        if (!input.startsWith("<!DOCTYPE", start)) {
          report(state, "INVALID_MARKUP", start);
        }
        state.document.children.push(result.doctype);
        state.entities = result.entities;
        state.doctype = true;
        return;
      }
    }
    report(state, "DROPPED_MARKUP", start);
    skipDoctype(scanner);
    return;
  }

  report(state, "DROPPED_MARKUP", start);
  scanner.pos = Math.min(nextIndex(input, ">", start) + 1, input.length);
}

/**
 * Makes a comment writable: `--` becomes `- -`, and a trailing `-` is
 * followed by a space.
 */
export function repairComment(value: string): string {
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
 *
 * @param atStart - Whether it is where `parse()` allows it.
 */
function readDeclarationLenient(state: State, atStart: boolean): void {
  const { scanner, document } = state;
  const start = scanner.pos;
  const first =
    document.declaration === undefined &&
    document.children.every((child) => child.type === "text");
  if (first) {
    const declaration = attempt(scanner, () => readDeclaration(scanner));
    if (declaration !== undefined) {
      document.declaration = declaration;
      if (!atStart) report(state, "INVALID_MARKUP", start);
      return;
    }
  }
  report(state, "DROPPED_MARKUP", start);
  skipInstruction(scanner);
}

/**
 * Reads `<?target value?>`. One with a target that is not a name without a
 * colon, or that is `xml`, is dropped.
 */
function readInstruction(state: State): void {
  const { scanner } = state;
  const input = scanner.input;
  const start = scanner.pos;
  const targetStart = start + 2;
  const targetEnd = scanName(input, targetStart);
  const target = input.slice(targetStart, targetEnd);

  if (target === "" || target.includes(":") || target.toLowerCase() === "xml") {
    report(state, "DROPPED_MARKUP", start);
    skipInstruction(scanner);
    return;
  }

  let valueStart = targetEnd;
  while (isXmlWhitespace(input.charCodeAt(valueStart))) valueStart++;
  const end = nextIndex(input, "?>", valueStart);
  scanner.pos = Math.min(end + 2, input.length);
  if (end === input.length) {
    report(state, "UNTERMINATED_MARKUP", start);
  } else if (valueStart === targetEnd && end !== targetEnd) {
    // No whitespace after the target.
    report(state, "INVALID_MARKUP", start);
  }
  const value = scanner.slice(valueStart, end);
  add(state, { type: "instruction", target, value }, start);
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
  const start = scanner.pos;
  const nameStart = start + 2;
  const name = input.slice(nameStart, scanName(input, nameStart));
  scanner.pos = nameStart + name.length;
  scanner.skipWhitespace();
  const end = nextIndex(input, ">", scanner.pos);
  const isWellFormed = scanner.pos === end;
  scanner.pos = Math.min(end + 1, input.length);

  for (let index = open.length - 1; index >= 0; index--) {
    const current = open[index];
    if (current?.element.name === name) {
      if (end === input.length) {
        report(state, "UNTERMINATED_MARKUP", start, name);
      } else if (!isWellFormed) {
        report(state, "INVALID_MARKUP", start, name);
      }
      resetNamespaces(state, current.namespaceMark);
      closeElements(state, index + 1);
      open.length = index;
      return;
    }
  }
  report(state, "UNMATCHED_END_TAG", start, name);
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
    addLessThan(state);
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
  if (parent === undefined && dropped) {
    report(state, "DROPPED_CONTENT", start, name);
  }
  state.dropping = dropped;
  const namespaceMark = state.prefixes.length;
  scanner.pos = nameEnd;
  const attributes: Record<string, string> = {};
  // Prefixed attribute names with their offsets, checked once all
  // declarations of the tag are known.
  const prefixed: [string, number][] = [];
  let selfClosing = false;
  // The end of the last skipped characters, so that a run is reported once.
  let skipped = -1;

  for (;;) {
    const whitespace = scanner.skipWhitespace();
    const char = scanner.peek();
    const offset = scanner.pos;

    if (Number.isNaN(char)) {
      report(state, "UNTERMINATED_MARKUP", start, name);
      break;
    }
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
      if (skipped !== offset) report(state, "INVALID_ATTRIBUTE", offset);
      skipped = scanner.pos;
      continue;
    }

    const attributeEnd = scanName(input, scanner.pos);
    if (attributeEnd === scanner.pos) {
      scanner.pos += (input.codePointAt(scanner.pos) ?? 0) > 0xffff ? 2 : 1;
      if (skipped !== offset) report(state, "INVALID_ATTRIBUTE", offset);
      skipped = scanner.pos;
      continue;
    }
    const attribute = input.slice(scanner.pos, attributeEnd);
    scanner.pos = attributeEnd;
    scanner.skipWhitespace();
    let value = "";
    let isValid = false;
    if (scanner.peek() === 0x3d) {
      scanner.pos++;
      scanner.skipWhitespace();
      [value, isValid] = readAttributeValue(state);
    }
    if (!isValid || (!whitespace && skipped !== offset)) {
      report(state, "INVALID_ATTRIBUTE", offset, attribute);
    }

    if (
      Object.hasOwn(attributes, attribute) ||
      qualifiedNameColon(attribute) === -2 ||
      !declare(state, attribute, value)
    ) {
      report(state, "DROPPED_ATTRIBUTE", offset, attribute);
      continue;
    }
    setAttribute(attributes, attribute, value);
    if (attribute.includes(":") && !attribute.startsWith("xmlns:")) {
      prefixed.push([attribute, offset]);
    }
  }

  if (!dropped) {
    if (colon !== -1) resolve(state, name.slice(0, colon), start + 1);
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

  state.dropping = false;
  if (selfClosing) resetNamespaces(state, namespaceMark);
  else open.push({ element, offset: start, namespaceMark, dropped });
}

/**
 * Returns the index of the colon in a qualified name, -1 if it has none, or
 * -2 if it is not a valid qualified name, such as `a:b:c` or `a:`.
 */
export function qualifiedNameColon(name: string): number {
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
export function declare(state: State, name: string, uri: string): boolean {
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

export function resetNamespaces(state: State, mark: number): void {
  state.prefixes.length = mark;
  state.uris.length = mark;
}

/**
 * Returns the namespace of a prefix. A prefix without a declaration in scope
 * is recorded, to be declared on the root, and gets the namespace it will be
 * declared with. `offset` is that of the name with the prefix.
 */
export function resolve(state: State, prefix: string, offset: number): string {
  if (prefix === "xml") return XML_NAMESPACE;
  for (let index = state.prefixes.length - 1; index >= 0; index--) {
    if (state.prefixes[index] === prefix) return state.uris[index] ?? "";
  }
  if (!state.undeclared.has(prefix)) {
    report(state, "UNDECLARED_PREFIX", offset, prefix);
    state.undeclared.add(prefix);
  }
  return knownNamespaces.get(prefix) ?? undeclaredNamespace(prefix);
}

/**
 * Resolves the prefixes of attribute names and drops an attribute that has
 * the same local name in the same namespace as an earlier one.
 */
export function checkAttributes(
  state: State,
  attributes: Record<string, string>,
  prefixed: [string, number][],
): void {
  const seen = new Set<string>();
  for (const [name, offset] of prefixed) {
    const colon = name.indexOf(":");
    const key = `${resolve(state, name.slice(0, colon), offset)} ${name.slice(colon + 1)}`;
    if (seen.has(key)) {
      report(state, "DROPPED_ATTRIBUTE", offset, name);
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete attributes[name];
    } else {
      seen.add(key);
    }
  }
}

/**
 * Reads an attribute value: quoted, or unquoted up to whitespace or `>`. A
 * quoted value without its closing quote ends at the next `>`. Returns it with
 * whether `parse()` accepts how it is written, references aside.
 */
function readAttributeValue(state: State): [string, boolean] {
  const { scanner } = state;
  const input = scanner.input;
  const quote = scanner.peek();
  let start: number;
  let end: number;
  let after: number;
  let isValid = false;

  if (quote === 0x22 || quote === 0x27) {
    start = scanner.pos + 1;
    end = input.indexOf(quote === 0x22 ? '"' : "'", start);
    if (end === -1) {
      end = nextIndex(input, ">", start);
      after = end;
    } else {
      after = end + 1;
      isValid = true;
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
      if (char === 0x3c) isValid = false;
      if (char === 0x9 || char === 0xa || char === 0xd) whitespace = true;
      scanner.pos++;
    }
  }
  scanner.pos = after;
  value += attributeChunk(input, chunkStart, end, whitespace);
  return [value, isValid];
}

/**
 * Returns the index of `text` at or after `from`, or the end of the input.
 */
export function nextIndex(input: string, text: string, from: number): number {
  const index = input.indexOf(text, from);
  return index === -1 ? input.length : index;
}
