import {
  findAll,
  isCData,
  isElement,
  isText,
  type SvgCData,
  type SvgElement,
  type SvgParent,
  type SvgText,
} from "../ast";

/** A place in a value. */
export interface Position {
  index: number;
}

/**
 * A place in an attribute of an element or in the text of a `<style>`.
 */
export type Place = Position & { element: SvgElement } & (
    { attribute: string } | { node: SvgText | SvgCData }
  );

/**
 * A place in a value where an id is written, with the index where it starts.
 */
interface IdPosition extends Position {
  /**
   * The ids the text may mean: as it is written and, if that differs, decoded
   * from CSS escapes and percent-encoding. Browsers look for both.
   */
  ids: readonly string[];
}

export type IdReference = IdPosition & Place;

/**
 * Attributes that hold an id or a list of ids, separated by whitespace:
 * ARIA relations, and HTML ones inside `<foreignObject>`.
 */
const idLists: ReadonlySet<string> = new Set([
  "for",
  "form",
  "headers",
  "itemref",
  "list",
  "popovertarget",
  "commandfor",
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
]);

/** The attributes of an animation that hold values of the animated one. */
export const animationValues: ReadonlySet<string> = new Set([
  "values",
  "from",
  "to",
  "by",
]);

/** Whether an attribute is a link, whatever the prefix for XLink is. */
const isHref = (name: string): boolean =>
  name === "href" || name.endsWith(":href");

/** Whether an attribute of an element is a link, or a value of one that an animation sets. */
const holdsLink = ({ attributes }: SvgElement, name: string): boolean =>
  isHref(name) ||
  (animationValues.has(name) &&
    isHref((attributes.attributeName ?? "").trim()));

/** Whether an attribute is the timing of an animation. */
export const isTiming = (name: string): boolean =>
  name === "begin" || name === "end";

/** Replaces CSS escapes with the characters they stand for. */
export const decodeCss = (text: string): string =>
  text.replace(
    /\\(?:([\da-f]{1,6})(?:\r\n|[ \t\r\n\f])?|([\s\S]))/gi,
    (_, hex: string | undefined, char: string | undefined) => {
      if (hex === undefined) return char ?? "";
      const code = parseInt(hex, 16);
      return code > 0x10ffff ? "\ufffd" : String.fromCodePoint(code);
    },
  );

/** The ids that the fragment of a URL, without `#`, may mean. */
export function fragmentIds(fragment: string): string[] {
  try {
    const decoded = decodeURIComponent(fragment);
    return decoded === fragment ? [fragment] : [fragment, decoded];
  } catch {
    // Not valid percent-encoding, so it means what is written.
    return [fragment];
  }
}

/**
 * A `url()` up to the end of its value or the closing quote, with the value
 * in double quotes, in single quotes or without any.
 */
const urls =
  /url\(\s*(?:"((?:[^"\\]|\\[\s\S])*)"|'((?:[^'\\]|\\[\s\S])*)'|((?:[^\\"'()\s]|\\[\s\S])+))/gi;

/** One character of a CSS name, escaped or not. */
const nameChar =
  /(?:\\[\da-f]{1,6}[ \t\r\n\f]?|\\[^\r\n\f]|[\w-]|[\u0080-\uffff])/;

/** The patterns above, for other scanners of CSS. */
export const cssPatterns: { urls: RegExp; nameChar: RegExp } = {
  urls,
  nameChar,
};

/**
 * Matches the parts of a style sheet that matter for ids. Comments, strings
 * and names are matched so that nothing inside them is taken for something
 * else.
 *
 * It is built on each call: a call at the top level of the module would stay
 * in every bundle.
 */
function cssTokens(): RegExp {
  const char = nameChar.source;
  return new RegExp(
    [
      String.raw`/\*[\s\S]*?(?:\*/|$)`,
      urls.source,
      String.raw`"(?:[^"\\\n]|\\[\s\S])*"?`,
      String.raw`'(?:[^'\\\n]|\\[\s\S])*'?`,
      `#(${char}+)`,
      String.raw`@import(?![\w-])`,
      // An attribute selector: the name and, after an operator, the value.
      String.raw`\[\s*(?:[\w*-]*\|(?!=))?(${char}+)\s*(?:[~|^$*]?=\s*("[^"]*"|'[^']*'|[^\]\s]*))?`,
      "[{};]",
      `${char}+`,
    ].join("|"),
    "gi",
  );
}

