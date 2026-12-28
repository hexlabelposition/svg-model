# svg-model

**svg-model** is a zero-dependency, tree-shakeable ESM toolkit for working with SVG as plain objects in any JavaScript runtime.

> **0.x:** until 1.0, any minor release may change the API.

## Why

Working with SVG in JavaScript usually means combining several packages, one each to parse, to edit paths, to replace colors and to measure bounds, each with its own data format and types. svg-model does all of it on one document model.

## Principles

- **One model.** Parse once, run any number of operations on the same tree, serialize once.
- **Plain objects.** The tree has no DOM nodes or parent references: edit it with property access, store it as JSON or send it to a worker.
- **Lossless round trips.** Element order, text, comments, CDATA, processing instructions, the XML declaration, DOCTYPE, namespaces, attribute order, and unknown elements and attributes all survive `parse` → `stringify`. The tree is kept, not the exact source text: quote style, entity spelling and whitespace inside tags are normalized.
- **Strict, bounded parsing.** `parse` accepts only well-formed XML, and every error has a stable code and a source position; `parseLenient` repairs other markup on request. External entities are never loaded, and input size, nesting depth and entity expansion are limited.
- **No implicit interpretation.** Attribute values stay strings until a function explicitly parses them.
- **Type-safe.** Strict types for the whole tree, and element and attribute names per SVG version, generated from the specifications (`SvgElementName`, `SvgAttributeName`).
- **Tree-shakeable.** The API is made of independent functions without side effects, so a bundle contains only what you import: using `parse` does not pull in `stringify`.

## Features

| Area             | What it covers                                                        |
| ---------------- | --------------------------------------------------------------------- |
| **parse**        | Parse SVG into an AST, strictly or repairing malformed markup         |
| **stringify**    | Serialize an AST back to SVG                                          |
| **ast**          | `clone`, traversal, queries, type guards                              |
| **attributes**   | Helpers for the `style` and `class` attributes                        |
| **typed reads**  | Numbers, lengths, angles, `viewBox` and other attribute values        |
| **spec types**   | Element and attribute types per SVG version, generated from the specs |
| **colors**       | Extract, normalize and replace colors                                 |
| **paths**        | Parse, serialize and normalize path data (`d`)                        |
| **geometry**     | Bounds and length of path data, points along it                       |
| **shapes**       | Convert `rect`, `circle` and other shapes to path data                |
| **layout**       | Matrices and bounds of elements and groups, `viewBox` fitting         |
| **references**   | Prefix ids and the references to them                                 |
| **transforms**   | Parse, compose and apply `transform` matrices                         |
| **optimization** | Rounding, compact path data, document cleanup                         |

## Install

```sh
npm install svg-model
```

## Usage

```ts
import { parse, stringify, getRoot } from "svg-model";

const doc = parse(
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>',
);
const svg = getRoot(doc);

// The tree is plain data: edit it directly.
const circle = svg.children[0];
if (circle.type === "element") {
  circle.attributes.fill = "currentColor";
}

stringify(doc);
// <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>
```

To reach the whole API through one name, import it as a namespace. Bundlers still drop what is not used:

```ts
import * as s from "svg-model";

const doc = s.parse("<svg/>");
```

Operations mutate the document. When you need to keep the original, copy it explicitly:

```ts
import { clone } from "svg-model";

const copy = clone(doc);
```

Pass `pretty: true` to `stringify` to put each element on its own line, indented by `indent` spaces (2 by default). Whitespace that may be drawn, as in `<text>`, is kept as it is:

```ts
stringify(parse("<svg><g><rect/></g><text> a </text></svg>"), { pretty: true });
// <svg>
//   <g>
//     <rect/>
//   </g>
//   <text> a </text>
// </svg>
```

Malformed input throws an `SvgParseError` with a stable `code` and the `line`, `column` and `offset` of the problem.

Pass `positions: true` to add the source range of every node, for example to highlight an element in a code editor:

```ts
const source = '<svg>\n  <rect width="10"/>\n</svg>';
const [, rect] = getRoot(parse(source, { positions: true })).children;

rect.position;
// { start: { line: 2, column: 3, offset: 8 }, end: { line: 2, column: 21, offset: 26 } }
source.slice(rect.position.start.offset, rect.position.end.offset);
// '<rect width="10"/>'
```

`parseLenient` reads markup that is not well-formed XML, such as unquoted attributes, unclosed elements, `&nbsp;` or `xlink:href` without its namespace declaration. It returns a tree that `stringify` writes as well-formed XML. External entities and resource limits are checked as in `parse`:

