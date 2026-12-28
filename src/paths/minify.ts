import { addExact, reflectExact } from "../shared";
import { normalizePath } from "./normalize";
import type { SvgNormalizedPathSegment, SvgPathSegment } from "./types";

/**
 * Writes a number in the forms that read back as the same number: without a
 * leading zero, as `.5` and `-.5`, and with an exponent, as `1e6` and
 * `1e-5`, when that is shorter. Throws for a value that is not finite.
 */
function formatNumber(value: unknown, name: string): Token {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(
      `A path argument must be a finite number, got ${name} = ${String(value)}`,
    );
  }
  let plain = String(value);
  if (plain.startsWith("0.")) plain = plain.slice(1);
  else if (plain.startsWith("-0.")) plain = `-${plain.slice(2)}`;
  // An exponent only saves the zeros at an end of a number, three or more.
  // Above 1e15 the zeros of the text are not always those of the double.
  const size = Math.abs(value);
  if (size === 0 || (size >= 1e-3 && size < 1e15 && value % 1000 !== 0)) {
    return { text: plain, flag: false, last: lastOf(plain) };
  }
  // Without an argument, `toExponential` gives as many digits as needed to
  // tell the number apart, as `String` does.
  const exponential = value.toExponential().replace("+", "");
  return exponential.length < plain.length
    ? { text: plain, exponential, flag: false, last: lastOf(plain) }
    : { text: plain, flag: false, last: lastOf(plain) };
}

function formatFlag(value: unknown, name: string): Token {
  if (typeof value !== "boolean") {
    throw new TypeError(
      `A path arc flag must be a boolean, got ${name} = ${String(value)}`,
    );
  }
  return { text: value ? "1" : "0", flag: true, last: "flag" };
}

/**
 * What the last thing written was, which decides whether a number can follow
 * it without a space: a command letter, an arc flag, a number with a point
 * and no exponent, or another number.
 */
type Last = "letter" | "flag" | "point" | "number";

/**
 * An argument of a command: a number, or an arc flag. A number may have a
 * shorter form with an exponent, which `render` writes unless the plain one
 * saves a space.
 */
interface Token {
  text: string;
  exponential?: string;
  flag: boolean;
  /** What the text ends with, for the token after it. */
  last: Last;
}

/** One way to write a segment: its letter and its arguments. */
interface Form {
  letter: string;
  tokens: Token[];
}

/**
 * Whether a token can follow the last one without a space, so that it still
 * reads as a separate argument. An arc flag is always one character, so
 * anything may follow it, but a flag cannot follow a number, which would
 * take it as a digit.
 */
function joins(last: Last, token: Pick<Token, "text" | "flag">): boolean {
  if (last === "letter") return true;
  if (token.flag) return last === "flag";
  if (last === "flag" || token.text.startsWith("-")) return true;
  return last === "point" && token.text.startsWith(".");
}

/** What a number written without an exponent ends with. */
const lastOf = (text: string): Last =>
  text.includes(".") && !text.includes("e") ? "point" : "number";

/** The letter a segment may leave out after one written with `letter`. */
const implicitAfter = (letter: string): string =>
  letter === "M" ? "L" : letter === "m" ? "l" : letter;

/**
 * Writes a form after what is written so far, leaving its letter out when it
 * is implied, and returns the text and what it ends with.
 */
function render(
  { letter, tokens }: Form,
  implicit: string,
  last: Last,
): { text: string; last: Last } {
  const omit = letter === implicit && tokens.length > 0;
  let text = omit ? "" : letter;
  let end: Last = omit ? last : "letter";
  for (const token of tokens) {
    let written = joins(end, token) ? token.text : ` ${token.text}`;
    let next = token.last;
    if (token.exponential !== undefined) {
      // The plain form may join where the exponent needs a space, as in
      // `1.5.0002` and `1.5 2e-4`.
      const { exponential } = token;
      const other = joins(end, { text: exponential, flag: false })
        ? exponential
        : ` ${exponential}`;
      if (other.length < written.length) {
        written = other;
        next = "number";
      }
    }
    text += written;
    end = next;
  }
  return { text, last: end };
}

