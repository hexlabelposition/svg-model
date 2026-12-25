import { cssPatterns, decodeCss } from "./scan";

/** A part of a style sheet that matters for names and selectors. */
export interface Token {
  type: "class" | "at" | "attribute" | "string" | "word" | "mark";
  /** The decoded name, or the character of a mark. */
  name: string;
  index: number;
  /** Whether an attribute selector compares the value. */
  compares?: boolean;
}

/**
 * Splits a style sheet or the value of `style` into the tokens that matter
 * here. Comments and `url()` are left out.
 *
 * The pattern is built on each call: a call at the top level of the module
 * would stay in every bundle.
 */
export function tokenize(text: string): Token[] {
  const char = cssPatterns.nameChar.source;
  const pattern = new RegExp(
    [
      String.raw`/\*[\s\S]*?(?:\*/|$)`,
      cssPatterns.urls.source,
      String.raw`("(?:[^"\\\n]|\\[\s\S])*"?|'(?:[^'\\\n]|\\[\s\S])*'?)`,
      // A number may start with a dot, a class name not with a digit.
      String.raw`\.(?!-?\d)(${char}+)`,
      `@(${char}+)`,
      String.raw`\[\s*(?:[\w*-]*\|(?!=))?(${char}+)\s*([~|^$*]?=\s*(?:"[^"]*"|'[^']*'|[^\]\s]*))?`,
      `(${char}+)`,
      "([{}();:,#])",
    ].join("|"),
    "gi",
  );
  const tokens: Token[] = [];
  for (const match of text.matchAll(pattern)) {
    const { index } = match;
    const [, , , , string, className, at, attribute, value, word, mark] = match;
    if (string !== undefined) {
      const name = decodeCss(string.slice(1, -1));
      tokens.push({ type: "string", name, index: index + 1 });
    } else if (className !== undefined) {
      const name = decodeCss(className);
      tokens.push({ type: "class", name, index: index + 1 });
    } else if (at !== undefined) {
      const name = decodeCss(at).toLowerCase();
      tokens.push({ type: "at", name, index });
    } else if (attribute !== undefined) {
      const name = decodeCss(attribute).toLowerCase();
      const compares = value !== undefined;
      tokens.push({ type: "attribute", name, index, compares });
    } else if (word !== undefined && !/^-?\d/.test(word)) {
      tokens.push({ type: "word", name: decodeCss(word), index });
    } else if (mark !== undefined) {
      tokens.push({ type: "mark", name: mark, index });
    }
  }
  return tokens;
}

export const isOpening = (token: Token | undefined): boolean =>
  token?.type === "mark" && token.name === "(";

export const withoutVendor = (name: string): string =>
  name.toLowerCase().replace(/^-[a-z]+-/, "");