```ts
import { parseLenient, stringify } from "svg-model";

stringify(parseLenient('<svg width=24><use xlink:href="#icon"></svg>'));
// <svg width="24" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#icon"/></svg>
```

`onRepair` reports what was changed, for example to show it on import:

```ts
import { parseLenient, type SvgRepair } from "svg-model";

const repairs: SvgRepair[] = [];
parseLenient("<svg><g></svg>", { onRepair: (repair) => repairs.push(repair) });
repairs;
// [{ code: "UNCLOSED_ELEMENT", name: "g", line: 1, column: 6, offset: 5 }]
```

`extractSvgs` finds the `<svg>` elements in an HTML page and reads them as a browser does, with names in any case and without namespaces:

```ts
import { extractSvgs, optimizeDocument, stringify } from "svg-model";

const html = '<p>Icon: <svg viewbox="0 0 9 9"><path d=M0,0H9 /></svg></p>';
const [{ document, position }] = extractSvgs(html);
stringify(document);
// <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0,0H9"/></svg>

// Put it back, optimized:
optimizeDocument(document);
html.slice(0, position.start.offset) +
  stringify(document) +
  html.slice(position.end.offset);
```

Element and attribute names can be checked against SVG 1.1 and SVG 2, as types and at run time:

```ts
import { isSvgAttributeName, type SvgAttributeName } from "svg-model";

isSvgAttributeName("rect", "rx"); // true
isSvgAttributeName("rect", "enable-background", "2"); // false: SVG 1.1 only

const name: SvgAttributeName<"rect", "2"> = "paint-order";
```

Colors are found and replaced where they are written: in attributes, `style` attributes, `<style>` sheets and animations. Colors that look the same match, whatever notation they are written in:

```ts
import {
  extractColors,
  stringifyColor,
  normalizeColor,
  parse,
  replaceColor,
} from "svg-model";

const icon = parse(
  '<svg><style>.a { fill: #F00 }</style><path fill="red" stroke="rgb(0 0 255)"/></svg>',
);

extractColors(icon).map((use) => use.value); // ["#F00", "red", "rgb(0 0 255)"]

// Distinct colors, in one form:
const colors = extractColors(icon).flatMap(({ color }) =>
  color ? [stringifyColor(normalizeColor(color))] : [],
);
new Set(colors); // Set { "#f00", "#00f" }

replaceColor(icon, "red", "currentColor"); // 2
```

Colors are read as hex, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, names and `currentColor`. `normalizeColor` converts them to sRGB, and clamps a color outside of it as browsers do on an sRGB screen.

Path data is read into one plain object per command, written back in one readable form, and normalized to absolute full commands. Numbers are kept exactly; relative coordinates are summed as decimals, so `0.1 + 0.2` stays `0.3`:

```ts
import { normalizePath, parsePath, stringifyPath } from "svg-model";

const path = parsePath("M10,20l5-5 10 0Z");
// [
//   { type: "M", x: 10, y: 20 },
//   { type: "l", x: 5, y: -5 },
//   { type: "l", x: 10, y: 0 },
//   { type: "Z" },
// ]

stringifyPath(path!); // "M10 20 l5 -5 l10 0 Z"
stringifyPath(normalizePath(path!)); // "M10 20 L15 15 L25 15 Z"
stringifyPath(normalizePath(parsePath("M0.1 0 l0.2 0 h0.4")!)); // "M0.1 0 L0.3 0 L0.7 0"

parsePath("M10 20 L"); // undefined: invalid path data
```

`splitPath` gives each subpath as a path of its own, and `reversePath` draws a path from its end to its start:

```ts
import { parsePath, reversePath, splitPath, stringifyPath } from "svg-model";

splitPath(parsePath("M0 0 h4 v4 z m1 1 h2")!).map(stringifyPath);
// ["M0 0 L4 0 L4 4 Z", "M1 1 L3 1"]

stringifyPath(reversePath(parsePath("M0 0 h4 q2 0 2 2")!)); // "M6 2 Q6 0 4 0 L0 0"
```

Paths are measured exactly, curves and arcs included, as `getBBox()` and `getTotalLength()` measure them in browsers:

```ts
import {
  getPathBounds,
  getPathLength,
  getPointAtLength,
  measurePath,
  parsePath,
} from "svg-model";

getPathBounds(parsePath("M0 0 C0 -10 10 -10 10 0")!);
// { x: 0, y: -7.5, width: 10, height: 7.5 }: the curve, not its control points

getPathLength(parsePath("M0 0 L3 4 Z")!); // 10
getPathLength(parsePath("M-1 0 A1 1 0 0 1 1 0 A1 1 0 0 1 -1 0")!); // 6.283185307179586, 2π

// The point 15 units along, and the direction there in degrees:
getPointAtLength(parsePath("M0 0 H10 V10")!, 15); // { x: 10, y: 5, angle: 90 }

// For many points on one path, measure it once:
const measure = measurePath(parsePath("M0 0 H10 V10")!);
measure.length; // 20
measure.getPointAtLength(5); // { x: 5, y: 0, angle: 0 }
```

