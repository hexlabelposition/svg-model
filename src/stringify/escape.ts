import { findInvalidXmlChar } from "../shared";

// Characters escaped in text and in attribute values, with and without the
// `g` flag: `test()` with `g` would depend on `lastIndex`.
const TEXT_SPECIAL = /[&<>\r]/;
const TEXT_SPECIAL_ALL = /[&<>\r]/g;
const ATTRIBUTE_SPECIAL = /[&<"\t\n\r]/;
const ATTRIBUTE_SPECIAL_ALL = /[&<"\t\n\r]/g;

/**
 * Values longer than this are checked for special characters with
 * `includes()`, which engines run with vectorized native code. A character
 * class makes the engine test every character in turn, which is several times
 * slower on long values that need no escaping, such as path data. Short
 * values are faster with a single regular expression.
 */
const LONG_VALUE = 256;

/**
 * Escapes text content: `&`, `<` and `>` become references, and so does `\r`,
 * which `parse()` would otherwise turn into `\n`.
 *
 * @throws {TypeError} If the text contains a character not allowed in XML.
 */
export function escapeText(value: string): string {
  checkChars(value, "text");
  const special =
    value.length > LONG_VALUE
      ? value.includes("&") ||
        value.includes("<") ||
        value.includes(">") ||
        value.includes("\r")
      : TEXT_SPECIAL.test(value);
  return special ? value.replace(TEXT_SPECIAL_ALL, escapeChar) : value;
}

/**
 * Escapes an attribute value for double quotes: `&`, `<` and `"` become
 * references, and so do tab, `\n` and `\r`, which `parse()` would otherwise
 * turn into spaces.
 *
 * @throws {TypeError} If the value contains a character not allowed in XML.
 */
export function escapeAttribute(value: string): string {
  checkChars(value, "attribute value");
  const special =
    value.length > LONG_VALUE
      ? value.includes("&") ||
        value.includes("<") ||
        value.includes('"') ||
        value.includes("\t") ||
        value.includes("\n") ||
        value.includes("\r")
      : ATTRIBUTE_SPECIAL.test(value);
  return special ? value.replace(ATTRIBUTE_SPECIAL_ALL, escapeChar) : value;
}

function escapeChar(char: string): string {
  switch (char) {
    case "&":
      return "&amp;";
    case "<":
      return "&lt;";
    case ">":
      return "&gt;";
    case '"':
      return "&quot;";
    case "\t":
      return "&#9;";
    case "\n":
      return "&#10;";
    default:
      return "&#13;";
  }
}

/**
 * Checks a value that is written without escaping, such as a comment or CDATA
 * section: every character must be allowed in XML, and `\r` is rejected
 * because `parse()` would turn it into `\n`.
 *
 * @throws {TypeError} If the value contains such a character.
 */
export function checkRaw(value: string, context: string): void {
  checkChars(value, context);
  if (value.includes("\r")) {
    throw new TypeError(`A ${context} cannot contain '\\r'`);
  }
}

/**
 * Checks that every character of `value` is allowed in XML, with one native
 * regular expression pass.
 */
function checkChars(value: string, context: string): void {
  const index = findInvalidXmlChar(value);
  if (index === -1) return;
  const char = value.charCodeAt(index);
  const hex = char.toString(16).toUpperCase().padStart(4, "0");
  throw new TypeError(`Character U+${hex} is not allowed in XML (${context})`);
}