/** The ways to write each segment of a normalized path. */
function formsOf(path: readonly SvgNormalizedPathSegment[]): Form[][] {
  const result: Form[][] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let previous: SvgNormalizedPathSegment | undefined;

  /**
   * The forms of a command: the relative one, when adding each difference
   * back to the current point gives exactly the same number, first, so that
   * it wins a tie, and the absolute one.
   */
  const forms = (
    letter: string,
    values: readonly (readonly [number, "x" | "y"])[],
    head: readonly Token[] = [],
  ): Form[] => {
    const absolute: Form = {
      letter,
      tokens: [
        ...head,
        ...values.map(([value, axis]) => formatNumber(value, axis)),
      ],
    };
    const tokens = [...head];
    for (const [value, axis] of values) {
      const origin = axis === "x" ? x : y;
      const difference = addExact(value, -origin);
      if (addExact(origin, difference) !== value) return [absolute];
      tokens.push(formatNumber(difference, axis));
    }
    return [{ letter: letter.toLowerCase(), tokens }, absolute];
  };

  for (const segment of path) {
    let candidates: Form[];
    switch (segment.type) {
      case "M":
        candidates = forms("M", [
          [segment.x, "x"],
          [segment.y, "y"],
        ]);
        break;
      case "L":
        candidates = forms("L", [
          [segment.x, "x"],
          [segment.y, "y"],
        ]);
        if (segment.y === y) candidates.push(...forms("H", [[segment.x, "x"]]));
        if (segment.x === x) candidates.push(...forms("V", [[segment.y, "y"]]));
        break;
      case "C": {
        const end = [
          [segment.x2, "x"],
          [segment.y2, "y"],
          [segment.x, "x"],
          [segment.y, "y"],
        ] as const;
        candidates = forms("C", [[segment.x1, "x"], [segment.y1, "y"], ...end]);
        // The control point `S` implies: the previous curve's second one
        // reflected, or the current point after any other command.
        const curve = previous?.type === "C" ? previous : undefined;
        const reflectedX = curve ? reflectExact(x, curve.x2) : x;
        const reflectedY = curve ? reflectExact(y, curve.y2) : y;
        if (segment.x1 === reflectedX && segment.y1 === reflectedY) {
          candidates.push(...forms("S", end));
        }
        break;
      }
      case "Q": {
        const end = [
          [segment.x, "x"],
          [segment.y, "y"],
        ] as const;
        candidates = forms("Q", [[segment.x1, "x"], [segment.y1, "y"], ...end]);
        const curve = previous?.type === "Q" ? previous : undefined;
        const reflectedX = curve ? reflectExact(x, curve.x1) : x;
        const reflectedY = curve ? reflectExact(y, curve.y1) : y;
        if (segment.x1 === reflectedX && segment.y1 === reflectedY) {
          candidates.push(...forms("T", end));
        }
        break;
      }
      case "A":
        candidates = forms(
          "A",
          [
            [segment.x, "x"],
            [segment.y, "y"],
          ],
          [
            formatNumber(segment.rx, "rx"),
            formatNumber(segment.ry, "ry"),
            formatNumber(segment.rotation, "rotation"),
            formatFlag(segment.largeArc, "largeArc"),
            formatFlag(segment.sweep, "sweep"),
          ],
        );
        break;
      case "Z":
        candidates = [{ letter: "z", tokens: [] }];
        break;
    }
    result.push(candidates);

    if (segment.type === "Z") {
      x = startX;
      y = startY;
    } else {
      x = segment.x;
      y = segment.y;
      if (segment.type === "M") {
        startX = x;
        startY = y;
      }
    }
    previous = segment;
  }
  return result;
}

/**
 * The shortest text so far that ends in a given state: the letter the next
 * segment may leave out, and what the text ends with.
 */
interface Step {
  implicit: string;
  last: Last;
  length: number;
  /** What the last segment adds to the text. */
  text: string;
  /** The step before it, or `undefined` for the start. */
  from: Step | undefined;
}

/**
 * Writes path segments as the shortest path data that draws them, for
 * output where size matters more than reading it.
 *
 * Each segment is written relative or absolute, as `H` or `V` for a line
 * along an axis, and as `S` or `T` for a curve whose first control point is
 * the reflected one, whichever makes the whole path shortest. Numbers are
 * written without a leading zero and with an exponent where that is
 * shorter; a letter is left out where it repeats; there is no space before
 * `-`, before a second `.` or after an arc flag:
 * `m0 0 10 10L20 0h-.5a5 5 0 015 5z`. No number is rounded and a form is
 * chosen only when it reads back as exactly the same point, so `parsePath`
 * of the result normalizes to what the path normalizes to
 * (ARCHITECTURE.md#path-data). Round first with `roundPath` to make it shorter
 * still.
 *
 * `stringifyPath` writes the readable form, with every letter and one space
 * between numbers. An empty path is an empty string.
 *
 * @example
 * ```ts
 * minifyPath(parsePath("M10 20 L10 30 L15.5 30 C15.5 30 20 35 25 30")!);
 * // "m10 20v10h5.5s4.5 5 9.5 0"
 * ```
 *
 * @throws {TypeError} If the first segment is not `M` or `m`, a segment has
 *   an unknown type, a number is not finite or a flag is not a boolean.
 */
export function minifyPath(path: readonly SvgPathSegment[]): string {
  // The choice of one segment changes the next one only through the letter
  // it may leave out and what it ends with, so the shortest text for each
  // pair of those, segment by segment, gives the shortest path. There are only
  // a few pairs at a time, so they are looked up one by one.
  let states: Step[] = [
    { implicit: "", last: "letter", length: 0, text: "", from: undefined },
  ];

  for (const candidates of formsOf(normalizePath(path))) {
    const next: Step[] = [];
    // A form that starts with its letter is the same after any state.
    const full = candidates.map((form) => render(form, "", "letter"));
    for (const step of states) {
      // On a tie, the first form wins: the relative one, whose repeated
      // numbers compress better with gzip.
      for (const [index, form] of candidates.entries()) {
        const { text, last } =
          form.letter === step.implicit || full[index] === undefined
            ? render(form, step.implicit, step.last)
            : full[index];
        const implicit = implicitAfter(form.letter);
        const length = step.length + text.length;
        const same = next.findIndex(
          (other) => other.last === last && other.implicit === implicit,
        );
        const best = next[same];
        if (best === undefined) {
          next.push({ implicit, last, length, text, from: step });
        } else if (length < best.length) {
          next[same] = { implicit, last, length, text, from: step };
        }
      }
    }
    states = next;
  }

  // Follow the shortest final state back to the first segment.
  let shortest: Step | undefined;
  for (const step of states) {
    if (shortest === undefined || step.length < shortest.length) {
      shortest = step;
    }
  }
  const parts: string[] = [];
  for (let step = shortest; step !== undefined; step = step.from) {
    parts.push(step.text);
  }
  return parts.reverse().join("");
}
