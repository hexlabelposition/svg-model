import {
  listElements,
  localName,
  type SvgElement,
  type SvgParent,
} from "../ast";
import { scanStyleElement } from "./scan";
import { tokenize, withoutVendor, type Token } from "./tokens";

/** At-rules whose block holds rules for elements. */
const groups: ReadonlySet<string> = new Set([
  "container",
  "document",
  "layer",
  "media",
  "scope",
  "starting-style",
  "supports",
]);

/**
 * Whether every selector in a list has a class or an id of its own, outside
 * of functions such as `:not()`, and none selects the root, by `svg` or
 * `:root`.
 */
function areNamed(tokens: readonly Token[]): boolean {
  let depth = 0;
  let named = false;
  for (const [index, { type, name }] of tokens.entries()) {
    const before = tokens[index - 1];
    const follows = (mark: string): boolean =>
      before?.type === "mark" && before.name === mark;
    if (type === "class" || (type === "mark" && name === "#")) {
      named ||= depth === 0;
    } else if (type === "word") {
      const word = name.toLowerCase();
      if (follows(":") ? word === "root" : word === "svg" && !follows("#")) {
        return false;
      }
    } else if (type === "mark") {
      if (name === "(") depth++;
      if (name === ")") depth--;
      if (name === "," && depth === 0) {
        if (!named) return false;
        named = false;
      }
    }
  }
  return named;
}

/** Whether a rule in a style sheet selects as `selectsGlobally` tells. */
function hasGlobalRule(text: string): boolean {
  // Whether the rules in each block that is open are for any element. Those
  // in a rule for named elements are not, and `@keyframes` has none.
  const open: boolean[] = [];
  let waiting: Token[] = [];
  for (const token of tokenize(text)) {
    if (token.type !== "mark" || !"{};".includes(token.name)) {
      waiting.push(token);
      continue;
    }
    if (token.name === "}") open.pop();
    if (token.name === "{") {
      const rule = waiting.find(({ type }) => type === "at");
      const outer = open.at(-1) ?? true;
      if (outer && rule === undefined && !areNamed(waiting)) return true;
      open.push(
        outer && rule !== undefined && groups.has(withoutVendor(rule.name)),
      );
    }
    waiting = [];
  }
  return false;
}

/**
 * Whether a `<style>` in a document or element has a selector that would match
 * elements of other SVGs in the same document, such as `path` or `*`, or that
 * selects the root.
 */
export function selectsGlobally(parent: SvgParent): boolean {
  const isGlobal = (element: SvgElement): boolean => {
    let found = false;
    scanStyleElement(element, (text) => {
      found = hasGlobalRule(text);
      return undefined;
    });
    return found;
  };
  return listElements(parent).some(
    (element) => localName(element) === "style" && isGlobal(element),
  );
}
