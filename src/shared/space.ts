/**
 * Whether a character is SVG whitespace: space, tab, line feed, form feed or
 * carriage return.
 */
export function isWhitespace(char: string | undefined): boolean {
  return (
    char === " " ||
    char === "\t" ||
    char === "\n" ||
    char === "\f" ||
    char === "\r"
  );
}

/** Does what `isWhitespace` does, for the code of a character. */
export const isWhitespaceCode = (code: number): boolean =>
  code === 0x20 || code === 0x9 || code === 0xa || code === 0xd || code === 0xc;

/** Returns the index after the whitespace that starts at `position`. */
export function skipWhitespace(text: string, position: number): number {
  while (isWhitespace(text[position])) position++;
  return position;
}

/**
 * Removes SVG whitespace around a value. SVG ignores it in attribute values.
 */
export function trimWhitespace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isWhitespace(text[start])) start++;
  while (end > start && isWhitespace(text[end - 1])) end--;
  return text.slice(start, end);
}
