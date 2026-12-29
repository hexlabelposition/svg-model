import type { SvgDocument, SvgElement, SvgPosition } from "../ast";
import { replaceInvalidXmlChars, scanName } from "../shared";
import { qualifiedNameColon } from "./namespaces";
import { Entities } from "./entities";
import { createHtmlNames, type HtmlNames } from "./html-names";
import {
  createHtmlEntities,
  decodeHtml,
  type HtmlEntities,
} from "./html-references";
import {
  add,
  addLessThan,
  checkAttributes,
  declare,
  declareUndeclared,
  nextIndex,
  repairComment,
  report,
  resetNamespaces,
  resolve,
  type OpenElement,
  type State,
} from "./lenient";
import { MAX_DEPTH, MAX_INPUT_LENGTH } from "./limits";
import { setAttribute } from "./parse";
import { createPointTracker } from "./position";
import { reportRepairs, type FoundRepair, type SvgRepair } from "./repairs";
import { Scanner } from "./scanner";

/** Options of `extractSvgs()`. */
export interface ExtractSvgsOptions {
  /**
   * Called for each repair in an `<svg>`, in the order of the page, once all
   * are read. What HTML allows, such as a value without quotes, is not one.
   */
  onRepair?: (repair: SvgRepair) => void;
}

/** An `<svg>` that `extractSvgs()` found in a page. */
export interface ExtractedSvg {
  /** A document with the `<svg>` as its root. */
  document: SvgDocument;
  /** Where the `<svg>` is in the page. */
  position: SvgPosition;
}

/** Where the names of an element come from. */
type Vocabulary = "svg" | "html" | "math";

const namespaces: Readonly<Record<Vocabulary, string>> = {
  svg: "http://www.w3.org/2000/svg",
  html: "http://www.w3.org/1999/xhtml",
  math: "http://www.w3.org/1998/Math/MathML",
};

interface HtmlOpenElement extends OpenElement {
  vocabulary: Vocabulary;
  /** The name in lowercase, as tags match in HTML. */
  tag: string;
}

/** An `<svg>` that is being read. */
interface Drawing extends State {
  open: HtmlOpenElement[];
  start: number;
  /** End tags that were found to close nothing around the `<svg>`. */
  unmatched: Set<string>;
}

/** The state of one `extractSvgs()` call. */
interface Page {
  scanner: Scanner;
  names: HtmlNames;
  entities: HtmlEntities;
  repairs: FoundRepair[] | undefined;
  /** The open HTML elements around, whose end tag also ends an `<svg>`. */
  outer: string[];
  /** How many of them have a name, to not search for one in vain. */
  counts: Map<string, number>;
  /** Where the lists and list items are among them. */
  lists: number[];
  drawing: Drawing | undefined;
  found: { document: SvgDocument; start: number; end: number }[];
}

/** A tag as written. */
interface Tag {
  start: number;
  end: number;
  /** In lowercase. */
  name: string;
  /** The names in lowercase, with where they and their values are. */
  attributes: { name: string; offset: number; value: [number, number] }[];
  selfClosing: boolean;
}

/**
 * Finds the `<svg>` elements written in an HTML page, and returns each as a
 * document of its own, in the order of the page. Without one, the list is
 * empty.
 *
 * Markup is read as HTML, not as XML: names may be in any case (`viewbox`),
 * values without quotes, and an `<svg>` that is not closed ends where a browser
 * ends it, such as at a `<div>`. An `<svg>` in a comment, a `<script>`, a
 * `<style>`, a `<textarea>` or an attribute is not one. The result is a tree
 * that `stringify()` writes and `parse()` reads back: the namespaces, which
 * HTML does not need, are declared.
 *
 * `position` is the place in the page, so that a changed `<svg>` can be put
 * back, unless it holds HTML: `stringify()` writes an empty `<div>` as
 * `<div/>`, which HTML takes for a start tag.
 *
 * What is elsewhere on the page is not part of the result: its styles, and
 * the symbols of another `<svg>` a `<use>` refers to. Of the HTML entities,
 * about 30 common ones such as `&nbsp;` are read; others stay as text
 * (ARCHITECTURE.md#extracting-from-html-extractsvgs).
 *
 * @example
 * ```ts
 * const html = "<p>Icon: <svg viewbox='0 0 9 9'><path d=M0,0H9 /></svg></p>";
 * const [icon] = extractSvgs(html);
 * stringify(icon.document);
 * // <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0,0H9"/></svg>
 * icon.position.start.offset; // 9
 * ```
 *
 * @throws {SvgParseError} If the page exceeds the input length or an `<svg>` the
 *   depth that `parse()` allows.
 */
