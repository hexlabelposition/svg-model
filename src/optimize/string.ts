import { parse } from "../parse";
import { stringify } from "../stringify";
import { optimizeDocument } from "./document";

/**
 * Makes SVG markup smaller and keeps its picture: `parse`,
 * `optimizeDocument` and `stringify` in one call.
 *
 * It does exactly what `optimizeDocument` does, with the same limits: run it
 * on the original rather than on its own output, and do not rely on the exact
 * output. To change something else in the document, or to read markup that is
 * not well-formed with `parseLenient`, call the three functions one by one.
 *
 * @example
 * ```ts
 * optimizeSvgString('<svg><!-- a --><path fill="#ff0000" d="M 0 0 L 9 0 L 9 9 Z"/></svg>');
 * // <svg><path fill="red" d="m0 0h9v9z"/></svg>
 * ```
 *
 * @throws {SvgParseError} If the input is not well-formed, as in `parse`.
 */
export function optimizeSvgString(input: string): string {
  const document = parse(input);
  optimizeDocument(document);
  return stringify(document);
}