/** The reference in a match whose first three groups are those of `url`. */
function urlReference(match: RegExpExecArray): IdPosition | undefined {
  const quoted = match[1] ?? match[2];
  const text = quoted ?? match[3];
  if (text === undefined) return undefined;
  const hash = /^\s*#(?=.)/s.exec(text);
  if (hash === null) return undefined;
  const end = match.index + match[0].length - (quoted === undefined ? 0 : 1);
  return {
    ids: fragmentIds(decodeCss(text.slice(hash[0].length)).trimEnd()),
    index: end - text.length + hash[0].length,
  };
}

/** Finds the ids an attribute refers to, in the order they are written. */
function scanAttribute(
  element: SvgElement,
  name: string,
  value: string,
): IdPosition[] {
  const found: IdPosition[] = [];
  const add = (pattern: RegExp, read: (text: string) => string[]) => {
    for (const match of value.matchAll(pattern)) {
      const text = match[1] ?? "";
      // The group is the end of every pattern.
      const index = match.index + match[0].length - text.length;
      found.push({ ids: read(text), index });
    }
  };

  if (isHref(name)) {
    add(/^\s*#(.*\S)/gs, fragmentIds);
  } else if (holdsLink(element, name)) {
    add(/(?<=^|;)\s*#([^;]*[^;\s])/g, fragmentIds);
  } else if (isTiming(name)) {
    // `a.click`, `b.end+1s; c.begin`, with `\` before a character of the id
    // that would mean something else. A digit after the dot is a time.
    add(/(?<=^|;)\s*((?:\\[\s\S]|[^\\.;\s(+])+)(?=\.[A-Za-z])/g, (text) => [
      text,
      text.replace(/\\([\s\S])/g, "$1"),
    ]);
  } else if (idLists.has(name)) {
    add(/(\S+)/g, (text) => [text]);
  } else {
    for (const match of value.matchAll(urls)) {
      const reference = urlReference(match);
      if (reference) found.push(reference);
    }
  }
  return found;
}

/**
 * Whether an attribute selector may match by an id or by a reference to one.
 */
function selectsById(name: string, value: string | undefined): boolean {
  const plain = decodeCss(name).toLowerCase();
  if (plain === "id") return true;
  if (value === undefined) return false;
  return (
    isHref(plain) ||
    isTiming(plain) ||
    idLists.has(plain) ||
    decodeCss(value).includes("#")
  );
}

/**
 * Finds the ids a style sheet refers to, in the order they are written: in
 * selectors such as `#a` and in `url(#a)`. It is not `complete` when it may
 * refer to others: it imports a style sheet, or has an attribute selector
 * such as `[id^="a"]`.
 */
function scanStyleText(text: string): {
  found: IdPosition[];
  complete: boolean;
} {
  const found: IdPosition[] = [];
  let complete = true;
  // What is before a `{` is a selector, and what is before a `;` or `}` a
  // value, in which `#abc` is a color. So these wait for what comes next.
  let hashes: IdPosition[] = [];
  let selectsUnknown = false;
  for (const match of text.matchAll(cssTokens())) {
    const [token, , , , hash, attribute, value] = match;
    if (/^@import$/i.test(token)) {
      complete = false;
    } else if (hash !== undefined) {
      hashes.push({ ids: [decodeCss(hash)], index: match.index + 1 });
    } else if (attribute !== undefined) {
      selectsUnknown ||= selectsById(attribute, value);
    } else if (token === "{" || token === "}" || token === ";") {
      if (token === "{") {
        if (selectsUnknown) complete = false;
        found.push(...hashes);
      }
      hashes = [];
      selectsUnknown = false;
    } else {
      const reference = urlReference(match);
      if (reference) found.push(reference);
    }
  }
  return { found: found.sort((a, b) => a.index - b.index), complete };
}

/**
 * Finds places in the text of a `<style>` with a function that takes the whole
 * text and returns them in order, or `undefined`, which is returned as it is.
 */
export function scanStyleElement<Found extends Position>(
  element: SvgElement,
  scan: (text: string) => Found[] | undefined,
): (Found & { element: SvgElement; node: SvgText | SvgCData })[] | undefined {
  // A sheet may be split over several nodes, such as text and CDATA.
  const nodes = element.children.filter(
    (node) => isText(node) || isCData(node),
  );
  const positions = scan(nodes.map(({ value }) => value).join(""));
  if (positions === undefined) return undefined;
  const found: (Found & { element: SvgElement; node: SvgText | SvgCData })[] =
    [];
  let start = 0;
  for (const node of nodes) {
    const end = start + node.value.length;
    for (const position of positions) {
      const { index } = position;
      if (index >= start && index < end) {
        found.push({ ...position, index: index - start, element, node });
      }
    }
    start = end;
  }
  return found;
}

/** Whether a document links a style sheet with `<?xml-stylesheet?>`. */
const linksStyleSheet = (parent: SvgParent): boolean =>
  parent.type === "document" &&
  parent.children.some(
    (node) => node.type === "instruction" && node.target === "xml-stylesheet",
  );

/** The name of an element without its namespace prefix. */
export const localName = ({ name }: SvgElement): string =>
  name.slice(name.indexOf(":") + 1);

/**
 * Whether an element runs code, which may look up any element by its id or
 * class: a `<script>`, an event handler or a `javascript:` link.
 */
const runsCode = (element: SvgElement): boolean =>
  localName(element) === "script" ||
  Object.entries(element.attributes).some(
    ([name, value]) =>
      name.startsWith("on") || (isHref(name) && /^\s*javascript:/i.test(value)),
  );

/**
 * Whether something outside of the values that can be read may refer to the
 * elements: code, or a style sheet that is linked.
 */
export const hasUnknownReferences = (
  parent: SvgParent,
  elements: readonly SvgElement[],
): boolean => linksStyleSheet(parent) || elements.some(runsCode);

/** Lists an element and its descendants, or those of a document. */
export function listElements(parent: SvgParent): SvgElement[] {
  const elements = findAll(parent, isElement);
  if (parent.type === "element") elements.unshift(parent);
  return elements;
}

/**
 * The ids that elements link to with `href`, whatever its prefix is, also with
 * one that an animation sets. A `<use>` may draw the elements with these ids
 * again.
 */
export function linkedIds(elements: readonly SvgElement[]): Set<string> {
  const linked = new Set<string>();
  for (const element of elements) {
    for (const [name, value] of Object.entries(element.attributes)) {
      if (!holdsLink(element, name)) continue;
      for (const { ids } of scanAttribute(element, name, value)) {
        for (const id of ids) linked.add(id);
      }
    }
  }
  return linked;
}

/** The text of each `<style>` among elements, whatever its prefix is. */
export const styleTexts = (elements: readonly SvgElement[]): string[] =>
  elements
    .filter((element) => localName(element) === "style")
    .map(({ children }) =>
      children.map((node) => ("value" in node ? node.value : "")).join(""),
    );

/**
 * Finds every reference to an id in a document or element, those in one value
 * in the order they are written, whether or not an element has the id.
 *
 * It is not `complete` when something may refer to ids in a way that cannot be
 * read: a `<script>`, an event handler, a style sheet that is imported or
 * linked, or an attribute selector that matches ids or references.
 */
export function scanIdReferences(parent: SvgParent): {
  references: IdReference[];
  complete: boolean;
} {
  const elements = listElements(parent);
  const references: IdReference[] = [];
  let complete = !hasUnknownReferences(parent, elements);
  for (const element of elements) {
    for (const [attribute, value] of Object.entries(element.attributes)) {
      for (const position of scanAttribute(element, attribute, value)) {
        references.push({ ...position, element, attribute });
      }
    }
    if (localName(element) === "style") {
      const found = scanStyleElement(element, (text) => {
        const sheet = scanStyleText(text);
        complete &&= sheet.complete;
        return sheet.found;
      });
      references.push(...(found ?? []));
    }
  }
  return { references, complete };
}

/**
 * Finds every reference as `scanIdReferences` does, or returns `undefined` when
 * some may be missing.
 */
export function findIdReferences(parent: SvgParent): IdReference[] | undefined {
  const { references, complete } = scanIdReferences(parent);
  return complete ? references : undefined;
}
