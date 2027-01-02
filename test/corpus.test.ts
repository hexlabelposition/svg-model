import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, test } from "vitest";
import {
  clone,
  extractColors,
  getUniqueColors,
  findAll,
  fitViewBox,
  stringifyColor,
  getPathBounds,
  getPathLength,
  getPathPointAtLength,
  getElementBounds,
  getAllElementBounds,
  getAllElementMatrices,
  getElementMatrix,
  getTransformMatrix,
  measurePath,
  getRoot,
  getViewBox,
  invertMatrix,
  isComment,
  isText,
  isElement,
  isShape,
  minifyAllColors,
  minifyPath,
  minifyAllPaths,
  minifyAllTransforms,
  normalizeColor,
  normalizePath,
  optimizeDocument,
  parse,
  parseLenient,
  parsePath,
  pathToCubics,
  reversePath,
  parseTransform,
  removeComments,
  removeFormattingWhitespace,
  removeEditorData,
  removeMetadata,
  removeRedundantAttributes,
  removeInvisibleElements,
  removeUnusedIds,
  findReferences,
  indexReferences,
  prefixClasses,
  prefixIds,
  removeUnusedNamespaces,
  replaceAllColors,
  replaceColor,
  roundAllPaths,
  simplifyAllPaths,
  roundPath,
  replaceShapeWithPath,
  shapeToPath,
  stringify,
  stringifyPath,
  stringifyTransform,
  transformPath,
  applyTransformsToPaths,
  type SvgColor,
  type SvgColorUse,
  type SvgDocument,
  type SvgMatrix,
  type SvgPathSegment,
  type SvgRepair,
} from "../src";
import { deviation } from "./deviation";
import { checkPositions } from "./positions";

// Corpus check from CONTRIBUTING.md#tools: every fixture and every icon parses,
// round-trips and produces stable output, that is, stringify() of the re-parsed
// output gives the same string again. The colors check (ARCHITECTURE.md#colors)
// runs on the same files: every color extractColors reports, replaceColor
// changes in the place it reports it. So does the paths check
// (ARCHITECTURE.md#paths): every `d` attribute parses, reads back from
// stringifyPath unchanged, and is written the same way again, and its
// normalized form reads back unchanged too. Its bounds
// (ARCHITECTURE.md#geometry) are finite and contain the end point of every
// segment, and its length lies between the polyline through the end points and
// the control polygons; the point halfway along it is inside the bounds, and
// measurePath gives the same length and point. Reversed, it has the same length
// and bounds, and as cubic curves, the same to within 0.1%. Drawn through a
// matrix that rotates, skews and scales (ARCHITECTURE.md#transforms), it has
// finite numbers and the mapped end points, the bounds check holds for it, and
// the inverse matrix gives the end points back. Its minified form
// (ARCHITECTURE.md#path-data) reads back as the same path, and so does the
// minified form of the path rounded to 2 places as that rounded path. Every
// transform list parses, reads back from stringifyTransform unchanged and has a
// finite matrix. The optimization passes (ARCHITECTURE.md#optimization) give a
// document that is no longer, round-trips, has no comments but `<!--! … -->`
// ones, and whose elements have the same paths, transform matrices, colors and
// text other than whitespace. Rounding every path with roundAllPaths gives a
// document that round-trips, and in a document without transforms, moves no
// point of a path by more than 10⁻⁴ of the larger side of the viewBox. The
// context passes give a document that round-trips, in which every `href` and
// `url(#…)` that found an element still finds it. Every shape converts to a
// path (ARCHITECTURE.md#shapes) with finite numbers, except for a length that
// depends on the viewport or the font. With prefixIds
// (ARCHITECTURE.md#references), every reference still finds its element.

const fixtures = fileURLToPath(new URL("fixtures/", import.meta.url));
const modules = fileURLToPath(new URL("../node_modules/", import.meta.url));

/**
 * Checked-in fixture directories. Listed explicitly so an empty or missing
 * directory fails instead of passing silently.
 */
const fixtureCorpora = ["figma", "illustrator", "inkscape", "svgo"];

/**
 * Icon directories of the pinned icon set devDependencies.
 */
const iconCorpora = [
  "simple-icons/icons",
  "bootstrap-icons/icons",
  "@tabler/icons/icons/outline",
  "@tabler/icons/icons/filled",
  "payment-icons/svg/flat",
  "payment-icons/svg/mono",
  "payment-icons/svg/outline",
  "payment-icons/svg/single",
];

/**
 * Lists the SVG files in a directory, sorted so failures are reported in a
 * stable order.
 */
function svgFiles(directory: string): string[] {
  return readdirSync(directory)
    .filter((file) => file.endsWith(".svg"))
    .sort();
}