export function extractSvgs(
  html: string,
  options: ExtractSvgsOptions = {},
): ExtractedSvg[] {
  if (typeof html !== "string") {
    throw new TypeError("extractSvgs() expects a string");
  }
  if (html.length > MAX_INPUT_LENGTH) {
    new Scanner(html).fail(
      "MAX_INPUT_LENGTH_EXCEEDED",
      `Input is longer than ${String(MAX_INPUT_LENGTH)} characters`,
      MAX_INPUT_LENGTH,
    );
  }
  // A form feed is whitespace in HTML and not allowed in XML.
  const input = replaceInvalidXmlChars(html.replaceAll("\f", " "));
  const page: Page = {
    scanner: new Scanner(input),
    names: createHtmlNames(),
    entities: createHtmlEntities(),
    repairs: options.onRepair && [],
    outer: [],
    counts: new Map(),
    lists: [],
    drawing: undefined,
    found: [],
  };

  const { scanner } = page;
  while (scanner.pos < input.length) {
    if (page.drawing === undefined) skipHtml(page);
    else readContent(page, page.drawing);
  }
  if (page.drawing !== undefined) {
    closeFrom(page, page.drawing, 0);
    finish(page, page.drawing, input.length);
  }

  if (options.onRepair !== undefined && page.repairs !== undefined) {
    for (const { start, end } of page.found) {
      for (let index = start; index < end; index++) {
        const char = html.charCodeAt(index);
        if (char !== input.charCodeAt(index) && char !== 0xc) {
          page.repairs.push({ code: "INVALID_CHARACTER", offset: index });
        }
      }
    }
    reportRepairs(html, page.repairs, options.onRepair);
  }
  const pointAt = createPointTracker(html);
  return page.found.map(({ document, start, end }) => ({
    document,
    position: { start: pointAt(start), end: pointAt(end) },
  }));
}

const isLetter = (char: string | undefined): boolean =>
  char !== undefined && /[a-zA-Z]/.test(char);

const toLowerCase = (text: string): string =>
  text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());

/** Moves past the next `text`, or to the end. */
function skipPast(scanner: Scanner, text: string): void {
  const { input, pos } = scanner;
  scanner.pos = Math.min(
    nextIndex(input, text, pos) + text.length,
    input.length,
  );
}

/**
 * Reads the tag at `<` or `</`, or returns `undefined` when the page ends in
 * it; HTML drops such a tag.
 */
function readTag({ input, pos: start }: Scanner): Tag | undefined {
  const isSpace = (at: number) => /[\t\n\r ]/.test(input[at] ?? "");
  const nameStart = start + (input[start + 1] === "/" ? 2 : 1);
  const scan = (from: number, stop: RegExp): number => {
    stop.lastIndex = from;
    return stop.exec(input)?.index ?? input.length;
  };
  let position = scan(nameStart, /[\t\n\r />]/g);
  const name = toLowerCase(input.slice(nameStart, position));
  const attributes: Tag["attributes"] = [];

  for (;;) {
    while (isSpace(position)) position++;
    if (position >= input.length) return undefined;
    if (input[position] === ">") {
      const end = position + 1;
      return { start, end, name, attributes, selfClosing: false };
    }
    if (input[position] === "/") {
      position++;
      if (input[position] !== ">") continue;
      const end = position + 1;
      return { start, end, name, attributes, selfClosing: true };
    }

    const offset = position;
    // A `=` at the start is a part of the name.
    position = scan(position + 1, /[\t\n\r />=]/g);
    const attribute = toLowerCase(input.slice(offset, position));
    while (isSpace(position)) position++;
    let value: [number, number] = [position, position];
    if (input[position] === "=") {
      position++;
      while (isSpace(position)) position++;
      const quote = input[position];
      if (quote === '"' || quote === "'") {
        const end = input.indexOf(quote, position + 1);
        if (end === -1) return undefined;
        value = [position + 1, end];
        position = end + 1;
      } else {
        value = [position, scan(position, /[\t\n\r >]/g)];
        position = value[1];
      }
    }
    attributes.push({ name: attribute, offset, value });
  }
}

/**
 * Reads the comment at `<!--` and returns its value, or `undefined` when it is
 * not closed.
 */
