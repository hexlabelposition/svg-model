import type { SvgSourcePoint } from "../ast";
import { createPointTracker } from "./position";

/**
 * What `parseLenient()` repaired.
 *
 * Codes are stable: an existing code changes only in a major release, new
 * codes may appear in a minor one.
 *
 * - `UNCLOSED_ELEMENT`: an element without an end tag was closed.
 * - `UNMATCHED_END_TAG`: an end tag that closes no element was skipped.
 * - `UNDECLARED_PREFIX`: a namespace prefix was declared on the root; reported
 *   where it is used first.
 * - `UNDEFINED_ENTITY`: a reference such as `&nbsp;` was kept as text.
 * - `INVALID_REFERENCE`: a `&` that starts no reference was kept as text, or a
 *   reference to a character not allowed in XML became U+FFFD.
 * - `INVALID_CHARACTER`: a character not allowed in XML became U+FFFD.
 * - `INVALID_ATTRIBUTE`: an attribute without a value, quotes or whitespace
 *   before it, or with a `<` in its value, was read, or characters in a tag
 *   that start no attribute were skipped.
 * - `DROPPED_ATTRIBUTE`: an attribute that repeats another one, or whose name or
 *   namespace is not valid, was dropped.
 * - `UNTERMINATED_MARKUP`: a comment, CDATA section, processing instruction or
 *   tag ran to the end of the input.
 * - `INVALID_COMMENT`: a comment with `--` in it was rewritten.
 * - `INVALID_TEXT`: a `<` that starts no markup, or a `]]>`, was kept as text.
 * - `INVALID_MARKUP`: a doctype, XML declaration, processing instruction or end
 *   tag with an error in its syntax or place was read.
 * - `DROPPED_MARKUP`: one of these, or other markup, was dropped.
 * - `DROPPED_CONTENT`: text or an element outside the root was dropped, with
 *   everything in it.
 */
export type SvgRepairCode =
  | "UNCLOSED_ELEMENT"
  | "UNMATCHED_END_TAG"
  | "UNDECLARED_PREFIX"
  | "UNDEFINED_ENTITY"
  | "INVALID_REFERENCE"
  | "INVALID_CHARACTER"
  | "INVALID_ATTRIBUTE"
  | "DROPPED_ATTRIBUTE"
  | "UNTERMINATED_MARKUP"
  | "INVALID_COMMENT"
  | "INVALID_TEXT"
  | "INVALID_MARKUP"
  | "DROPPED_MARKUP"
  | "DROPPED_CONTENT";

/**
 * One repair of `parseLenient()`, with the place in the input where the
 * problem starts, counted as in `SvgParseError`.
 *
 * @example
 * ```ts
 * // <svg><g></svg>
 * const repair: SvgRepair = {
 *   code: "UNCLOSED_ELEMENT",
 *   name: "g",
 *   line: 1,
 *   column: 6,
 *   offset: 5,
 * };
 * ```
 */
export interface SvgRepair extends SvgSourcePoint {
  /** What was repaired. */
  code: SvgRepairCode;
  /** The name of the element, attribute, prefix or entity, if there is one. */
  name?: string;
}

/** A repair before its line is known. */
export type FoundRepair = Pick<SvgRepair, "code" | "name" | "offset">;

/** Passes repairs on in the order of the input. */
export function reportRepairs(
  input: string,
  repairs: FoundRepair[],
  onRepair: (repair: SvgRepair) => void,
): void {
  const pointAt = createPointTracker(input);
  repairs.sort((a, b) => a.offset - b.offset);
  for (const { offset, ...repair } of repairs) {
    onRepair({ ...repair, ...pointAt(offset) });
  }
}