`pathToCubics` draws a path with cubic curves only, for morphing, a canvas or a font. Arcs are approximated to within 0.03% of the radius:

```ts
import { parsePath, pathToCubics, stringifyPath } from "svg-model";

stringifyPath(pathToCubics(parsePath("M0 0 h3 q3 0 3 3 z")!));
// "M0 0 C1 0 2 0 3 0 C5 0 6 1 6 3 Z"
```

Shapes convert to the path that draws them, so they can be measured and transformed too:

```ts
import { getPathBounds, shapeToPath, stringifyPath } from "svg-model";

// <rect width="10" height="6"/>
stringifyPath(shapeToPath(rect)!); // "M0 0 L10 0 L10 6 L0 6 Z"

// <circle cx="5" cy="5" r="3"/>
getPathBounds(shapeToPath(circle)!); // { x: 2, y: 2, width: 6, height: 6 }

// <rect width="50%" height="6"/>
shapeToPath(rect); // undefined: depends on the viewport
```

The matrix from an element to the root, through every `transform` and nested `<svg>` on the way, tells where the element is in the drawing:

```ts
import { getElementBounds, getElementMatrix, getRoot } from "svg-model";

// <svg><g transform="translate(5 6)"><rect transform="scale(2)"/></g></svg>
getElementMatrix(getRoot(document), rect); // { a: 2, b: 0, c: 0, d: 2, e: 5, f: 6 }

// The bounds of a shape or of everything in a group, in the same coordinates:
// <svg><g transform="scale(2)"><rect x="5" width="10" height="10"/></g></svg>
getElementBounds(getRoot(document), group); // { x: 10, y: 0, width: 20, height: 20 }
```

The size of a text depends on the font, so a group with a text has no bounds, unless the page measures the text:

```ts
// `nodes` is a Map from the elements to their nodes on the page:
getElementBounds(getRoot(document), group, {
  measureText: (text) => nodes.get(text)?.getBBox(),
});
```

`fitViewBox` removes the empty space around a drawing, with its strokes counted:

```ts
import { fitViewBox } from "svg-model";

// <svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12"/></svg>
fitViewBox(document); // true: viewBox="4 6 16 12"
fitViewBox(document, { padding: 1 }); // true: viewBox="3 5 18 14"
```

`findReferences` lists what uses an element, such as the shapes a gradient fills:

```ts
import { findReferences } from "svg-model";

// <linearGradient id="a"/><path fill="url(#a)"/>
findReferences(document, "a");
// { references: [{ element: path, attribute: "fill" }], complete: true }
```

`complete` is `false` when there may be more, as in a document with a `<script>`.

Several SVGs in one HTML page share their ids. A prefix for each keeps their gradients, masks and symbols apart:

```ts
import { prefixIds } from "svg-model";

// <linearGradient id="a"/><path fill="url(#a)"/>
prefixIds(document, "icon1_"); // true
// <linearGradient id="icon1_a"/><path fill="url(#icon1_a)"/>
```

`prefixClasses` does the same for classes such as `.cls-1`, which Illustrator writes in every file, and for `@keyframes`:

```ts
import { prefixClasses } from "svg-model";

// <style>.cls-1{fill:red}</style><path class="cls-1 icon"/>
prefixClasses(document, "icon1_"); // true
// <style>.icon1_cls-1{fill:red}</style><path class="icon1_cls-1 icon"/>
```

Both return `false` and change nothing when they cannot update every reference, as in a document with a `<script>`.

`createSprite` puts icons into one file, each as a `<symbol>` with its names prefixed, for `<use href="sprite.svg#home"/>`:

```ts
import { createSprite, stringify } from "svg-model";

const sprite = createSprite([
  { id: "home", document: home },
  { id: "logo", document: logo },
]);
stringify(sprite);
// <svg xmlns="…"><symbol id="home" viewBox="0 0 24 24">…</symbol><symbol id="logo" …
```

It throws for an icon that would change the others, such as one with `<style>path{fill:red}</style>`.

Transform lists are read in the syntax browsers apply in the `transform` attribute, composed into one matrix and applied to path data, arcs included:

