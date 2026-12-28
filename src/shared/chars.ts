/**
 * Checks whether a code point is allowed in an XML 1.0 document (`Char`).
 */
export function isXmlChar(code: number): boolean {
  return (
    (code >= 0x20 && code <= 0xd7ff) ||
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}

/**
 * Matches a character not allowed in an XML 1.0 document. In Unicode mode a
 * valid surrogate pair is one code point, so the surrogate range matches only
 * lone surrogates. A native regular expression pass over a whole document is
 * several times faster than checking every character in a loop.
 */
const INVALID_XML_CHARS =
  // eslint-disable-next-line no-control-regex -- XML 1.0 forbids these controls.
  /[\0-\x08\v\f\x0E-\x1F\uD800-\uDFFF\uFFFE\uFFFF]/gu;

/**
 * Returns the index of the first character not allowed in XML, or -1.
 */
export function findInvalidXmlChar(text: string): number {
  INVALID_XML_CHARS.lastIndex = 0;
  const match = INVALID_XML_CHARS.exec(text);
  return match === null ? -1 : match.index;
}

/**
 * Replaces every character not allowed in XML with U+FFFD. Each one is a
 * single UTF-16 code unit, so the length stays the same.
 */
export function replaceInvalidXmlChars(text: string): string {
  return findInvalidXmlChar(text) === -1
    ? text
    : text.replace(INVALID_XML_CHARS, "\uFFFD");
}

/**
 * Checks whether a code point is XML whitespace (`S`): space, tab, line feed
 * or carriage return.
 */
export function isXmlWhitespace(code: number): boolean {
  return code === 0x20 || code === 0xa || code === 0x9 || code === 0xd;
}

/**
 * Checks whether a code point can start an XML name (`NameStartChar`).
 */
export function isNameStartChar(code: number): boolean {
  if (code < 0x80) {
    return (
      (code >= 0x61 && code <= 0x7a) ||
      (code >= 0x41 && code <= 0x5a) ||
      code === 0x5f ||
      code === 0x3a
    );
  }
  return (
    (code >= 0xc0 && code <= 0xd6) ||
    (code >= 0xd8 && code <= 0xf6) ||
    (code >= 0xf8 && code <= 0x2ff) ||
    (code >= 0x370 && code <= 0x37d) ||
    (code >= 0x37f && code <= 0x1fff) ||
    (code >= 0x200c && code <= 0x200d) ||
    (code >= 0x2070 && code <= 0x218f) ||
    (code >= 0x2c00 && code <= 0x2fef) ||
    (code >= 0x3001 && code <= 0xd7ff) ||
    (code >= 0xf900 && code <= 0xfdcf) ||
    (code >= 0xfdf0 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0xeffff)
  );
}

/**
 * Checks whether a code point can appear in an XML name after the first
 * character (`NameChar`).
 */
export function isNameChar(code: number): boolean {
  if (code < 0x80) {
    return (
      isNameStartChar(code) ||
      (code >= 0x30 && code <= 0x39) ||
      code === 0x2d ||
      code === 0x2e
    );
  }
  return (
    isNameStartChar(code) ||
    code === 0xb7 ||
    (code >= 0x300 && code <= 0x36f) ||
    (code >= 0x203f && code <= 0x2040)
  );
}

/**
 * Returns the index right after the XML name that starts at `start`, or
 * `start` if no name starts there.
 */
export function scanName(text: string, start: number): number {
  // Fast path for ASCII names, which almost every SVG uses.
  let index = start;
  let char = text.charCodeAt(index);
  if (!(
    (char >= 0x61 && char <= 0x7a) ||
    (char >= 0x41 && char <= 0x5a) ||
    char === 0x5f ||
    char === 0x3a
  )) {
    return char >= 0x80 ? scanUnicodeName(text, start) : start;
  }
  for (;;) {
    char = text.charCodeAt(++index);
    if (
      (char >= 0x61 && char <= 0x7a) ||
      (char >= 0x41 && char <= 0x5a) ||
      (char >= 0x30 && char <= 0x3a) ||
      char === 0x2d ||
      char === 0x2e ||
      char === 0x5f
    ) {
      continue;
    }
    return char >= 0x80 ? scanUnicodeName(text, start) : index;
  }
}

/**
 * Scans a name that contains a character outside ASCII.
 */
function scanUnicodeName(text: string, start: number): number {
  let index = start;
  let code = text.codePointAt(index);
  if (code === undefined || !isNameStartChar(code)) return start;

  do {
    index += code > 0xffff ? 2 : 1;
    code = text.codePointAt(index);
  } while (code !== undefined && isNameChar(code));

  return index;
}

/**
 * Returns the index after the character at `index` if it is allowed in XML,
 * or -1 if it is not. A surrogate pair counts as one character; a lone
 * surrogate is not allowed.
 */
export function scanXmlChar(text: string, index: number): number {
  const char = text.charCodeAt(index);
  if (
    (char >= 0x20 && char <= 0xd7ff) ||
    char === 0x9 ||
    char === 0xa ||
    char === 0xd ||
    (char >= 0xe000 && char <= 0xfffd)
  ) {
    return index + 1;
  }
  if (char >= 0xd800 && char <= 0xdbff) {
    const next = text.charCodeAt(index + 1);
    if (next >= 0xdc00 && next <= 0xdfff) return index + 2;
  }
  return -1;
}

/** Checks whether a text is a version an XML declaration can have: `1.0`. */
export const isXmlVersion = (text: string): boolean => /^1\.[0-9]+$/.test(text);

/** Checks whether a text can name an encoding in an XML declaration. */
export const isEncodingName = (text: string): boolean =>
  /^[A-Za-z][A-Za-z0-9._-]*$/.test(text);
