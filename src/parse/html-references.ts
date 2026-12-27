import { isXmlChar } from "../shared";
import { report, type State } from "./lenient";

/**
 * The HTML entities that are common in pages, of over 2,000: names and
 * characters in turn.
 */
const common =
  "amp & lt < gt > quot \" apos ' nbsp \u00A0 shy \u00AD copy © reg ® trade ™ deg ° plusmn ± times × minus − middot · bull • hellip … ndash – mdash — lsquo ‘ rsquo ’ sbquo ‚ ldquo “ rdquo ” bdquo „ laquo « raquo » larr ← uarr ↑ rarr → darr ↓ euro €";

/** Those of them that HTML also reads without the semicolon. */
const legacy =
  /^(?:amp|lt|gt|quot|nbsp|shy|copy|reg|deg|plusmn|times|middot|laquo|raquo)/;

/** What the code points 0x80 to 0x9F mean in HTML: those of Windows-1252. */
const windows1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ";

export type HtmlEntities = ReadonlyMap<string, string>;

export function createHtmlEntities(): HtmlEntities {
  // Not split at \s, which a no-break space is.
  const parts = common.split(" ");
  return new Map(
    parts.flatMap((name, index) =>
      index % 2 === 0 ? [[name, parts[index + 1] ?? ""] as const] : [],
    ),
  );
}

/** Reads the character reference at `start`, and returns it with its end. */
function readNumber(state: State, start: number): [string, number] {
  const pattern = /&#(?:[xX]([0-9a-fA-F]+)|([0-9]+));?/y;
  pattern.lastIndex = start;
  const match = pattern.exec(state.scanner.input);
  if (match === null) {
    report(state, "INVALID_REFERENCE", start);
    return ["&", start + 1];
  }
  const [text, hex, decimal = ""] = match;
  const end = start + text.length;
  const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
  if (code >= 0x80 && code <= 0x9f) {
    return [windows1252.charAt(code - 0x80), end];
  }
  if (isXmlChar(code)) return [String.fromCodePoint(code), end];
  report(state, "INVALID_REFERENCE", start);
  return ["\uFFFD", end];
}

/** Reads the reference at `start`, a `&`, and returns it with its end. */
function readReference(
  state: State,
  entities: HtmlEntities,
  start: number,
  inAttribute: boolean,
): [string, number] {
  const { input } = state.scanner;
  if (input[start + 1] === "#") return readNumber(state, start);

  const pattern = /[a-zA-Z][a-zA-Z0-9]*/y;
  pattern.lastIndex = start + 1;
  const name = pattern.exec(input)?.[0];
  // A `&` alone is text, which HTML allows.
  if (name === undefined) return ["&", start + 1];
  const end = start + 1 + name.length;
  if (input[end] === ";") {
    const value = entities.get(name);
    if (value !== undefined) return [value, end + 1];
    report(state, "UNDEFINED_ENTITY", start, name);
    return [input.slice(start, end + 1), end + 1];
  }
  const short = legacy.exec(name)?.[0];
  // Not in an address such as `?a=1&copy=2`.
  if (
    short === undefined ||
    (inAttribute && (short !== name || input[end] === "="))
  ) {
    return [input.slice(start, end), end];
  }
  return [entities.get(short) ?? "", start + 1 + short.length];
}

/** Returns the input in `[start, end)` with its references decoded. */
export function decodeHtml(
  state: State,
  entities: HtmlEntities,
  start: number,
  end: number,
  inAttribute: boolean,
): string {
  const { scanner } = state;
  let value = "";
  let position = start;
  let amp = scanner.next("&", start);
  while (amp < end) {
    value += scanner.slice(position, amp);
    const [text, next] = readReference(state, entities, amp, inAttribute);
    value += text;
    position = next;
    amp = scanner.next("&", position);
  }
  return value + scanner.slice(position, end);
}
