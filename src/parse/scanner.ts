import { isXmlWhitespace, scanName, scanXmlChar } from "../shared";
import { createParseError, type SvgParseErrorCode } from "./errors";

/**
 * Strings the scanner finds with `next()`.
 */
export type Search = "<" | "&" | "\t" | "\n" | "\r" | "]]>";

/**
 * The index of a search string in the cache of `Scanner.next()`.
 */
function slotOf(search: Search): number {
  switch (search) {
    case "<":
      return 0;
    case "&":
      return 1;
    case "\t":
      return 2;
    case "\n":
      return 3;
    case "\r":
      return 4;
    case "]]>":
      return 5;
  }
}

export class Scanner {
  readonly input: string;
  pos = 0;
  /**
   * The offset of the next occurrence of each search string found so far,
   * by `slotOf()`.
   */
  private readonly nextIndex: number[] = [-1, -1, -1, -1, -1, -1];

  constructor(input: string) {
    this.input = input;
  }

  /**
   * Returns the offset of the next `search` at or after `from`, or the input
   * length if there is none. A search runs again only once `from` has moved
   * past the previous result, so the input is scanned for each string at most
   * once in total, with native `indexOf()`.
   */
  next(search: Search, from: number): number {
    const slot = slotOf(search);
    const cached = this.nextIndex[slot] ?? -1;
    if (cached >= from) return cached;
    const index = this.input.indexOf(search, from);
    const result = index === -1 ? this.input.length : index;
    this.nextIndex[slot] = result;
    return result;
  }

  /**
   * Throws an `SvgParseError` for a problem at `offset`, by default the
   * current position.
   */
  fail(
    code: SvgParseErrorCode,
    message: string,
    offset: number = this.pos,
  ): never {
    throw createParseError(code, message, this.input, offset);
  }

  /**
   * Returns the UTF-16 code unit at the current position, or `NaN` at the end.
   */
  peek(): number {
    return this.input.charCodeAt(this.pos);
  }

  startsWith(text: string): boolean {
    return this.input.startsWith(text, this.pos);
  }

  /**
   * Moves past `text` if the input continues with it.
   */
  eat(text: string): boolean {
    if (!this.startsWith(text)) return false;
    this.pos += text.length;
    return true;
  }

  expect(text: string): void {
    if (!this.eat(text)) {
      this.fail("MALFORMED_XML", `Expected '${text}'${this.found()}`);
    }
  }

  /**
   * Skips whitespace and returns whether there was any.
   */
  skipWhitespace(): boolean {
    const start = this.pos;
    while (isXmlWhitespace(this.peek())) this.pos++;
    return this.pos > start;
  }

  requireWhitespace(): void {
    if (!this.skipWhitespace()) {
      this.fail("MALFORMED_XML", `Expected whitespace${this.found()}`);
    }
  }

  readName(): string {
    const start = this.pos;
    const end = scanName(this.input, start);
    if (end === start) {
      this.fail("MALFORMED_XML", `Expected a name${this.found()}`);
    }
    this.pos = end;
    return this.input.slice(start, end);
  }

  /**
   * Reads a literal in single or double quotes without interpreting
   * references, and returns its content.
   */
  readQuoted(): string {
    const quote = this.peek();
    if (quote !== 0x22 && quote !== 0x27) {
      this.fail("MALFORMED_XML", `Expected a quoted value${this.found()}`);
    }
    const start = this.pos + 1;
    const end = this.input.indexOf(quote === 0x22 ? '"' : "'", start);
    if (end === -1) this.fail("MALFORMED_XML", "Unterminated quoted value");
    this.pos = end + 1;
    return this.slice(start, end);
  }

  /**
   * Checks the character at `index`, which the caller did not accept on its
   * fast path, and returns the index after it.
   */
  checkChar(index: number): number {
    const next = scanXmlChar(this.input, index);
    if (next !== -1) return next;
    const char = this.input.charCodeAt(index);
    const hex = char.toString(16).toUpperCase().padStart(4, "0");
    return this.fail("MALFORMED_XML", `Invalid character U+${hex}`, index);
  }

  /**
   * Returns the input in `[start, end)` with line breaks normalized to `\n`,
   * as XML requires.
   */
  slice(start: number, end: number): string {
    return normalizeLineBreaks(this.input.slice(start, end));
  }

  /**
   * Describes what is at the current position, for error messages.
   */
  found(): string {
    if (this.pos >= this.input.length) return ", found the end of input";
    const char = String.fromCodePoint(this.input.codePointAt(this.pos) ?? 0);
    return `, found ${JSON.stringify(char)}`;
  }
}

/**
 * Replaces `\r\n` and `\r` with `\n`.
 */
export function normalizeLineBreaks(text: string): string {
  return text.includes("\r") ? text.replace(/\r\n?/g, "\n") : text;
}
