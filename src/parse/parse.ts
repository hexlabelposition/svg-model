import type {
  SvgChild,
  SvgComment,
  SvgDocument,
  SvgElement,
  SvgInstruction,
  SvgSourcePoint,
  SvgText,
} from "../ast";
import { isDeclarationStart, readDeclaration } from "./declaration";
import { readDoctype } from "./doctype";
import { Entities, readReference } from "./entities";
import { MAX_DEPTH, MAX_INPUT_LENGTH } from "./limits";
import { readCData, readComment, readInstruction } from "./markup";
import { Namespaces } from "./namespaces";
import { createPointTracker } from "./position";
import { Scanner } from "./scanner";
import { findInvalidXmlChar } from "../shared";

interface OpenElement {
  element: SvgElement;
  /**
   * Where the start tag begins, for errors about unclosed elements.
   */
  offset: number;
  /**
   * The namespace declarations to restore when the element closes.
   */
  namespaceMark: number;
  /**
   * The point of `offset`, with `positions: true`.
   */
  start: SvgSourcePoint | undefined;
}

/**
 * Options of `parse()`.
 */
export interface ParseOptions {
  /**
   * Adds a `position` with the source range to every node, for tools that
   * map nodes back to the source, such as code editors and linters. Defaults
   * to `false`.
   */
  positions?: boolean;
}

/**
 * Parses SVG markup into a document tree.
 *
 * Parsing is strict: the input must be well-formed XML with declared namespace
 * prefixes. Any root element is accepted, not only `<svg>`. Everything that
 * `stringify()` needs to write the document back is kept, including
 * whitespace between elements, comments, CDATA sections, processing
 * instructions, the XML declaration and the doctype.
 *
 * Character and entity references are decoded. Text entities declared in the
 * doctype are expanded; external entities are never loaded. Line breaks are
 * normalized to `\n`, and whitespace characters in attribute values become
 * spaces, as XML requires. A leading byte order mark is skipped.
 *
 * With `positions: true`, every node gets a `position` with its range in
 * `input` ({@link SvgPosition}).
 *
 * @example
 * ```ts
 * const document = parse('<svg viewBox="0 0 24 24"><circle r="8"/></svg>');
 * const svg = getRoot(document);
 * svg.attributes.viewBox; // "0 0 24 24"
 * ```
 *
 * @throws {SvgParseError} If the input is not well-formed XML, has no root
 *   element, uses an undeclared prefix, or refers to an entity that is
 *   undefined, external or contains markup.
 */