/**
 * Returns a description of the first failed check, or `undefined` when the
 * input parses, round-trips, produces stable output, plain and pretty, and
 * has correct positions.
 */
function check(input: string): string | undefined {
  let output: string;
  try {
    const document = parse(input);
    output = stringify(document);
    const reparsed = parse(output);
    expect(reparsed).toEqual(document);
    if (stringify(reparsed) !== output) return "output is not stable";
    // Well-formed input gives parseLenient() the same tree as parse()
    // and has nothing to repair.
    const repairs: SvgRepair[] = [];
    const lenient = parseLenient(input, {
      onRepair: (repair) => repairs.push(repair),
    });
    expect(lenient).toEqual(document);
    if (repairs.length > 0) return "repairs are reported";
    // Positions cover the input as written
    // (ARCHITECTURE.md#parsing-and-serialization), and stringify() ignores
    // them.
    const positioned = parse(input, { positions: true });
    const positionError = checkPositions(input, positioned);
    if (positionError !== undefined) return `wrong positions: ${positionError}`;
    if (stringify(positioned) !== output) return "positions change the output";
    // Pretty output is stable, and removeFormattingWhitespace undoes it.
    const formatted = stringify(document, { pretty: true });
    const reformatted = parse(formatted);
    if (stringify(reformatted, { pretty: true }) !== formatted) {
      return "pretty output is not stable";
    }
    const trimmed = clone(document);
    removeFormattingWhitespace(trimmed);
    removeFormattingWhitespace(reformatted);
    expect(reformatted).toEqual(trimmed);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/** The normalized form of a color, as a string. */
const colorKey = (color: SvgColor): string =>
  stringifyColor(normalizeColor(color));

/** Where a color is written, without its value. */
const place = (use: SvgColorUse): string =>
  `${use.element.name} ${use.source} ${use.property}`;

/**
 * Returns a description of the first failed colors check, or `undefined` when
 * replacing each color the document has with a color it does not have
 * changes exactly the uses extractColors reports for it, and the result still
 * round-trips.
 */
function checkColors(input: string): string | undefined {
  try {
    const document = parse(input);
    const uses = extractColors(document);
    const keys = uses.flatMap(({ color }) =>
      color === undefined ? [] : [colorKey(color)],
    );
    const unused = ["#010203", "#030201"].find((key) => !keys.includes(key));
    if (unused === undefined) return "no unused color";

    expect(getUniqueColors(document)).toEqual([...new Set(keys)]);
    for (const key of new Set(keys)) {
      const copy = clone(document);
      const count = replaceColor(copy, key, unused);
      const expected = keys.filter((other) => other === key).length;
      if (count !== expected) {
        return `${key}: replaced ${String(count)} of ${String(expected)}`;
      }

      const after = extractColors(copy);
      expect(after.map(place)).toEqual(uses.map(place));
      expect(after.map(({ color }) => color && colorKey(color))).toEqual(
        uses.map(
          ({ color }) =>
            color && (colorKey(color) === key ? unused : colorKey(color)),
        ),
      );
      expect(parse(stringify(copy))).toEqual(copy);
    }

    const recolored = clone(document);
    replaceAllColors(recolored, unused);
    expect(parse(stringify(recolored))).toEqual(recolored);
    const again = clone(recolored);
    replaceAllColors(again, unused);
    expect(again).toEqual(recolored);
    if (!input.includes("<mask")) {
      for (const { color } of extractColors(recolored)) {
        if (color === undefined || colorKey(color) === unused) continue;
        expect(normalizeColor(color)).toMatchObject({ alpha: 0 });
      }
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/**
 * Returns what is wrong with the bounds of a path, or `undefined` if they are
 * finite and contain the end point of every segment.
 */
function checkBounds(path: SvgPathSegment[]): string | undefined {
  const bounds = getPathBounds(path);
  if (bounds === undefined) return path.length > 0 ? "no bounds" : undefined;
  const { x, y, width, height } = bounds;
  if (![x, y, width, height].every(Number.isFinite)) return "infinite bounds";
  // Normalized segments have absolute end points; Z ends at a known point.
  for (const segment of normalizePath(path)) {
    if (segment.type === "Z" || segment.type === "M") continue;
    if (
      segment.x < x ||
      segment.y < y ||
      segment.x > x + width + 1e-9 * Math.abs(x + width) ||
      segment.y > y + height + 1e-9 * Math.abs(y + height)
    ) {
      return "bounds leave out an end point";
    }
  }
  return undefined;
}

/**
 * Returns what is wrong with the length of a path, or `undefined` if it is at
 * least the polyline through the end points of its segments and, for a path
 * without arcs, at most the polyline through all its control points.
 */
function checkLength(path: SvgPathSegment[]): string | undefined {
  const length = getPathLength(path);
  let chords = 0;
  let polygon = 0;
  let arcs = false;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  for (const segment of normalizePath(path)) {
    if (segment.type === "M") {
      x = startX = segment.x;
      y = startY = segment.y;
      continue;
    }
    const end = segment.type === "Z" ? { x: startX, y: startY } : segment;
    const points =
      segment.type === "C"
        ? [
            { x: segment.x1, y: segment.y1 },
            { x: segment.x2, y: segment.y2 },
          ]
        : segment.type === "Q"
          ? [{ x: segment.x1, y: segment.y1 }]
          : [];
    if (segment.type === "A") arcs = true;
    chords += Math.hypot(end.x - x, end.y - y);
    let previous = { x, y };
    for (const point of [...points, end]) {
      polygon += Math.hypot(point.x - previous.x, point.y - previous.y);
      previous = point;
    }
    x = end.x;
    y = end.y;
  }
  const slack = 1e-9 * Math.max(1, length);
  const box = getPathBounds(path);
  const middle = getPathPointAtLength(path, length / 2);
  if (
    box !== undefined &&
    (middle === undefined ||
      !(middle.x >= box.x - slack && middle.x <= box.x + box.width + slack) ||
      !(middle.y >= box.y - slack && middle.y <= box.y + box.height + slack))
  ) {
    return "middle point outside the bounds";
  }
  const measure = measurePath(path);
  if (
    measure.length !== length ||
    !isDeepStrictEqual(measure.getPointAtLength(length / 2), middle)
  ) {
    return "measurePath differs from measuring each time";
  }
  if (!Number.isFinite(length)) return "infinite length";
  if (length < chords - slack) return "length shorter than the chords";
  if (!arcs && length > polygon + slack) {
    return "length longer than the control polygon";
  }
  return undefined;
}

/**
 * Returns what is wrong with the reversed path, or `undefined` if it has the
 * same length and bounds as the path.
 */
function checkReversed(path: SvgPathSegment[]): string | undefined {
  const failure = compareSize(path, reversePath(path), 1e-9);
  return failure && `reversed path has ${failure}`;
}

/**
 * Returns what is wrong with the path as cubic curves, or `undefined` if it
 * has only `M`, `C` and `Z`, and the length and bounds of the path to within
 * 0.1%.
 */
function checkCubics(path: SvgPathSegment[]): string | undefined {
  const cubics = pathToCubics(path);
  if (!cubics.every(({ type }) => ["M", "C", "Z"].includes(type))) {
    return "path as curves has other commands";
  }
  const failure = compareSize(path, cubics, 1e-3);
  return failure && `path as curves has ${failure}`;
}

/**
 * Returns what differs between the length and bounds of two paths by more
 * than a share of the length, or `undefined`.
 */
function compareSize(
  path: SvgPathSegment[],
  other: SvgPathSegment[],
  share: number,
): string | undefined {
  const length = getPathLength(path);
  const slack = share * length + 1e-9;
  if (Math.abs(getPathLength(other) - length) > slack) return "another length";
  const from = getPathBounds(path);
  const to = getPathBounds(other);
  if (from === undefined || to === undefined) {
    return from === to ? undefined : "other bounds";
  }
  const same = (["x", "y", "width", "height"] as const).every(
    (key) => Math.abs(from[key] - to[key]) <= slack,
  );
  return same ? undefined : "other bounds";
}

/**
 * A matrix that is not a similarity, so arcs go through the general case.
 */
const skew: SvgMatrix = { a: 1.5, b: 0.5, c: -0.25, d: 1, e: 3, f: -7 };

/**
 * The end points of the segments of normalized path data, `Z` included.
 */
function endPoints(path: SvgPathSegment[]): { x: number; y: number }[] {
  let start = { x: 0, y: 0 };
  return normalizePath(path).map((segment) => {
    if (segment.type === "Z") return start;
    if (segment.type === "M") start = segment;
    return { x: segment.x, y: segment.y };
  });
}

/**
 * Returns what is wrong with a path drawn through a matrix, or `undefined`
 * if its numbers are finite, its end points are the mapped end points, its
 * bounds contain them and the inverse matrix maps them back.
 */
function checkTransformed(path: SvgPathSegment[]): string | undefined {
  const transformed = transformPath(path, skew);
  for (const segment of transformed) {
    if (
      !Object.values(segment).every(
        (value) => typeof value !== "number" || Number.isFinite(value),
      )
    ) {
      return "infinite transformed path";
    }
  }
  const expected = endPoints(path);
  const actual = endPoints(transformed);
  const back = endPoints(
    transformPath(transformed, invertMatrix(skew) ?? skew),
  );
  if (actual.length !== expected.length || back.length !== expected.length) {
    return "transformed path has other segments";
  }
  for (const [index, { x, y }] of expected.entries()) {
    const mapped = {
      x: skew.a * x + skew.c * y + skew.e,
      y: skew.b * x + skew.d * y + skew.f,
    };
    const tolerance = 1e-12 * Math.max(1, Math.abs(x), Math.abs(y));
    const point = actual[index] ?? mapped;
    const again = back[index] ?? { x, y };
    if (Math.hypot(point.x - mapped.x, point.y - mapped.y) > 2 * tolerance) {
      return "transformed end point is not the mapped one";
    }
    if (Math.hypot(again.x - x, again.y - y) > 10 * tolerance) {
      return "inverse does not give the end point back";
    }
  }
  return checkBounds(transformed);
}

/**
 * Returns a description of the failure, or `undefined` when the minified
 * form of a path reads back as the same path.
 */
function checkMinified(path: SvgPathSegment[]): string | undefined {
  const minified = parsePath(minifyPath(path));
  if (minified === undefined) return "minified path does not parse";
  const expected = stringifyPath(normalizePath(path));
  return stringifyPath(normalizePath(minified)) === expected
    ? undefined
    : "minified path is not the same path";
}

/**
 * Returns a description of the first failed paths check, or `undefined` when
 * every `d` attribute parses, round-trips through stringifyPath and is
 * written the same way again, and so does its normalized form, its bounds
 * contain every end point, reversing it keeps its length and bounds, and it is drawn through a matrix as
 * checkTransformed expects.
 */
function checkPaths(input: string): string | undefined {
  try {
    const elements = findAll(parse(input), isElement);
    for (const { attributes } of elements) {
      const { d } = attributes;
      if (d === undefined) continue;
      const path = parsePath(d);
      if (path === undefined) return `invalid path data: ${d.slice(0, 40)}`;
      const output = stringifyPath(path);
      expect(parsePath(output)).toEqual(path);
      if (stringifyPath(parsePath(output) ?? []) !== output) {
        return `path output is not stable: ${output.slice(0, 40)}`;
      }
      // Numbers are written without loss, so comparing the text is
      // comparing the segments, and much faster.
      const failure =
        checkBounds(path) ??
        checkLength(path) ??
        checkReversed(path) ??
        checkCubics(path) ??
        checkTransformed(path);
      if (failure !== undefined) return `${failure}: ${d.slice(0, 40)}`;
      const normalized = stringifyPath(normalizePath(path));
      const again = normalizePath(parsePath(normalized) ?? []);
      if (stringifyPath(again) !== normalized) {
        return `normalized path is not stable: ${normalized.slice(0, 40)}`;
      }
      const minified = checkMinified(path) ?? checkMinified(roundPath(path, 2));
      if (minified !== undefined) return `${minified}: ${d.slice(0, 40)}`;
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/**
 * Returns a description of the first shape that does not convert to a path
 * that stringifyPath writes, or `undefined`.
 */
function checkShapes(input: string): string | undefined {
  try {
    for (const element of findAll(parse(input), isShape)) {
      const path = shapeToPath(element);
      if (path === undefined) {
        const values = Object.values(element.attributes);
        if (values.some((value) => /^[\d.]+(%|em|ex)$/.test(value))) continue;
        return `shape does not convert: ${stringify(element).slice(0, 80)}`;
      }
      const output = stringifyPath(path);
      expect(parsePath(output)).toEqual(path);
      if (replaceShapeWithPath(element)) {
        expect(element.name).toBe("path");
        expect(shapeToPath(element)).toEqual(path);
      }
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/**
 * The attributes whose value is a transform list.
 */
const transformAttributes = [
  "transform",
  "gradientTransform",
  "patternTransform",
];

/**
 * Returns a description of the first failed transforms check, or `undefined`
 * when every transform list parses, reads back from stringifyTransform
 * unchanged, is written the same way again and has a finite matrix.
 */
function checkTransforms(input: string): string | undefined {
  try {
    const elements = findAll(parse(input), isElement);
    for (const { attributes } of elements) {
      for (const name of transformAttributes) {
        const value = attributes[name];
        if (value === undefined) continue;
        const functions = parseTransform(value);
        if (functions === undefined) return `invalid ${name}: ${value}`;
        const output = stringifyTransform(functions);
        expect(parseTransform(output)).toEqual(functions);
        if (stringifyTransform(parseTransform(output) ?? []) !== output) {
          return `transform output is not stable: ${output}`;
        }
        const matrix = getTransformMatrix(functions);
        if (!Object.values(matrix).every(Number.isFinite)) {
          return `infinite matrix: ${value}`;
        }
      }
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/** The matrix of a transform attribute, or the identity without one. */
const matrixOf = (value: string | undefined): SvgMatrix | undefined =>
  value === undefined
    ? getTransformMatrix([])
    : (() => {
        const functions = parseTransform(value);
        return functions && getTransformMatrix(functions);
      })();

/** The normalized path data of a `d` attribute, or the text if invalid. */
const pathOf = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const path = parsePath(value);
  return path === undefined ? value : stringifyPath(normalizePath(path));
};

/**
 * Returns a description of the first failed optimization check, or
 * `undefined` when the passes that draw the same give a document that is no
 * longer, round-trips, keeps only `<!--! … -->` comments, and has the same
 * elements with the same paths, transform matrices, colors and text other
 * than whitespace.
 */
function checkOptimized(input: string): string | undefined {
  try {
    const document = parse(input);
    const copy = clone(document);
    removeComments(copy);
    minifyAllColors(copy);
    minifyAllPaths(copy);
    minifyAllTransforms(copy);
    removeFormattingWhitespace(copy);
    const output = stringify(copy);
    if (output.length > stringify(document).length) return "output is longer";
    const reparsed = parse(output);
    if (stringify(reparsed) !== output) return "optimized output is not stable";
    if (
      findAll(reparsed, isComment).some(({ value }) => !value.startsWith("!"))
    ) {
      return "a comment is left";
    }

    const before = findAll(document, isElement);
    const after = findAll(reparsed, isElement);
    expect(after.map(({ name }) => name)).toEqual(
      before.map(({ name }) => name),
    );
    for (const [index, element] of after.entries()) {
      const original = before[index]?.attributes ?? {};
      const { attributes } = element;
      if (pathOf(attributes.d) !== pathOf(original.d)) {
        return `path changed: ${String(original.d).slice(0, 40)}`;
      }
      for (const name of transformAttributes) {
        expect(matrixOf(attributes[name])).toEqual(matrixOf(original[name]));
      }
    }
    const colors = (parent: SvgDocument) =>
      extractColors(parent).map(
        (use) =>
          `${place(use)}: ${use.color ? colorKey(use.color) : use.value}`,
      );
    expect(colors(reparsed)).toEqual(colors(document));
    // Only whitespace-only text is removed.
    const texts = (parent: SvgDocument) =>
      findAll(parent, isText)
        .map(({ value }) => value)
        .filter((value) => value.trim() !== "");
    expect(texts(reparsed)).toEqual(texts(document));
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/**
 * Returns a description of the first failed check of optimizeDocument, or
 * `undefined` when it gives a document that is no longer than it was,
 * round-trips and keeps its references.
 */
function checkPreset(input: string): string | undefined {
  const document = parse(input);
  const length = stringify(document).length;
  const links = resolvedReferences(document);
  optimizeDocument(document);
  const output = stringify(document);
  if (output.length > length) return "the preset makes it longer";
  if (stringify(parse(output)) !== output) return "preset output not stable";
  return isDeepStrictEqual(resolvedReferences(document), links)
    ? undefined
    : "the preset loses a reference";
}

/**
 * Returns a description of the first failed rounding check, or `undefined`
 * when roundAllPaths gives a document that round-trips and, in a document
 * without transforms, the same elements with each path within 10⁻⁴ of the
 * viewBox of where it was, and simplifyAllPaths after it keeps every outline
 * within the same distance.
 */
function checkRounded(input: string): string | undefined {
  try {
    const document = parse(input);
    const copy = clone(document);
    roundAllPaths(copy);
    const output = stringify(copy);
    const reparsed = parse(output);
    if (stringify(reparsed) !== output) return "rounded output is not stable";

    const before = findAll(document, isElement);
    const viewBox = getViewBox(getRoot(document));
    const transformed = before.some(({ attributes }) =>
      transformAttributes.some((name) => attributes[name] !== undefined),
    );
    if (viewBox === undefined || transformed) return undefined;
    const tolerance =
      1e-4 * Math.max(viewBox.width, viewBox.height) * (1 + 1e-9);
    const after = findAll(reparsed, isElement);
    for (const [index, element] of after.entries()) {
      const original = before[index]?.attributes.d;
      const { d } = element.attributes;
      if (d === original || d === undefined || original === undefined) {
        continue;
      }
      const from = normalizePath(parsePath(original) ?? []);
      const to = normalizePath(parsePath(d) ?? []);
      if (from.length !== to.length) return `segments changed: ${d}`;
      for (const [i, segment] of to.entries()) {
        const old: Record<string, unknown> = { ...from[i] };
        for (const [key, value] of Object.entries(segment)) {
          if (!["x1", "y1", "x2", "y2", "x", "y"].includes(key)) continue;
          const moved = Math.abs((value as number) - (old[key] as number));
          if (moved > tolerance) {
            return `point moved by ${String(moved)}: ${original.slice(0, 40)}`;
          }
        }
        // An arc may move by more than its ends do. The sides of its bounds
        // move by no more than its outline.
        const previous = from[i - 1];
        const place = to[i - 1];
        const arc = from[i];
        if (
          segment.type !== "A" ||
          arc?.type !== "A" ||
          previous === undefined ||
          previous.type === "Z" ||
          place === undefined ||
          place.type === "Z"
        ) {
          continue;
        }
        const a = getPathBounds([{ ...previous, type: "M" }, arc]);
        const b = getPathBounds([{ ...place, type: "M" }, segment]);
        if (a === undefined || b === undefined) continue;
        const moved = Math.max(
          Math.abs(a.x - b.x),
          Math.abs(a.y - b.y),
          Math.abs(a.x + a.width - b.x - b.width),
          Math.abs(a.y + a.height - b.y - b.height),
        );
        // Between the points roundAllPaths compares, a little more is possible.
        if (moved > 1.5 * tolerance) {
          return `arc moved by ${String(moved)}: ${original.slice(0, 40)}`;
        }
      }
    }

    simplifyAllPaths(copy);
    const simplified = stringify(copy);
    if (stringify(parse(simplified)) !== simplified) {
      return "simplified output is not stable";
    }
    for (const [index, element] of findAll(copy, isElement).entries()) {
      const { d } = element.attributes;
      const rounded = after[index]?.attributes.d;
      if (d === rounded || d === undefined || rounded === undefined) continue;
      const moved = deviation(
        normalizePath(parsePath(rounded) ?? []),
        normalizePath(parsePath(d) ?? []),
      );
      // The points compared are a little off the curve.
      if (moved > 1.02 * tolerance) {
        return `outline moved by ${String(moved)}: ${rounded.slice(0, 40)}`;
      }
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/** The ids that `href` and `url(#…)` in a document find an element for. */
function resolvedReferences(document: SvgDocument): string[] {
  const elements = findAll(document, isElement);
  const ids = new Set(elements.map(({ attributes }) => attributes.id));
  const references: string[] = [];
  for (const { attributes } of elements) {
    for (const [name, value] of Object.entries(attributes)) {
      const targets = [...value.matchAll(/url\(\s*["']?#([^"')\s]+)/g)].map(
        (match) => match[1],
      );
      if (
        (name === "href" || name.endsWith(":href")) &&
        value.startsWith("#")
      ) {
        targets.push(value.slice(1));
      }
      for (const target of targets) {
        if (ids.has(target)) references.push(`${name}: ${String(target)}`);
      }
    }
  }
  return references;
}

/**
 * Returns a description of the first failed check of the context passes,
 * or `undefined` when they give a document that round-trips and in which
 * every reference that found an element still finds it.
 */
function checkContext(input: string): string | undefined {
  try {
    const document = parse(input);
    const copy = clone(document);
    removeMetadata(copy);
    removeEditorData(copy);
    removeUnusedIds(copy);
    removeUnusedNamespaces(copy);
    const output = stringify(copy);
    const reparsed = parse(output);
    if (stringify(reparsed) !== output) return "cleaned output is not stable";
    expect(resolvedReferences(reparsed)).toEqual(resolvedReferences(document));
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/**
 * Returns a description of the first failed check of the element matrices and
 * bounds (ARCHITECTURE.md#layout), or `undefined` when the maps of all
 * elements agree with the functions for one, and the bounds are finite.
 */
function checkLayout(input: string): string | undefined {
  const root = getRoot(parse(input));
  const matrices = getAllElementMatrices(root);
  const bounds = getAllElementBounds(root);
  const painted = getAllElementBounds(root, { painted: true });
  if (!matrices.has(root)) return "the root has no matrix";
  for (const element of [root, ...findAll(root, isElement)]) {
    const matrix = getElementMatrix(root, element);
    if (!isDeepStrictEqual(matrices.get(element), matrix)) {
      return `the matrices of <${element.name}> differ`;
    }
    const box = getElementBounds(root, element);
    if (!isDeepStrictEqual(bounds.get(element), box)) {
      return `the bounds of <${element.name}> differ`;
    }
    if (box && !Object.values(box).every(Number.isFinite)) {
      return `infinite bounds of <${element.name}>`;
    }
    const paint = getElementBounds(root, element, { painted: true });
    if (!isDeepStrictEqual(painted.get(element), paint)) {
      return `the painted bounds of <${element.name}> differ`;
    }
  }
  const cleaned = parse(input);
  const links = resolvedReferences(cleaned);
  removeInvisibleElements(cleaned);
  const output = stringify(cleaned);
  if (stringify(parse(output)) !== output) return "cleaned output not stable";
  if (!isDeepStrictEqual(resolvedReferences(cleaned), links)) {
    return "a reference is lost with the invisible elements";
  }
  const visible = getElementBounds(getRoot(cleaned), getRoot(cleaned), {
    painted: true,
  });
  if (painted.has(root) && !isDeepStrictEqual(visible, painted.get(root))) {
    return "the painted bounds differ without invisible elements";
  }

  const trimmed = parse(input);
  removeRedundantAttributes(trimmed);
  const short = stringify(trimmed);
  if (stringify(parse(short)) !== short) return "trimmed output not stable";
  removeRedundantAttributes(trimmed);
  if (stringify(trimmed) !== short) return "trimming again changes it";
  // Most icons have nothing redundant, and measuring them again is slow.
  if (short !== stringify(parse(input))) {
    const trimmedRoot = getRoot(trimmed);
    const rest = getAllElementBounds(trimmedRoot, { painted: true });
    const originals = [root, ...findAll(root, isElement)];
    for (const [index, element] of [
      trimmedRoot,
      ...findAll(trimmedRoot, isElement),
    ].entries()) {
      const original = originals[index];
      if (original?.name !== element.name) return "trimming removed an element";
      if (!isDeepStrictEqual(rest.get(element), painted.get(original))) {
        return `the painted bounds of <${element.name}> differ when trimmed`;
      }
    }
  }
  const document = parse(input);
  if (fitViewBox(document)) {
    const output = stringify(document);
    if (!fitViewBox(document)) return "a fitted document does not fit";
    if (stringify(document) !== output) return "fitting again changes it";
  } else if (stringify(document) !== stringify(parse(input))) {
    return "a document that does not fit has changed";
  }
  return undefined;
}

/**
 * Returns a description of the first failed check of prefixIds, or
 * `undefined` when it gives a document that round-trips, whose ids all have
 * the prefix and in which every reference that found an element finds the
 * one with the prefixed id.
 */
function checkPrefixed(input: string): string | undefined {
  try {
    const document = parse(input);
    const copy = clone(document);
    if (!prefixIds(copy, "x_")) {
      expect(copy).toEqual(document);
      return undefined;
    }
    const output = stringify(copy);
    const reparsed = parse(output);
    if (stringify(reparsed) !== output) return "prefixed output is not stable";
    const ids = (from: SvgDocument) =>
      findAll(from, isElement).flatMap(({ attributes }) => attributes.id ?? []);
    expect(ids(reparsed)).toEqual(ids(document).map((id) => `x_${id}`));
    expect(resolvedReferences(reparsed)).toEqual(
      resolvedReferences(document).map((text) => text.replace(": ", ": x_")),
    );
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/**
 * Returns a description of the first failed check of findReferences, or
 * `undefined` when it lists every attribute that `href` or `url(#…)` finds an
 * element with, removeUnusedIds keeps the ids it lists references for, and
 * indexReferences has the same ids and references.
 */
function checkReferences(input: string): string | undefined {
  try {
    const document = parse(input);
    const ids = new Set(
      findAll(document, isElement).flatMap(({ attributes }) =>
        attributes.id ? [attributes.id] : [],
      ),
    );
    const kept = clone(document);
    removeUnusedIds(kept);
    const keptIds = new Set(
      findAll(kept, isElement).map(({ attributes }) => attributes.id),
    );
    const listed = new Set<string>();
    const index = indexReferences(document);
    expect(new Set(index.targets.keys())).toEqual(ids);
    for (const id of ids) {
      const { references, complete } = findReferences(document, id);
      const indexed = index.references.get(id) ?? [];
      if (
        index.complete !== complete ||
        indexed.length !== references.length ||
        !indexed.every(
          ({ element, attribute }, i) =>
            element === references[i]?.element &&
            attribute === references[i].attribute,
        )
      ) {
        return `indexReferences differs for ${id}`;
      }
      for (const { attribute } of references) {
        listed.add(`${attribute ?? "style"}: ${id}`);
      }
      if ((references.length > 0 || !complete) && !keptIds.has(id)) {
        return `removeUnusedIds removed ${id}`;
      }
    }
    for (const reference of resolvedReferences(document)) {
      if (!listed.has(reference)) return `not listed: ${reference}`;
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/**
 * Returns a description of the first failed check of prefixClasses, or
 * `undefined` when it gives a document that round-trips and is the old one
 * again without the prefix, in which every class that a style sheet selected
 * has it.
 */
function checkClasses(input: string): string | undefined {
  try {
    const document = parse(input);
    const copy = clone(document);
    const changed = prefixClasses(copy, "zq7_");
    const output = stringify(copy);
    if (stringify(parse(output)) !== output) return "output is not stable";
    expect(output.replaceAll("zq7_", "")).toBe(stringify(document));
    if (!changed) return output.includes("zq7_") ? "it changed" : undefined;
    const sheets = findAll(copy, isElement)
      .filter(({ name }) => name === "style")
      .flatMap(({ children }) => children)
      .map((node) => ("value" in node ? node.value : ""))
      .join("");
    for (const { attributes } of findAll(copy, isElement)) {
      for (const name of (attributes.class ?? "").split(/\s+/)) {
        const selected = sheets.includes(`.${name}`) && name !== "";
        if (selected !== name.startsWith("zq7_")) return `class ${name}`;
      }
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

/**
 * Returns a description of the first failed check of applyTransformsToPaths, or
 * `undefined` when it gives a document that round-trips, in which each
 * path it changed has lost its transform and has the path data of the old
 * one drawn through it, and every other element is as it was.
 */
function checkApplied(input: string): string | undefined {
  try {
    const document = parse(input);
    const copy = clone(document);
    applyTransformsToPaths(copy);
    const output = stringify(copy);
    const reparsed = parse(output);
    if (stringify(reparsed) !== output) return "applied output is not stable";
    const before = findAll(document, isElement);
    const after = findAll(reparsed, isElement);
    for (const [index, element] of after.entries()) {
      const original = before[index];
      if (original === undefined) return "an element is missing";
      const { attributes } = element;
      if (attributes.transform === original.attributes.transform) {
        expect(attributes).toEqual(original.attributes);
        continue;
      }
      const functions = parseTransform(original.attributes.transform ?? "");
      const path = parsePath(original.attributes.d ?? "");
      if (attributes.transform !== undefined || !functions || !path) {
        return `transform changed: ${String(original.attributes.transform)}`;
      }
      const expected = transformPath(path, getTransformMatrix(functions));
      expect(pathOf(attributes.d)).toBe(stringifyPath(expected));
    }
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

describe("fixtures", () => {
  describe.each(fixtureCorpora)("%s", (corpus) => {
    const directory = join(fixtures, corpus);
    const files = svgFiles(directory);

    test("contains SVG files", () => {
      expect(files.length).toBeGreaterThan(0);
    });

    test.each(files)("%s", (file) => {
      const input = readFileSync(join(directory, file), "utf8");
      expect(
        check(input) ??
          checkColors(input) ??
          checkPaths(input) ??
          checkTransforms(input) ??
          checkShapes(input) ??
          checkOptimized(input) ??
          checkPreset(input) ??
          checkRounded(input) ??
          checkContext(input) ??
          checkPrefixed(input) ??
          checkClasses(input) ??
          checkReferences(input) ??
          checkLayout(input) ??
          checkApplied(input),
      ).toBe(undefined);
    });
  });
});

describe("icon sets", () => {
  // One test per set: thousands of separate tests would mostly add noise.
  // simple-icons, the largest set, takes about 30 seconds on CI runners and
  // when the browser tests run alongside, so the timeout leaves room to spare.
  test.each(iconCorpora)("%s", { timeout: 240_000 }, (corpus) => {
    const directory = join(modules, corpus);
    const files = svgFiles(directory);
    expect(files.length).toBeGreaterThan(10);

    const failures: string[] = [];
    for (const file of files) {
      const input = readFileSync(join(directory, file), "utf8");
      const failure =
        check(input) ??
        checkColors(input) ??
        checkPaths(input) ??
        checkTransforms(input) ??
        checkShapes(input) ??
        checkOptimized(input) ??
        checkPreset(input) ??
        checkRounded(input) ??
        checkContext(input) ??
        checkPrefixed(input) ??
        checkClasses(input) ??
        checkReferences(input) ??
        checkLayout(input) ??
        checkApplied(input);
      if (failure !== undefined) failures.push(`${file}: ${failure}`);
    }
    expect(failures).toEqual([]);
  });
});

describe("colors in editor exports", () => {
  /** Lists where each color of a fixture is written and its value. */
  const colors = (file: string): string[] =>
    extractColors(parse(readFileSync(join(fixtures, file), "utf8"))).map(
      (use) => `${place(use)}: ${use.value}`,
    );

  test("Illustrator: a class rule in <style>", () => {
    expect(colors("illustrator/styled-paths.svg")).toEqual([
      "style stylesheet fill: #D1DAE5",
    ]);
  });

  test("Inkscape: stop colors in style attributes", () => {
    expect(colors("inkscape/go-next-view.svg")).toContain(
      "stop style stop-color: #cdeeff",
    );
  });

  test("icon sets: currentColor and none", () => {
    const icon = readFileSync(
      join(modules, "@tabler/icons/icons/outline/check.svg"),
      "utf8",
    );
    expect(extractColors(parse(icon)).map((use) => use.value)).toEqual([
      "none",
      "currentColor",
      "none",
      "none",
    ]);
  });
});
