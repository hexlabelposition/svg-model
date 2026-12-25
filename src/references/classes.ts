import type { SvgParent } from "../ast";
import { checkPrefix, insertPrefix } from "./insert";
import {
  animationValues,
  cssPatterns,
  decodeCss,
  hasUnknownReferences,
  listElements,
  localName,
  scanStyleElement,
  type Place,
  type Position,
} from "./scan";

/** A place where the name of a class or of `@keyframes` is written. */
interface NamePosition extends Position {
  name: string;
  /**
   * `rule` for the name in `@keyframes a`, and `animation` for a word in the
   * value of an animation, which may be such a name.
   */
  kind: "class" | "rule" | "animation";
}

/**
 * The words that `animation` reads as something else than a name, and
 * `important`, which may follow any value.
 */
const animationKeywords: ReadonlySet<string> = new Set([
  "alternate",
  "alternate-reverse",
  "auto",
  "backwards",
  "both",
  "default",
  "ease",
  "ease-in",
  "ease-in-out",
  "ease-out",
  "forwards",
  "important",
  "infinite",
  "inherit",
  "initial",
  "linear",
  "none",
  "normal",
  "paused",
  "reverse",
  "revert",
  "revert-layer",
  "running",
  "step-end",
  "step-start",
  "unset",
]);

/** The functions an animation may have that cannot give it a name. */
const timingFunctions: ReadonlySet<string> = new Set([
  "calc",
  "cubic-bezier",
  "linear",
  "steps",
]);