```ts
import {
  getTransformMatrix,
  parsePath,
  parseTransform,
  stringifyPath,
  stringifyTransform,
  transformPath,
} from "svg-model";

const list = parseTransform("translate(10,20) rotate(90)");
// [{ type: "translate", x: 10, y: 20 }, { type: "rotate", angle: 90 }]

const m = getTransformMatrix(list!); // { a: 0, b: 1, c: -1, d: 0, e: 10, f: 20 }
stringifyTransform([{ type: "matrix", ...m }]); // "matrix(0 1 -1 0 10 20)"

stringifyPath(transformPath(parsePath("M0 0 h10 a5 5 0 0 1 0 10")!, m));
// "M10 20 L10 30 A5 5 0 0 1 0 30"

parseTransform("rotate(45deg)"); // undefined: units work only in CSS
```

`optimizeDocument`, the safe preset, makes a document smaller and keeps its picture:

```ts
import { optimizeDocument, parse, stringify } from "svg-model";

const document = parse(
  `<svg version="1.1" viewBox="0 0 24 24"><path fill="none" d="M0 0h24v24H0z"/>` +
    `<path fill="#ff0000" d="M 2,2 C 4.761,2 7,4.239 7,7 H 2 Z"/></svg>`,
);
optimizeDocument(document);
stringify(document);
// <svg viewBox="0 0 24 24"><path fill="red" d="m2 2a5 5 0 015 5H2z"/></svg>
```

Behind the preset is a set of passes, each its own function, so a bundle gets only the ones it imports. Rounding is never implicit: `roundPath` takes the places, and `roundPaths` keeps every point within 10⁻⁴ of the drawing, following the transforms above each path:

```ts
import {
  applyTransforms,
  minifyColors,
  minifyPath,
  minifyPaths,
  parse,
  parsePath,
  removeComments,
  roundPath,
  roundPaths,
  stringify,
} from "svg-model";

minifyPath(
  roundPath(parsePath("M10.0042 20.0018 L10.0042 30.5 L20 30.5 Z")!, 2),
);
// "m10 20v10.5h10z"

const document = parse(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><!-- Generator: editor -->` +
    `<path fill="#FF0000" transform="translate(2 0)" d="M 1.23456 2.34567 L 10 10 L 1.23456 10 Z"/></svg>`,
);
removeComments(document);
minifyColors(document);
applyTransforms(document);
roundPaths(document);
minifyPaths(document);
stringify(document);
// <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="red" d="m3.235 2.346L12 10H3.235z"/></svg>
```

`simplifyPaths`, after `roundPaths`, writes curves as arcs, quadratic curves or lines where the outline moves by no more than a ten-thousandth of the drawing. `simplifyPath` does so for one path, with a tolerance you choose:

```ts
import { minifyPath, parsePath, simplifyPath } from "svg-model";

const path = parsePath("M0 0 C2.761 0 5 2.239 5 5")!;
minifyPath(simplifyPath(path, 0.01)); // "m0 0a5 5 0 015 5"
```

`removeInvisibleElements` removes what draws nothing, such as the empty square behind many icons, hidden layers and empty groups. `removeRedundantAttributes` removes attributes and `style` declarations that change nothing, such as `fill-opacity:1` in files from Inkscape.

Passes such as `removeMetadata`, `removeEditorData` and `removeUnusedIds` keep the picture but remove what a page or an editor may read, so they are named for what they remove and never run by themselves. Browser tests compare the drawings before and after every pass in Chromium, Firefox and WebKit.

## Performance

`parse` runs 3.5–5.5 times as fast as svg-parser and 7–22 times as fast as svgson, and `stringify` 2.5–3 times as fast as svgson. Speed, bundle sizes and what the optimization passes save are in [Benchmarks](./website/src/content/docs/benchmarks.md).

## Runtimes

- Node.js ≥ 22
- Bun ≥ 1.2.23
- Chromium, Firefox and WebKit

## Documentation

- [ARCHITECTURE.md](./docs/ARCHITECTURE.md): the decisions behind the design and the rules the code follows
- [MODULES.md](./docs/MODULES.md): spec data, colors, paths, geometry, transforms, shapes, layout and references to ids
- [Benchmarks](./website/src/content/docs/benchmarks.md): speed, bundle sizes and optimization results, compared with svgson, svg-parser and SVGO
- [SECURITY.md](./SECURITY.md): how to report a vulnerability
- [OPTIMIZE.md](./docs/OPTIMIZE.md): the optimization passes, what counts as safe and how precision is chosen
- [TOOLING.md](./docs/TOOLING.md): tools, CI, releases, bundle sizes and the dependency policy

## License

[MIT](./LICENSE)