export function parse(input: string, options: ParseOptions = {}): SvgDocument {
  if (typeof input !== "string") {
    throw new TypeError("parse() expects a string");
  }

  const scanner: Scanner = new Scanner(input);
  if (input.length > MAX_INPUT_LENGTH) {
    scanner.fail(
      "MAX_INPUT_LENGTH_EXCEEDED",
      `Input is longer than ${String(MAX_INPUT_LENGTH)} characters`,
      MAX_INPUT_LENGTH,
    );
  }
  const invalid = findInvalidXmlChar(input);
  if (invalid !== -1) {
    scanner.checkChar(invalid);
  }
  if (input.charCodeAt(0) === 0xfeff) scanner.pos = 1;

  const document: SvgDocument = { type: "document", children: [] };
  if (isDeclarationStart(scanner)) {
    document.declaration = readDeclaration(scanner);
  }

  const pointAt =
    options.positions === true ? createPointTracker(input) : undefined;
  /**
   * Sets the position of a node from `start` to the current offset.
   */
  const place = (node: SvgChild, start: number): void => {
    if (pointAt !== undefined) {
      node.position = { start: pointAt(start), end: pointAt(scanner.pos) };
    }
  };

  const namespaces = new Namespaces();
  const open: OpenElement[] = [];
  let entities = new Entities();
  let root: SvgElement | undefined;
  let doctype = false;

  const add = (
    node: SvgElement | SvgText | SvgComment | SvgInstruction,
  ): void => {
    const parent = open.at(-1)?.element;
    if (parent === undefined) document.children.push(node);
    else parent.children.push(node);
  };

  while (scanner.pos < input.length) {
    const parent = open.at(-1)?.element;

    const offset = scanner.pos;

    if (scanner.peek() !== 0x3c) {
      if (parent === undefined) {
        const text: SvgText = {
          type: "text",
          value: readDocumentWhitespace(scanner),
        };
        place(text, offset);
        add(text);
      } else {
        const value = readText(scanner, entities);
        // An entity with empty replacement text leaves no text behind.
        if (value !== "") {
          const text: SvgText = { type: "text", value };
          place(text, offset);
          add(text);
        }
      }
      continue;
    }

    const next = input.charCodeAt(offset + 1);

    if (next === 0x2f) {
      const name = readEndTag(scanner);
      const current = open.pop();
      if (current === undefined) {
        scanner.fail("MALFORMED_XML", `Unexpected end tag </${name}>`, offset);
      }
      if (current.element.name !== name) {
        scanner.fail(
          "MALFORMED_XML",
          `Expected </${current.element.name}>, found </${name}>`,
          offset,
        );
      }
      namespaces.reset(current.namespaceMark);
      if (pointAt !== undefined && current.start !== undefined) {
        current.element.position = {
          start: current.start,
          end: pointAt(scanner.pos),
        };
      }
    } else if (next === 0x3f) {
      const instruction = readInstruction(scanner);
      place(instruction, offset);
      add(instruction);
    } else if (next === 0x21) {
      if (scanner.startsWith("<!--")) {
        const comment = readComment(scanner);
        place(comment, offset);
        add(comment);
      } else if (scanner.startsWith("<![CDATA[")) {
        if (parent === undefined) {
          scanner.fail(
            "MALFORMED_XML",
            "CDATA is only allowed inside elements",
          );
        }
        const cdata = readCData(scanner);
        place(cdata, offset);
        parent.children.push(cdata);
      } else if (scanner.startsWith("<!DOCTYPE")) {
        if (parent !== undefined || root !== undefined || doctype) {
          scanner.fail(
            "MALFORMED_XML",
            "The doctype is only allowed once, before the root element",
          );
        }
        const result = readDoctype(scanner);
        place(result.doctype, offset);
        document.children.push(result.doctype);
        entities = result.entities;
        doctype = true;
      } else {
        scanner.fail("MALFORMED_XML", "Malformed markup");
      }
    } else {
      if (parent === undefined && root !== undefined) {
        scanner.fail("MALFORMED_XML", "Only one root element is allowed");
      }
      if (open.length >= MAX_DEPTH) {
        scanner.fail(
          "MAX_DEPTH_EXCEEDED",
          `Elements are nested deeper than ${String(MAX_DEPTH)} levels`,
        );
      }
      const namespaceMark = namespaces.mark;
      // Taken before the children, since points must not go back.
      const start = pointAt?.(offset);
      const { element, selfClosing } = readStartTag(
        scanner,
        entities,
        namespaces,
      );
      add(element);
      root ??= element;
      if (selfClosing) {
        namespaces.reset(namespaceMark);
        if (pointAt !== undefined && start !== undefined) {
          element.position = { start, end: pointAt(scanner.pos) };
        }
      } else {
        open.push({ element, offset, namespaceMark, start });
      }
    }
  }

  const unclosed = open.at(-1);
  if (unclosed !== undefined) {
    scanner.fail(
      "MALFORMED_XML",
      `Element <${unclosed.element.name}> is not closed`,
      unclosed.offset,
    );
  }
  if (root === undefined) {
    scanner.fail("MISSING_ROOT", "The document has no root element");
  }

  return document;
}

/**
 * Reads whitespace outside the root element, where text is not allowed.
 */
function readDocumentWhitespace(scanner: Scanner): string {
  const start = scanner.pos;
  if (!scanner.skipWhitespace()) {
    scanner.fail(
      "MALFORMED_XML",
      "Text is not allowed outside the root element",
    );
  }
  return scanner.slice(start, scanner.pos);
}

/**
 * Reads text inside an element up to the next `<`, decoding references.
 */
function readText(scanner: Scanner, entities: Entities): string {
  const start = scanner.pos;
  const end = scanner.next("<", start);
  // References before a `]]>` are read first, so errors come in input order.
  const cdataEnd = scanner.next("]]>", start);
  const limit = Math.min(end, cdataEnd);

  let value = "";
  let chunkStart = start;
  let amp = scanner.next("&", start);
  while (amp < limit) {
    value += scanner.slice(chunkStart, amp);
    scanner.pos = amp;
    value += readReference(scanner, entities, false);
    chunkStart = scanner.pos;
    amp = scanner.next("&", chunkStart);
  }
  if (cdataEnd < end) {
    scanner.fail("MALFORMED_XML", "']]>' is not allowed in text", cdataEnd);
  }

  scanner.pos = end;
  return value + scanner.slice(chunkStart, end);
}

