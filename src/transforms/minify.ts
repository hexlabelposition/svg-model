import { getTransformMatrix } from "./matrix";
import { stringifyTransform } from "./stringify";
import type { SvgMatrix, SvgTransformFunction } from "./types";

/**
 * Writes a number in its shortest form: without a leading zero, as `.5` and
 * `-.5`, and with an exponent where that is shorter, as `1e6`.
 */
function formatNumber(value: number): string {
  let plain = String(value);
  if (plain.startsWith("0.")) plain = plain.slice(1);
  else if (plain.startsWith("-0.")) plain = `-${plain.slice(2)}`;
  const exponential = value.toExponential().replace("+", "");
  return exponential.length < plain.length ? exponential : plain;
}

/**
 * Writes numbers as the arguments of a function, with a space only where
 * the next one would otherwise read as part of the previous one.
 */
function formatArguments(values: readonly number[]): string {
  let text = "";
  let previous = "";
  for (const value of values) {
    const number = formatNumber(value);
    const joins =
      previous === "" ||
      number.startsWith("-") ||
      (number.startsWith(".") &&
        previous.includes(".") &&
        !previous.includes("e"));
    text += joins ? number : ` ${number}`;
    previous = number;
  }
  return text;
}

/**
 * Writes one function in its shortest form, leaving out optional arguments
 * that have their default value: `translate(10)` for `translate(10 0)`,
 * `scale(2)` for `scale(2 2)` and `rotate(45)` for `rotate(45 0 0)`.
 */
function formatFunction(fn: SvgTransformFunction): string {
  let values: number[];
  switch (fn.type) {
    case "matrix":
      values = [fn.a, fn.b, fn.c, fn.d, fn.e, fn.f];
      break;
    case "translate":
      values = fn.y === undefined || fn.y === 0 ? [fn.x] : [fn.x, fn.y];
      break;
    case "scale":
      values = fn.y === undefined || fn.y === fn.x ? [fn.x] : [fn.x, fn.y];
      break;
    case "rotate":
      values =
        fn.cx === undefined ||
        fn.cy === undefined ||
        (fn.cx === 0 && fn.cy === 0)
          ? [fn.angle]
          : [fn.angle, fn.cx, fn.cy];
      break;
    case "skewX":
    case "skewY":
      values = [fn.angle];
      break;
  }
  return `${fn.type}(${formatArguments(values)})`;
}

const sameMatrix = (m: SvgMatrix, n: SvgMatrix): boolean =>
  m.a === n.a &&
  m.b === n.b &&
  m.c === n.c &&
  m.d === n.d &&
  m.e === n.e &&
  m.f === n.f;

const isIdentity = (m: SvgMatrix): boolean =>
  sameMatrix(m, { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });

/**
 * Lists that may write a matrix with fewer functions: one function, or a
 * translation and a scale. Each is used only if its matrix is exactly the
 * same.
 */
function shorterLists(m: SvgMatrix): SvgTransformFunction[][] {
  const lists: SvgTransformFunction[][] = [];
  const linearIdentity = m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1;
  const translation = m.e === 0 && m.f === 0;
  if (linearIdentity) {
    lists.push(translation ? [] : [{ type: "translate", x: m.e, y: m.f }]);
  }
  if (m.b === 0 && m.c === 0) {
    const scale: SvgTransformFunction = { type: "scale", x: m.a, y: m.d };
    lists.push(
      translation ? [scale] : [{ type: "translate", x: m.e, y: m.f }, scale],
    );
  }
  if (
    translation &&
    m.a === m.d &&
    m.b === -m.c &&
    m.a * m.a + m.b * m.b === 1
  ) {
    const angle = (Math.atan2(m.b, m.a) * 180) / Math.PI;
    lists.push([{ type: "rotate", angle }]);
  }
  lists.push([{ type: "matrix", ...m }]);
  return lists;
}

/**
 * Writes a transform list as the shortest text that gives the same matrix,
 * for output where size matters more than reading it.
 *
 * Functions that do nothing, such as `translate(0)` or `rotate(360)`, are left
 * out, and optional arguments with their default value too. The list may be
 * written as one function instead, or as a translation and a scale, when that
 * gives exactly the same matrix: `translate(10)` for `matrix(1 0 0 1 10 0)`,
 * or `matrix(…)` when that is shorter.
 * Numbers are written without a leading zero and with an exponent where that is
 * shorter, and without a space between functions or before `-`:
 * `translate(10-5)scale(2)`. An identity is an empty string.
 *
 * `stringifyTransform` writes the readable form. Every result reads back
 * with `parseTransform` as a list with exactly the same matrix.
 *
 * @example
 * ```ts
 * minifyTransform(parseTransform("matrix(1, 0, 0, 1, 10, -5)")!); // "translate(10-5)"
 * minifyTransform(parseTransform("translate(0, 0) scale(2, 2)")!); // "scale(2)"
 * minifyTransform(parseTransform("rotate(0)")!); // ""
 * ```
 *
 * @throws {TypeError} If a function has an unknown type, a number is not
 *   finite, a required argument is missing, or only one of `cx` and `cy` of
 *   `rotate` is given, as in `stringifyTransform`.
 */
export function minifyTransform(
  functions: readonly SvgTransformFunction[],
): string {
  // Checks the functions as `stringifyTransform` does.
  stringifyTransform(functions);
  const matrix = getTransformMatrix(functions);
  const kept = functions.filter((fn) => !isIdentity(getTransformMatrix([fn])));
  let shortest: string | undefined;
  for (const list of [kept, ...shorterLists(matrix)]) {
    if (!sameMatrix(getTransformMatrix(list), matrix)) continue;
    const text = list.map(formatFunction).join("");
    if (shortest === undefined || text.length < shortest.length) {
      shortest = text;
    }
  }
  // The matrix itself always gives the same matrix.
  return shortest ?? formatFunction({ type: "matrix", ...matrix });
}