function readComment(scanner: Scanner): string | undefined {
  const { input } = scanner;
  const start = scanner.pos + 4;
  const short = /-?>/y;
  short.lastIndex = start;
  const abrupt = short.exec(input);
  if (abrupt !== null) {
    scanner.pos = start + abrupt[0].length;
    return "";
  }
  const close = /--!?>/g;
  close.lastIndex = start;
  const match = close.exec(input);
  const end = match?.index ?? input.length;
  scanner.pos = end + (match?.[0].length ?? 0);
  return match === null ? undefined : scanner.slice(start, end);
}

/** Moves to the end tag of an element whose content is only text. */
function skipRawText(scanner: Scanner, name: string): void {
  const end = new RegExp(`</${name}(?=[\\t\\n\\r />])`, "gi");
  end.lastIndex = scanner.pos;
  scanner.pos = end.exec(scanner.input)?.index ?? scanner.input.length;
}

/** A list, which `</li>` does not close an item around of. */
const listTag = /^[uo]l$/;

/** Moves on in HTML outside of an `<svg>`: to the next one, or past a tag. */
function skipHtml(page: Page): void {
  const { scanner, names, outer, counts, lists } = page;
  const { input } = scanner;
  scanner.pos = nextIndex(input, "<", scanner.pos);
  const next = input[scanner.pos + 1];
  const isEnd = next === "/" && isLetter(input[scanner.pos + 2]);

  if (scanner.startsWith("<!--")) {
    readComment(scanner);
  } else if (isEnd || isLetter(next)) {
    const tag = readTag(scanner);
    if (tag === undefined) {
      scanner.pos = input.length;
      return;
    }
    const { name } = tag;
    if (isEnd) {
      scanner.pos = tag.end;
      if ((counts.get(name) ?? 0) === 0) return;
      if (name === "li" && outer[lists.at(-1) ?? 0] !== "li") return;
      const index = outer.lastIndexOf(name);
      for (const closed of outer.splice(index)) {
        counts.set(closed, (counts.get(closed) ?? 0) - 1);
      }
      while ((lists.at(-1) ?? -1) >= index) lists.pop();
    } else if (name === "svg") {
      page.drawing = {
        scanner,
        document: { type: "document", children: [] },
        open: [],
        entities: new Entities(),
        prefixes: [],
        uris: [],
        undeclared: new Set(),
        root: undefined,
        doctype: false,
        repairs: page.repairs,
        dropping: false,
        start: tag.start,
        unmatched: new Set(),
      };
      openElement(page, page.drawing, tag, "svg");
    } else {
      scanner.pos = tag.end;
      if (names.raw.has(name)) {
        skipRawText(scanner, name);
      } else if (!names.empty.has(name)) {
        if (name === "li" || listTag.test(name)) lists.push(outer.length);
        outer.push(name);
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
  } else if (next === "!" || next === "?" || next === "/") {
    skipPast(scanner, ">");
  } else {
    scanner.pos++;
  }
}

/** Whether the content of an SVG element is HTML. */
const isIntegrationPoint = ({ vocabulary, tag }: HtmlOpenElement): boolean =>
  vocabulary === "svg" &&
  (tag === "foreignobject" || tag === "desc" || tag === "title");

const holdsHtml = (element: HtmlOpenElement): boolean =>
  element.vocabulary === "html" || isIntegrationPoint(element);

/** Reads text or one piece of markup in an `<svg>`. */
function readContent(page: Page, drawing: Drawing): void {
  const { scanner } = page;
  const { input, pos: start } = scanner;
  const next = input[start + 1];

  if (input[start] !== "<") {
    const end = nextIndex(input, "<", start);
    const value = decodeHtml(drawing, page.entities, start, end, false);
    scanner.pos = end;
    add(drawing, { type: "text", value }, start);
  } else if (isLetter(next) || (next === "/" && isLetter(input[start + 2]))) {
    const tag = readTag(scanner);
    if (tag === undefined) {
      const name = /^<\/?([a-zA-Z][\w:-]*)/.exec(
        input.slice(start, start + 100),
      )?.[1];
      report(drawing, "UNTERMINATED_MARKUP", start, name);
      scanner.pos = input.length;
    } else if (next === "/") {
      readEndTag(page, drawing, tag);
    } else {
      readStartTag(page, drawing, tag);
    }
  } else if (scanner.startsWith("<!--")) {
    const written = readComment(scanner);
    if (written === undefined) report(drawing, "UNTERMINATED_MARKUP", start);
    addComment(drawing, written ?? scanner.slice(start + 4, scanner.pos));
  } else if (
    scanner.startsWith("<![CDATA[") &&
    drawing.open.at(-1)?.vocabulary !== "html"
  ) {
    const end = input.indexOf("]]>", start + 9);
    skipPast(scanner, "]]>");
    if (end === -1) report(drawing, "UNTERMINATED_MARKUP", start);
    const value = scanner.slice(start + 9, end === -1 ? input.length : end);
    // As in parseLenient(), a section that is not closed becomes text.
    add(drawing, { type: end === -1 ? "text" : "cdata", value }, start);
  } else if (next === "!" || next === "?" || next === "/") {
    // Browsers make a comment of it.
    const end = nextIndex(input, ">", start);
    scanner.pos = Math.min(end + 1, input.length);
    const value = scanner.slice(start + (next === "?" ? 1 : 2), end);
    const isDropped = next === "/" ? value === "" : /^doctype/i.test(value);
    report(drawing, isDropped ? "DROPPED_MARKUP" : "INVALID_MARKUP", start);
    if (!isDropped) addComment(drawing, value);
  } else {
    addLessThan(drawing);
  }

  /** Adds a comment, as XML can hold it. */
  function addComment(state: Drawing, written: string): void {
    const value = repairComment(written);
    if (value !== written) report(state, "INVALID_COMMENT", start);
    add(state, { type: "comment", value }, start);
  }
}

/** Closes the elements from an index on that have no end tag. */
function closeFrom(page: Page, drawing: Drawing, from: number): void {
  const { open, repairs } = drawing;
  for (const { element, offset, dropped, vocabulary, tag } of open.slice(
    from,
  )) {
    const isOptional = vocabulary === "html" && page.names.optionalEnd.has(tag);
    if (dropped || isOptional) continue;
    repairs?.push({ code: "UNCLOSED_ELEMENT", name: element.name, offset });
  }
  const mark = open[from]?.namespaceMark;
  if (mark !== undefined) resetNamespaces(drawing, mark);
  open.length = Math.min(open.length, from);
}

/** Ends an `<svg>`. */
function finish(page: Page, drawing: Drawing, end: number): void {
  const { root, document, start } = drawing;
  if (root !== undefined) declareUndeclared(drawing, root);
  page.found.push({ document, start, end });
  page.drawing = undefined;
}

/**
 * Closes the elements an HTML tag cannot be in, and returns whether that is
 * all of them, which ends the `<svg>`.
 */
function breakOut(page: Page, drawing: Drawing, at: number): boolean {
  const { open } = drawing;
  let count = open.length;
  for (; count > 0; count--) {
    const element = open[count - 1];
    if (element !== undefined && holdsHtml(element)) break;
  }
  closeFrom(page, drawing, count);
  if (count > 0) return false;
  finish(page, drawing, at);
  return true;
}

/** Whether a tag ends the SVG elements it is in. */
function isBreakout({ names }: Page, drawing: Drawing, tag: Tag): boolean {
  const top = drawing.open.at(-1);
  if (top?.vocabulary !== "svg" || isIntegrationPoint(top)) return false;
  return tag.name === "font"
    ? tag.attributes.some(({ name }) => /^(?:color|face|size)$/.test(name))
    : names.breakout.has(tag.name);
}

function readStartTag(page: Page, drawing: Drawing, tag: Tag): void {
  if (isBreakout(page, drawing, tag) && breakOut(page, drawing, tag.start)) {
    return;
  }
  const { name } = tag;
  const top = drawing.open.at(-1);
  const inHtml = top === undefined || holdsHtml(top);
  if (inHtml && /^(?:html|head|body)$/.test(name)) {
    report(drawing, "DROPPED_MARKUP", tag.start, name);
    page.scanner.pos = tag.end;
    return;
  }
  const vocabulary =
    name === "svg" || name === "math" ? name : inHtml ? "html" : top.vocabulary;
  if (vocabulary === "html") closeImplied(page, drawing, name);
  openElement(page, drawing, tag, vocabulary);
}

/** The elements a start tag closes, and those that stop the search for them. */
const implied: readonly (readonly [RegExp, RegExp, RegExp])[] = [
  [/^li$/, /^li$/, /^(?:ul|ol|menu)$/],
  [/^d[dt]$/, /^d[dt]$/, /^dl$/],
  [/^(?:option|optgroup)$/, /^option$/, /^select$/],
  [/^t[dh]$/, /^t[dh]$/, /^(?:tr|table)$/],
  [/^tr$/, /^tr$/, /^table$/],
  [/^(?:tbody|thead|tfoot)$/, /^(?:tbody|thead|tfoot)$/, /^table$/],
];

/** Closes the HTML elements whose end tag may be left out before another. */
function closeImplied(page: Page, drawing: Drawing, name: string): void {
  const close = (target: RegExp, stop: RegExp) => {
    const { open } = drawing;
    for (let index = open.length - 1; index >= 0; index--) {
      const element = open[index];
      if (element?.vocabulary !== "html" || stop.test(element.tag)) return;
      if (!target.test(element.tag)) continue;
      closeFrom(page, drawing, index);
      return;
    }
  };
  for (const [tag, target, stop] of implied) {
    if (tag.test(name)) close(target, stop);
  }
  if (page.names.block.has(name)) {
    close(/^p$/, /^(?:table|t[dh]|caption|button|object|template)$/);
  }
}

/** Returns the open element an end tag closes, or -1. */
function findOpen({ names }: Page, { open }: Drawing, name: string): number {
  const isBlock = names.block.has(name);
  let inHtml = false;
  let isOutside = false;
  for (let index = open.length - 1; index >= 0; index--) {
    const element = open[index];
    if (element === undefined) continue;
    const { vocabulary, tag } = element;
    if (vocabulary === "html") {
      if (tag === name && !isOutside) return index;
      // `<i><p></i>` does not close the <i>.
      if (names.block.has(tag) && !isBlock) isOutside = true;
      if (name === "li" && listTag.test(tag)) isOutside = true;
      inHtml = true;
    } else {
      // Of the elements around HTML, only those that hold it are closed.
      const isClosable =
        !inHtml || tag === "svg" || isIntegrationPoint(element);
      if (tag === name && isClosable) return index;
      if (isIntegrationPoint(element)) isOutside = true;
    }
  }
  return -1;
}

function readEndTag(page: Page, drawing: Drawing, tag: Tag): void {
  const { name, start, end } = tag;
  const { open } = drawing;
  if (
    (name === "p" || name === "br") &&
    isBreakout(page, drawing, tag) &&
    breakOut(page, drawing, start)
  ) {
    return;
  }
  const index = findOpen(page, drawing, name);
  if (index === -1) {
    if (!open.some(holdsHtml) && closesOuter(page, drawing, name)) {
      closeFrom(page, drawing, 0);
      finish(page, drawing, start);
      return;
    }
    report(drawing, "UNMATCHED_END_TAG", start, name);
    page.scanner.pos = end;
    const top = open.at(-1);
    if (
      (name === "p" || name === "br") &&
      top !== undefined &&
      holdsHtml(top)
    ) {
      // Browsers add an empty one.
      const count = open.length;
      openElement(page, drawing, { ...tag, attributes: [] }, "html");
      open.length = count;
    }
    return;
  }
  closeFrom(page, drawing, index + 1);
  resetNamespaces(drawing, open[index]?.namespaceMark ?? 0);
  open.length = index;
  page.scanner.pos = end;
  if (index === 0) finish(page, drawing, end);
}

/** Whether an end tag closes an element around the `<svg>`. */
function closesOuter(page: Page, drawing: Drawing, name: string): boolean {
  if (name === "body" || name === "html") return true;
  const { outer, counts, names } = page;
  if ((counts.get(name) ?? 0) === 0 || drawing.unmatched.has(name)) {
    return false;
  }
  // As in findOpen(), and cells keep what is in them.
  const stop = /^t[dh]$/.test(name) ? /^table$/ : /^(?:t[dh]|table)$/;
  if (/^(?:table|t(?:r|body|head|foot))$/.test(name)) return true;
  // Formatting is closed in spite of blocks in it, which it is split around.
  const isBlock =
    names.block.has(name) ||
    /^(?:a|b|big|code|em|font|i|nobr|s|small|strike|strong|tt|u)$/.test(name);
  for (let index = outer.length - 1; index >= 0; index--) {
    const tag = outer[index] ?? "";
    if (tag === name) return true;
    if (name === "li" && listTag.test(tag)) break;
    if (stop.test(tag) || (!isBlock && names.block.has(tag))) break;
  }
  // What is around does not change, so it is not searched for again.
  drawing.unmatched.add(name);
  return false;
}

/** Whether a name can be written in XML. */
const isXmlName = (name: string): boolean =>
  name !== "" &&
  scanName(name, 0) === name.length &&
  qualifiedNameColon(name) !== -2;

/** Adds the element of a start tag, and reads its content if that is text. */
function openElement(
  page: Page,
  drawing: Drawing,
  tag: Tag,
  vocabulary: Vocabulary,
): void {
  const { scanner, names } = page;
  const { open } = drawing;
  const { start } = tag;
  const parent = open.at(-1);
  const name =
    (vocabulary === "svg" ? names.elements.get(tag.name) : undefined) ??
    tag.name;
  if (open.length >= MAX_DEPTH) {
    scanner.fail(
      "MAX_DEPTH_EXCEEDED",
      `Elements are nested deeper than ${String(MAX_DEPTH)} levels`,
      start,
    );
  }
  const isWritable = isXmlName(name) && !name.startsWith("xmlns:");
  if (!isWritable) report(drawing, "DROPPED_CONTENT", start, name);
  const dropped = !isWritable || parent?.dropped === true;
  const namespaceMark = drawing.prefixes.length;

  drawing.dropping = dropped;
  const attributes = readAttributes(page, drawing, tag, vocabulary);
  if (!dropped && name.includes(":")) {
    resolve(drawing, name.slice(0, name.indexOf(":")), start + 1);
  }
  drawing.dropping = false;

  const element: SvgElement = {
    type: "element",
    name,
    attributes,
    children: [],
  };
  if (parent === undefined) {
    drawing.root = element;
    drawing.document.children.push(element);
  } else if (!dropped) {
    parent.element.children.push(element);
  }
  scanner.pos = tag.end;

  const isHtml = vocabulary === "html";
  if (isHtml ? names.empty.has(tag.name) : tag.selfClosing) {
    resetNamespaces(drawing, namespaceMark);
    if (parent === undefined) finish(page, drawing, tag.end);
    return;
  }
  // HTML ignores the slash of `<div/>`.
  if (tag.selfClosing) report(drawing, "INVALID_MARKUP", start, name);
  open.push({
    element,
    offset: start,
    namespaceMark,
    dropped,
    vocabulary,
    tag: tag.name,
  });
  if (isHtml && names.raw.has(tag.name)) {
    skipRawText(scanner, tag.name);
    const value = /^(?:textarea|title)$/.test(tag.name)
      ? decodeHtml(drawing, page.entities, tag.end, scanner.pos, false)
      : scanner.slice(tag.end, scanner.pos);
    add(drawing, { type: "text", value }, tag.end);
  }
}

/** Returns the attributes of a tag, with the namespaces XML needs. */
function readAttributes(
  page: Page,
  drawing: Drawing,
  tag: Tag,
  vocabulary: Vocabulary,
): Record<string, string> {
  const { names, entities } = page;
  const attributes: Record<string, string> = {};
  const prefixed: [string, number][] = [];
  const namespace = namespaces[vocabulary];
  const read = ([from, to]: [number, number]) =>
    decodeHtml(drawing, entities, from, to, true);

  const parent = drawing.open.at(-1);
  const isDeclared = tag.attributes.some(
    ({ name, value: [from, to] }) =>
      name === "xmlns" && drawing.scanner.input.slice(from, to) === namespace,
  );
  if (parent?.vocabulary !== vocabulary && !isDeclared) {
    attributes.xmlns = namespace;
  }

  for (const { name: written, offset, value: range } of tag.attributes) {
    const name =
      (vocabulary === "svg" ? names.attributes.get(written) : undefined) ??
      written;
    const value = read(range);
    if (
      Object.hasOwn(attributes, name) ||
      !isXmlName(name) ||
      // HTML ignores a namespace, so another one would change the element.
      (name === "xmlns" && value !== namespace) ||
      !declare(drawing, name, value)
    ) {
      report(drawing, "DROPPED_ATTRIBUTE", offset, name);
      continue;
    }
    setAttribute(attributes, name, value);
    if (name.includes(":") && !name.startsWith("xmlns:")) {
      prefixed.push([name, offset]);
    }
  }
  if (drawing.dropping) return attributes;
  // HTML knows this prefix, so it is declared without a report.
  if (
    prefixed.some(([name]) => name.startsWith("xlink:")) &&
    !drawing.prefixes.includes("xlink")
  ) {
    drawing.undeclared.add("xlink");
  }
  checkAttributes(drawing, attributes, prefixed);
  return attributes;
}