interface Token {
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
function tokenize(text: string): Token[] {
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
      "([{}();:])",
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

const isOpening = (token: Token | undefined): boolean =>
  token?.type === "mark" && token.name === "(";

const withoutVendor = (name: string): string =>
  name.toLowerCase().replace(/^-[a-z]+-/, "");

/**
 * Finds the names in what comes before a `{`, or returns `undefined` when it
 * may select by class in a way that cannot be read.
 */
function scanPrelude(tokens: readonly Token[]): NamePosition[] | undefined {
  const at = tokens.findIndex(({ type }) => type === "at");
  const rule = tokens[at]?.name;
  if (rule !== undefined && withoutVendor(rule) === "keyframes") {
    const name = tokens[at + 1];
    return name ? [{ name: name.name, index: name.index, kind: "rule" }] : [];
  }
  // The dots of others are not classes, as in `@layer base.icons`.
  if (rule !== undefined && rule !== "scope" && rule !== "supports") return [];
  if (
    tokens.some(
      // The names of animations change in `style`.
      ({ name, compares }) =>
        compares && (name === "class" || name === "style"),
    )
  ) {
    return undefined;
  }
  return tokens
    .filter(({ type }) => type === "class")
    .map(({ name, index }) => ({ name, index, kind: "class" }));
}

/**
 * Finds the words that may be a name in a declaration, or returns `undefined`
 * when the name may come from elsewhere, such as a `var()`.
 */
function scanDeclaration(tokens: readonly Token[]): NamePosition[] | undefined {
  const [property, colon, ...value] = tokens;
  if (property?.type !== "word" || colon?.name !== ":") return [];
  const name = withoutVendor(property.name);
  if (name !== "animation" && name !== "animation-name") return [];
  const found: NamePosition[] = [];
  let depth = 0;
  for (const [index, token] of value.entries()) {
    if (token.type === "mark") {
      if (token.name === "(") depth++;
      if (token.name === ")") depth--;
    } else if (isOpening(value[index + 1])) {
      if (!timingFunctions.has(withoutVendor(token.name))) return undefined;
    } else if (depth === 0) {
      found.push({ name: token.name, index: token.index, kind: "animation" });
    }
  }
  return found;
}

/** The names in a style sheet, and whether some may be missing. */
interface Names {
  found: NamePosition[];
  /** Whether a selector or an import may use classes that are not found. */
  unknownClasses: boolean;
  /** Whether an animation may use a name that is not found. */
  unknownAnimations: boolean;
}

/** Finds the names in a style sheet or in the value of `style`. */
function scanNames(text: string): Names {
  const names: Names = {
    found: [],
    unknownClasses: false,
    unknownAnimations: false,
  };
  // What is before a `{` is a selector or an at-rule, and what is before a `;`
  // or `}` a declaration. So tokens wait for what comes next.
  let waiting: Token[] = [];
  const endDeclaration = () => {
    const found = scanDeclaration(waiting);
    if (found === undefined) names.unknownAnimations = true;
    names.found.push(...(found ?? []));
    waiting = [];
  };
  for (const token of tokenize(text)) {
    if (token.type === "at" && token.name === "import") {
      names.unknownClasses = true;
    }
    if (token.type !== "mark" || !"{};".includes(token.name)) {
      waiting.push(token);
    } else if (token.name === "{") {
      const found = scanPrelude(waiting);
      if (found === undefined) names.unknownClasses = true;
      names.found.push(...(found ?? []));
      waiting = [];
    } else {
      endDeclaration();
    }
  }
  // CSS closes what is left open at the end.
  endDeclaration();
  return names;
}

/**
 * Puts a prefix before every class and `@keyframes` name that the `<style>`
 * elements in a document or element use, and before the same names in `class`,
 * `animation` and `animation-name`, so that several SVGs can stand in one HTML
 * page without restyling each other, as those with `.cls-1` do.
 *
 * A class that no `<style>` here selects stays as it is, since the page may
 * style it: in `class="cls-1 icon"` only `cls-1` changes. Values that an
 * animation gives to `class` change as well.
 *
 * Returns `true`, or `false` when it changed nothing because it could not
 * update every name: with a `<script>`, an event handler attribute, a style
 * sheet that is imported or linked, an attribute selector that compares `class`
 * or `style`, such as `[class^="a"]`, or `@keyframes` whose name is a keyword
 * of `animation`, such as `ease`, or may come from a `var()`.
 *
 * Selectors without a class, such as `path` or `*`, still match in the whole
 * page. Ids keep their names; `prefixIds` changes those. The prefix is added on
 * every call, also to a name that starts with it (docs/MODULES.md#references).
 *
 * @example
 * ```ts
 * // <svg><style>.cls-1{fill:red}</style><path class="cls-1 icon"/></svg>
 * prefixClasses(document, "icon1_"); // true
 * // <svg><style>.icon1_cls-1{fill:red}</style><path class="icon1_cls-1 icon"/></svg>
 * ```
 *
 * @throws {TypeError} If the prefix is not an ASCII letter or `_`, followed
 *   by letters, digits, `_` and `-`.
 */
export function prefixClasses(parent: SvgParent, prefix: string): boolean {
  checkPrefix(prefix);
  const elements = listElements(parent);
  if (hasUnknownReferences(parent, elements)) return false;

  const names: (NamePosition & Place)[] = [];
  let unknownAnimations = false;
  for (const element of elements) {
    if (localName(element) === "style") {
      const found = scanStyleElement(element, (text) => {
        const sheet = scanNames(text);
        unknownAnimations ||= sheet.unknownAnimations;
        return sheet.unknownClasses
          ? undefined
          : sheet.found.sort((a, b) => a.index - b.index);
      });
      if (found === undefined) return false;
      names.push(...found);
    }
    const { style } = element.attributes;
    if (style !== undefined) {
      const inline = scanNames(style);
      unknownAnimations ||= inline.unknownAnimations;
      for (const found of inline.found) {
        if (found.kind !== "animation") continue;
        names.push({ ...found, element, attribute: "style" });
      }
    }
  }

  const namesOf = (kind: NamePosition["kind"]): Set<string> =>
    new Set(names.filter((name) => name.kind === kind).map(({ name }) => name));
  const classes = namesOf("class");
  const rules = namesOf("rule");
  if (
    rules.size > 0 &&
    (unknownAnimations ||
      [...rules].some((name) => animationKeywords.has(name.toLowerCase())))
  ) {
    return false;
  }

  const places: Place[] = names.filter(
    ({ kind, name }) => kind !== "animation" || rules.has(name),
  );
  for (const element of elements) {
    const { attributes } = element;
    const animated = attributes.attributeName?.trim() === "class";
    for (const [attribute, value] of Object.entries(attributes)) {
      if (
        attribute !== "class" &&
        !(animated && animationValues.has(attribute))
      )
        continue;
      // A `;` separates the values of an animation, and is part of a class.
      const words = attribute === "values" ? /[^\s;]+/g : /\S+/g;
      for (const { 0: name, index } of value.matchAll(words)) {
        if (classes.has(name)) places.push({ element, attribute, index });
      }
    }
  }
  insertPrefix(places, prefix);
  return true;
}