/**
 * Reads a start tag or an empty-element tag and checks its namespaces.
 */
function readStartTag(
  scanner: Scanner,
  entities: Entities,
  namespaces: Namespaces,
): { element: SvgElement; selfClosing: boolean } {
  scanner.pos++;
  const nameOffset = scanner.pos;
  const name = scanner.readName();
  const attributes: Record<string, string> = {};
  // Prefixed attribute names with their offsets, checked once all
  // declarations of the tag are known.
  let prefixed: [string, number][] | undefined;
  let selfClosing: boolean;

  for (;;) {
    const whitespace = scanner.skipWhitespace();
    const char = scanner.peek();

    if (char === 0x3e) {
      scanner.pos++;
      selfClosing = false;
      break;
    }
    if (char === 0x2f) {
      scanner.expect("/>");
      selfClosing = true;
      break;
    }
    if (!whitespace) {
      scanner.fail(
        "MALFORMED_XML",
        `Expected whitespace, '>' or '/>' in <${name}>${scanner.found()}`,
      );
    }

    const offset = scanner.pos;
    const attribute = scanner.readName();
    scanner.skipWhitespace();
    scanner.expect("=");
    scanner.skipWhitespace();
    const value = readAttributeValue(scanner, entities);

    if (Object.hasOwn(attributes, attribute)) {
      scanner.fail(
        "MALFORMED_XML",
        `Duplicate attribute '${attribute}'`,
        offset,
      );
    }
    setAttribute(attributes, attribute, value);

    if (attribute === "xmlns" || attribute.startsWith("xmlns:")) {
      namespaces.declare(scanner, attribute, value, offset);
    } else if (attribute.includes(":")) {
      (prefixed ??= []).push([attribute, offset]);
    }
  }

  namespaces.checkElement(scanner, name, nameOffset);
  if (prefixed !== undefined) namespaces.checkAttributes(scanner, prefixed);

  return {
    element: { type: "element", name, attributes, children: [] },
    selfClosing,
  };
}

/**
 * Sets an attribute as an own property, also when it is named `__proto__`.
 */
export function setAttribute(
  attributes: Record<string, string>,
  name: string,
  value: string,
): void {
  if (name === "__proto__") {
    Object.defineProperty(attributes, name, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  } else {
    attributes[name] = value;
  }
}

/**
 * Reads a quoted attribute value, decoding references and turning tabs and
 * line breaks into spaces.
 */
function readAttributeValue(scanner: Scanner, entities: Entities): string {
  const quote = scanner.peek();
  if (quote !== 0x22 && quote !== 0x27) {
    scanner.fail(
      "MALFORMED_XML",
      `Expected a quoted attribute value${scanner.found()}`,
    );
  }

  const start = scanner.pos + 1;
  const found = scanner.input.indexOf(quote === 0x22 ? '"' : "'", start);
  const end = found === -1 ? scanner.input.length : found;
  const lt = scanner.next("<", start);
  if (lt < end) {
    scanner.fail("MALFORMED_XML", "'<' is not allowed in attribute values", lt);
  }
  if (found === -1) {
    scanner.fail("MALFORMED_XML", "Unterminated attribute value");
  }
  // Values are normalized only when they contain a tab or a line break.
  const whitespace =
    scanner.next("\t", start) < end ||
    scanner.next("\n", start) < end ||
    scanner.next("\r", start) < end;

  let value = "";
  let chunkStart = start;
  let amp = scanner.next("&", start);
  while (amp < end) {
    value += attributeChunk(scanner.input, chunkStart, amp, whitespace);
    scanner.pos = amp;
    value += readReference(scanner, entities, true);
    chunkStart = scanner.pos;
    amp = scanner.next("&", chunkStart);
  }

  scanner.pos = end + 1;
  return value + attributeChunk(scanner.input, chunkStart, end, whitespace);
}

export function attributeChunk(
  input: string,
  start: number,
  end: number,
  whitespace: boolean,
): string {
  const chunk = input.slice(start, end);
  return whitespace ? chunk.replace(/\r\n|[\t\n\r]/g, " ") : chunk;
}

/**
 * Reads `</name>` and returns the name.
 */
function readEndTag(scanner: Scanner): string {
  scanner.pos += 2;
  const name = scanner.readName();
  scanner.skipWhitespace();
  scanner.expect(">");
  return name;
}
