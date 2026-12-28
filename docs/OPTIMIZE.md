# Optimization

The optimization passes make path data and documents smaller without changing how they render (v0.7). The rules every module follows are in [ARCHITECTURE](ARCHITECTURE.md). This document records which passes exist, what counts as safe and how precision is chosen (A29); path data and the document passes follow it.

## Separate functions

Each pass is its own exported function; there is no `optimize(document, options)` with a plugin list (A29):

```ts
const path = parsePath(element.attributes.d)!;
element.attributes.d = minifyPath(roundPath(path, 2));
removeComments(document);
```

- **Tree-shaking.** A bundle gets only the passes it imports ([Public API](ARCHITECTURE.md#public-api)). A single `optimize` with flags would pull in every pass, as a preset does.
- **No options (A15).** Each function takes only its data. The number of decimal places of `roundPath` is data: there is no default it could fall back to (A23).
- **Values and documents.** Passes on path data and transform lists work on values, not on elements ([Module structure](ARCHITECTURE.md#module-structure), rule 3), and return new values, as `normalizePath` does. Passes on documents mutate the tree in place and return `void` (A17).
- **One preset.** `optimizeDocument` runs the safe passes, see The preset below. It is a function on top of them, so the passes stay separate.

## The preset

`optimizeDocument(document)` runs the passes that draw the same picture (A44):

```ts
const document = parse(text);
optimizeDocument(document);
stringify(document);
```

It is the same as these calls, in this order:

```ts
removeComments(document);
removeInvisibleElements(document);
removeRedundantAttributes(document);
minifyColors(document);
applyTransforms(document);
roundPaths(document);
simplifyPaths(document);
minifyPaths(document);
minifyTransforms(document);
removeUnusedNamespaces(document);
removeFormattingWhitespace(document);
```

- **The order.** `applyTransforms` comes before `roundPaths`, which rounds by the transforms that are left, and `simplifyPaths` after it, since rounding later would undo what it saves. The order of the first four made no difference on the corpus.
- **No options.** For another set of passes, call them one by one: options would not make a bundle smaller, since it would hold every pass.
- **Context passes come first.** To remove metadata, editor data and unused ids too, call `removeMetadata`, `removeEditorData` and `removeUnusedIds` before it, so that it removes the groups and namespaces they leave empty or unused.
- **Precision.** Outlines move by at most about 2 × 10⁻⁴ of the larger side of the drawing. A second run may change a path a little more, so run it on the original; on the icon sets, nothing changes after the third run, and the sides of the drawings had moved by at most 1.6 × 10⁻⁴.
- **The output may change.** A minor version may add a pass that is safe in the sense below, or make one better, so the exact output is not part of the API.
- **Tests.** Browsers draw the fixtures and icons the same after the context passes and `optimizeDocument`. In the corpus, no file gets longer, and every reference still finds its element.

## What is safe

A pass is **safe** when the file, shown on its own, as in `<img>` or a CSS `background-image`, draws the same picture before and after it, except for the rounding the caller asked for. Showing a file on its own is what optimization is for; the stricter rule, that nothing changes in any context, would leave almost nothing to remove, because a page can style the inline SVG by class, script it, or link to its elements by `id`.

- **Context passes are separate.** Passes that are safe on their own but can break a page that uses the file, such as removing `<metadata>`, editor data or unused `id` attributes, are named for what they remove and say in their TSDoc what they can break. They will never be part of the preset.
- **When unsure, do nothing.** A pass that cannot tell whether a change is safe leaves the element alone rather than guess, as the colors module leaves selectors unresolved (A22). In particular, a pass that depends on which styles apply skips any document with a `<style>` element that may set them, since selectors are not matched ([Colors](MODULES.md#colors)), and passes that change the tree skip `<script>`, event handler attributes and `xml:space="preserve"` content.
- **Checked by pixels.** Browser tests draw documents before and after the passes as images to a 128×128 canvas in Chromium, Firefox and WebKit and compare the pixels (see Checked by pixels below). Unit and property tests check each pass as for the other modules.

## Precision

Rounding stays explicit (A23): the caller gives the number of decimal places, as `floatPrecision` does in SVGO.

- **Decimal places, not significant digits.** Coordinates in one drawing share one scale, so the same absolute error is what matters everywhere in it; significant digits would keep `0.5` to a millionth and move `1000.5` by a unit.
- **No accumulated error.** `roundPath` rounds the absolute position of every point, end and control points alike, and writes relative commands as exact decimal differences of the rounded positions ([Paths](MODULES.md#paths)). Rounding relative numbers on their own would add up: a hundred `l0.004` rounded to two decimals move the end of the path by 0.4.
- **Arcs.** Radii are rounded to the same places, except where that would change the shape: a radius that would become 0, which draws a line, and radii too small to reach the end point, which renderers scale up so that only their ratio counts, are kept as written. The rotation is kept, since an error in degrees moves a point by the radius times that error, not by a fixed amount, and the flags are not numbers. An arc whose end point would round onto its start, which draws nothing, ends one unit away instead.
- **Shortest form.** A rounded number is written in its shortest form, as everywhere ([Paths](MODULES.md#paths)), so `1.50` is `1.5`.
- **Precision from the drawing.** `getPathPrecision(viewBox, matrix)` returns the fewest decimal places that keep every point of a path within 10⁻⁴ of the larger side of the `viewBox`, as seen through `matrix`, the map from the coordinates of the element to those of the root: one and a half units of the last place, the most `roundPath` moves a point, times the largest stretch of the matrix, its larger singular value, must not exceed that. This gives 3 places for a 24×24 icon at scale 1, where 2 would move a reflected control point by up to 0.015, and 4 inside `scale(10)`; a drawing shown 2000 px wide moves by at most 0.2 px. A matrix that stretches nothing, such as `scale(0)`, draws nothing and gives `undefined`. The caller still passes the result to `roundPath`, so rounding is never implicit.
- **Arcs may need more.** The ends of an arc stay within that distance, but its middle may not: the center of a half circle moves by about the square root of the error of its radius, and a circle drawn as one arc turns with the short chord between its ends. With 3 places, 38 of the 3466 Simple Icons had an arc off by more than 1.5 times the tolerance, the worst by 35 times. `roundPaths` compares three points of every arc and gives the path more places, up to 6 more, or leaves its numbers as they are, until they stay within the tolerance.

## Passes in v0.7

**Path data**: `roundPath` and `minifyPath`, described below.

**Documents**, safe:

- `removeComments`, `minifyColors`, `minifyPaths` and `minifyTransforms`, described under Documents below.
- `applyTransforms`, applying the `transform` of a `<path>` to its path data, described under Documents below.

- `roundPaths`, described under Documents below too.

- `removeUnusedNamespaces`, described under Context passes below, since it is the step after them.

- `removeFormattingWhitespace`, described under Whitespace below.

- `removeInvisibleElements`, described under Invisible elements below.

- `removeRedundantAttributes`, described under Redundant attributes below.

- `simplifyPaths`, described under Simplifying below.

**Documents**, context passes: `removeMetadata`, `removeEditorData` and `removeUnusedIds`, described under Context passes below.

## Path data

`roundPath(path, decimals)` and `minifyPath(path)` are the path passes. They work on segments, as `normalizePath` does ([Paths](MODULES.md#paths)), and are meant to run one after the other:

```ts
minifyPath(roundPath(parsePath("M10.004 20 L10.004 30.5 L20 30.5")!, 2));
// "m10 20v10.5h10"
```

- **`roundPath`** returns a new path with the same commands, rounded as described under Precision: every point a segment writes is within half a unit of the last place of where it was. The control point that `S` or `T` reflects is computed from two rounded points and is within one and a half units, and an arc kept from collapsing ends one unit away. A rounded path rounds to itself. Places are an integer from 0 to 100, as `toFixed` takes, or a `RangeError` is thrown.
- **`minifyPath`** writes the shortest path data of the same path. Each segment may be written absolute or relative, `L` as `H` or `V` along an axis, and `C` or `Q` as `S` or `T` where its first control point is exactly the one they imply. A letter is left out where the previous one implies it, `L` after `M` and `l` after `m` included. Numbers lose a leading zero (`.5`) and take an exponent where that is shorter (`1e-5`), unless the plain form saves a space: `1.5.0002` rather than `1.5 2e-4`. There is no space before `-`, before a second `.` after a number with a point, or after an arc flag, as both grammars allow ([Paths](MODULES.md#paths)): `a5 5 0 0110 0`. Of two forms that are as long, the relative one is chosen, the first `m` included: the bytes are the same, and relative numbers repeat more, so gzip makes them shorter, by 0.3 to 1.2 percentage points over the absolute ones on the corpora.
- **The whole path, not segment by segment.** The choice of one segment changes the next one only through the letter it can leave out and through what it ends with, a letter, a flag, a number with a point or another number. `minifyPath` keeps the shortest text for each of these states, segment by segment, so the result is the shortest these forms allow; choosing each segment on its own leaves letters in that a relative moveto would have implied.
- **No number changes.** A relative form is used only where adding its numbers back to the current point gives exactly the same numbers, with the exact sums of normalization ([Paths](MODULES.md#paths)), and `S` and `T` only where the implied control point is exactly the written one. So `parsePath` of the result normalizes to what the path normalizes to, for decimals and for any double; the tests check both, and that a minified path minifies to itself. `-0` is written as `0`.
- **Not removed:** segments of zero length, which draw a dot with a round or square line cap, and a line back to the start before `Z`, which changes the line join there.
- **Corpus.** Over the 35,737 `d` attributes of the fixtures and icon sets, no path is longer after `minifyPath` than it was written, and every path, minified as it is and after rounding to 2 places, reads back as the same path. What it saves is in [Path data](../website/src/content/docs/benchmarks.md#path-data).
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): `minifyPath` includes `normalizePath`. A bundle of `parse` alone does not change.

## Simplifying

`simplifyPath(path, tolerance)` writes the curves and arcs of a path in a shorter way that stays within a distance of them, in the units of the path, and `simplifyPaths(document)` does so for the paths of a document (A42):

```ts
const path = parsePath("M0 0 C2.761 0 5 2.239 5 5")!;
minifyPath(simplifyPath(path, 0.01)); // "m0 0a5 5 0 015 5"

roundPaths(document);
simplifyPaths(document);
```

- **What changes.** A cubic curve becomes a line, a quadratic curve or an arc of a circle, or gets the control point that `S` implies; a flat quadratic curve becomes a line; and the radius of an arc of a circle and the control point of a new quadratic curve get as few decimal places as fit. The shortest of these forms, as `minifyPath` writes it, is taken. Arcs of ellipses stay.
- **Within the tolerance, in both directions.** No point of the new outline is farther from the old one, and none of the old one from the new one. A curve that turns back or goes beyond its ends does not become a line, nor an arc that it does not run along.
- **One segment for one.** Segments are not merged, and each ends where it did, so errors do not add up along the path.
- **The tolerance of a document** is that of `roundPaths`, 10⁻⁴ of the larger side of the drawing, seen through the matrix of the path. After both, an outline is within about 2 × 10⁻⁴ of where it was: 0.4 px in a drawing shown 2000 px wide.
- **Strokes and markers.** The direction at the end of a short curve may change more than its place does, which turns a marker and the end of a wide stroke. So `simplifyPaths` leaves alone a path with a stroke or a marker, its own or inherited, and every path of a document whose `<style>` mentions one. It also leaves a path with an animation, and what `roundPaths` leaves.
- **After rounding, once.** Rounding after it would move the numbers it chose. Every call may use the tolerance again, so call it once on a document.
- **Tests.** The distance between the outlines is measured, in both directions, for 1000 random curves near arcs, quadratic curves and lines per run, and for every path of the fixtures and icons in documents with a `viewBox` and no transforms. The browser tests compare the pixels.

## Documents

The first document passes rewrite values in place and never add, remove or move an element. Each takes a document or an element, the element itself included, mutates it and returns `void` (A17):

```ts
removeComments(document);
minifyColors(document);
minifyPaths(document);
minifyTransforms(document);
```

- **`removeComments`** removes every comment except those that start with `!`, such as `<!--! license -->`, which JavaScript and CSS minifiers keep too. Texts that a removed comment stood between are joined into one, as `parse` would read the output, so the result round-trips. Text in `<style>` and `<script>` reads the same, since an XML comment is not part of it.
- **`minifyColors`** writes each color where `extractColors` finds it ([Colors](MODULES.md#colors)), `<style>` declarations and animations included, since only the value changes, as `minifyColor(color)` gives it, when that is shorter than the color as written. `minifyColor` returns the shorter of the hex form of the normalized color and a named color with that value, such as `red` for `#ff0000` and `#000` for `black`, or `undefined` for `currentColor`, for `lab()`, `lch()`, `oklab()` and `oklch()`, of which browsers keep more than a hex color can, and for a color with an alpha other than 1: `#rgba`, `#rrggbbaa`, `transparent` and `rebeccapurple` are CSS Color 3 and 4, which SVG 1.1 renderers do not read, so they are never written either. Channels are rounded as CSS renders them ([Colors](MODULES.md#colors)), so `rgb(127.5, 0, 0)` becomes `maroon`; an `hsl()` color whose channel falls half-way may be one step off in one engine, which normalization allows for.
- **`minifyPaths`** writes the `d` of every `<path>`, `<glyph>` and `<missing-glyph>` with `minifyPath` when that is shorter, so every path draws exactly as it did. Path data that does not parse, prefixed elements such as `<svg:path>` and other attributes with path data, such as `path` on `<animateMotion>`, are left as they are.
- **`minifyTransforms`** writes every `transform`, `gradientTransform` and `patternTransform` with `minifyTransform(functions)` when that is shorter, and removes a list that does nothing. `minifyTransform` drops functions that do nothing and optional arguments with their default value, then writes whichever is shortest of that list, one function, a translation and a scale, or `matrix(…)`, among those whose matrix is exactly the same: `translate(10-5)` for `matrix(1, 0, 0, 1, 10, -5)`, `scale(2)` for `translate(0, 0) scale(2, 2)`. Functions are written without a space between them, and numbers without a leading zero, with an exponent where that is shorter, and without a space before `-` or a second `.`.
- **`roundPaths(document)`** rounds the `d` of every `<path>` to the places `getPathPrecision` gives for it and writes it with `minifyPath` when that is shorter. The drawing is the `viewBox` of the root `<svg>`, or its `width` and `height` in pixels; without either, nothing is rounded. The matrix of a path is the product of the `transform` of its ancestors and its own, built while walking down from the root, which is all the matrix from the root to an element ([Transforms](MODULES.md#transforms)) needs where nothing else moves it.
- **Where the matrix is unknown, nothing is rounded.** A path is left alone inside any element but `<g>`, `<a>` and `<switch>`: `<defs>`, `<symbol>`, `<marker>`, `<pattern>`, `<clipPath>` and `<mask>` draw their children elsewhere or at another scale, `objectBoundingBox` units among them, and a nested `<svg>` has a `viewBox` of its own. So is a path that an `href` links to, or whose ancestor one links to, since `<use>` may draw it again at any scale; a path in or under an element with a `transform` that does not parse, a `style` that sets `transform`, `scale`, `rotate`, `translate`, `zoom` or an `offset-*` property, or an `<animateTransform>` or `<animateMotion>` child; and every path of a document with a `<script>` or a `<style>` whose text mentions one of these properties.
- **`applyTransforms(document)`** draws the path data of each `<path>` with a `transform` through its matrix with `transformPath` ([Transforms](MODULES.md#transforms)), writes it with `minifyPath` and removes the attribute, when that is shorter than the two were: usually for a translation or a scale, rarely for a rotation, whose sines are long. A transform scales the stroke and places paint servers, markers, clips, masks and filters in the coordinates of the path, so a path is left alone when anything depends on them: a stroke or markers, set on it or inherited, a fill with `url(…)`, set or inherited, `clip-path`, `mask`, `filter` or `vector-effect` on it, a child other than `<title>`, `<desc>` and `<metadata>`, such as an animation, a `style` that moves it, an `href` that links to it or an ancestor, since `<use>` may give it a stroke, or an ancestor other than `<g>`, `<a>` and `<switch>`. So is a path with a matrix without an inverse, which draws nothing while the collapsed path would draw a line, and every path of a document with a `<script>`, or a `<style>` that mentions any of these properties or `url(`. Inherited values are read from the `style` attribute and the presentation attributes of the path and its ancestors, the nearest first, skipping `inherit`.
- **Linked gradients and patterns.** A gradient or pattern with `href` or `xlink:href` takes the `gradientTransform` or `patternTransform` of the element it links to when it has none of its own, so an identity there is kept, written `scale(1)`, rather than removed.
- **Corpus.** Only 10 paths in the fixtures and icon sets have a `transform` of their own, 9 of which `applyTransforms` applies, so it is checked mostly by its unit tests and the pixel comparison in browsers. Every fixture and icon, after `roundPaths`, round-trips, and in a document without transforms, no point of a path moves by more than 10⁻⁴ of the larger side of the `viewBox`, and no side of the bounds of an arc by more than 1.5 times that. Every fixture and icon, after the four other passes, is no longer than it was, round-trips, keeps only `<!--! … -->` comments and has the same elements with the same normalized paths, transform matrices and colors. What the passes save is in [Documents](../website/src/content/docs/benchmarks.md#documents).
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): most of `minifyColor` and `minifyColors` is the color scanner and the named color table, most of `applyTransforms` is `transformPath` and `minifyPath`, and `roundPaths` adds the path functions, the transform functions, `parseStyle` and the reads of `viewBox` and lengths it uses. A bundle of `parse` alone does not change.

## Whitespace

`removeFormattingWhitespace(document)` removes the whitespace-only text that only formats the document: line breaks and indentation between elements, and around the root element. It removes text only, never an element, and mutates the tree like the other document passes.

- **Where whitespace stays.** Whitespace may be drawn or read in some places, so the pass keeps it, with everything inside: in `<text>`, `<tspan>`, `<textPath>`, `<tref>` and `<altGlyph>`, which lay out every space, including one between two `<tspan>` in an `<a>`; in `<style>` and `<script>`; in `<title>` and `<desc>`, which screen readers read; in `<metadata>`, whose RDF literals may be spaces; and in `<foreignObject>`, whose HTML draws a space between inline elements. It also stays under `xml:space="preserve"`, in an element with other text or CDATA, and in a prefixed element, such as editor data, whose meaning the pass does not know.
- **Styles and scripts.** CSS `:empty` matches an element only without whitespace text, so an element whose only child is whitespace keeps it when a `<style>` mentions `:empty`, `:blank` or `@import`, or a style sheet is linked with `<?xml-stylesheet?>`. A document with a `<script>` or an event handler attribute is left alone, since a script may read the text nodes.
- **One set of rules.** The same rules decide where `stringify(node, { pretty: true })` adds indentation ([Serialization](ARCHITECTURE.md#serialization-stringify-module)), so the pass undoes pretty printing: a document and its pretty output read back give the same tree after it.
- **Corpus.** Every fixture and icon keeps its text other than whitespace and round-trips, and the browser tests draw the same pixels. What it saves is in [Documents](../website/src/content/docs/benchmarks.md#documents).

## Invisible elements

`removeInvisibleElements(document)` removes the elements that draw nothing, such as the empty square behind every Tabler icon (A41):

```ts
// <svg><path stroke="none" fill="none" d="M0 0h24v24H0z"/><path d="M2 2h9v9"/></svg>
removeInvisibleElements(document);
// <svg><path d="M2 2h9v9"/></svg>
```

- **What goes.** Shapes without a fill and a stroke, by their own attributes and `style` or inherited ones, and shapes without a size; elements with `display="none"`; shapes, images and texts hidden by `visibility`, when no part of them is visible; and containers with nothing in them, `<g>`, `<a>`, `<svg>`, `<switch>`, `<defs>`, `<symbol>`, `<marker>`, `<mask>`, `<pattern>` and `<clipPath>`, also when the pass emptied them. The paint is that of [painted bounds](MODULES.md#painted-bounds).
- **What may show stays.** Transparent elements and colors, which animations often show; animated elements, and what inherits from them; and shapes in a `<symbol>`, in `<defs>` or in an element with a reference to it, since a `<use>` may paint them.
- **What something needs stays.** An element that an `href`, `url(#…)`, ARIA relation, animation or selector refers to, and one around such an element, a `<style>`, a `<!--! … -->` comment or an animation of another element.
- **What acts without paint stays.** Shapes with markers, a filter or `pointer-events`; shapes in a group with a `clip-path`, `mask`, `filter` or `transform-box`, whose size may count; the shapes of a `<clipPath>`; an empty group with a filter, which may draw by itself; the children of a `<switch>`, which would draw the next one; and shapes and groups with a `<title>`, a `<desc>`, a `role` or an ARIA attribute.
- **Styles and scripts.** With a `<style>`, only what it cannot show is removed: one that sets `fill` keeps shapes without a fill, one that sets `display` keeps hidden elements. With a selector that depends on the elements around, such as `:nth-child` or `a + b`, with a `<script>`, an event handler or a linked style sheet, nothing is removed.
- **Outside the file.** A page that shows a hidden element by its class or id no longer finds it, and an editor loses hidden layers. The picture of the file itself stays the same, so the pass is safe in the sense above.
- **The document.** For an element passed in, what its ancestors set is not known, so only elements with `display="none"` and empty containers are removed.
- **Tests.** In browsers, 300 random documents per run, with nested groups, `<use>`, markers, clip paths, masks and filters, draw exactly the same pixels. In the corpus, every reference still finds its element, and the painted bounds stay the same.

## Redundant attributes

`removeRedundantAttributes(document)` removes the attributes and `style` declarations that change nothing, which Inkscape writes by the dozen (A43):

```ts
// <svg version="1.1"><path style="fill:red;fill-opacity:1;stroke:none;stroke-width:2" d="M0 0h9v9"/></svg>
removeRedundantAttributes(document);
// <svg><path style="fill:red" d="M0 0h9v9"/></svg>
```

- **Initial and inherited values.** A property goes when its computed value stays the same without it: `opacity: 1`, `fill="#000"` where no ancestor sets `fill`, or `fill="none"` in a group with `fill="none"`. It goes from `style` and the presentation attribute alike.
- **What nothing uses.** On a shape without a stroke, `stroke-width` and the other `stroke-*` properties, unless a marker takes its size from them; on one without a fill, `fill-opacity` and `fill-rule`; and `clip-rule` outside a `<clipPath>`. With `pointer-events`, they stay.
- **Other attributes.** `x`, `y`, `cx` and the like set to 0, units and `preserveAspectRatio` with their default, `version`, `xml:space` in a document without text, and `enable-background`, `solid-color` and `solid-opacity`, which no browser reads. Gradients and patterns keep theirs, since they may override those of the one an `href` links to.
- **Only known values.** A value counts only when it is known to be valid, since a browser ignores one that is not and uses another. So named colors other than `black` and `white`, lengths with other units than `px`, `var()` and `!important` stay.
- **`<use>`.** What a `<use>` may draw inherits from it too, so elements with a reference to them, in `<defs>` or in a `<symbol>` keep inherited properties, unless one between them and the `<use>` sets the same.
- **Styles, animations and scripts.** A property that a `<style>` mentions or an animation sets is kept everywhere, whatever its value. With an attribute selector, a `<script>`, an event handler or a linked style sheet, nothing is removed.
- **In a page.** An inline SVG inherits from the elements around it: without its `fill="#000"`, an icon takes the `fill` of the page. The file itself draws the same, so the pass is safe in the sense above.
- **The document.** For an element passed in, what it inherits is not known, so its inherited properties stay.
- **Tests.** In browsers, 500 random documents per run keep the computed style of every element, and 300 draw exactly the same pixels, with `<use>`, markers, clip paths and values that are not valid. In the corpus, the painted bounds of every element stay the same.

## Context passes

Three passes remove data that draws nothing but that someone else may read: a page that styles or scripts the file by id, a link to `file.svg#id`, or an editor that opens the file again. They take a document or an element and mutate it like the other document passes; pass the document, since a reference or namespace declaration outside an element passed in is not seen.

```ts
removeMetadata(document);
removeEditorData(document);
removeUnusedIds(document);
removeUnusedNamespaces(document);
```

- **`removeMetadata`** removes every `<metadata>` element, where editors write the license, author and title as RDF. `<title>` and `<desc>` stay: screen readers use them.
- **`removeEditorData`** removes the elements and attributes in the namespaces of Inkscape, Sodipodi, Adobe Illustrator and its extensions, Sketch and Serif (Affinity), and their declarations. A namespace is recognized by its URI, whatever its prefix, following the declarations in scope, so a prefix declared again for another URI below is kept. A prefix that a `<style>` may select by, as `[inkscape\:label]` or `inkscape|label`, is kept. Reopening the file in the editor then loses layers, guides and the like.
- **`removeUnusedIds`** removes the `id` attributes nothing in the document refers to. An id counts as used when an `href` or `xlink:href` links to it, or an animation sets such a link (`<set attributeName="href" to="#a">`), a `url(#…)` in any attribute or `<style>` names it, a `<style>` selects by it, an animation's `begin` or `end` waits for it, or an ARIA relation, or an HTML attribute such as `for` inside `<foreignObject>`, lists it. References are read decoded: `#a\-b` in CSS and in `begin`, and `#a%20b` in a URL. A color such as `#abc` in a `<style>` is not a reference. The pass keeps the ids of `<view>` and `<symbol>`, which are only there for links from outside, and ids with anything but ASCII letters, digits, `_` and `-`, which editors rarely generate. A document keeps every id when something may refer to any of them: a `<script>`, an event handler attribute, a `javascript:` link, a style sheet it imports with `@import` or links with `<?xml-stylesheet?>`, or an attribute selector that matches ids or references, such as `[id^="a"]`. The references are found by the `references` module ([Module structure](ARCHITECTURE.md#module-structure)).
- **`removeUnusedNamespaces`** is not a context pass: it removes the `xmlns:prefix` declarations that no element or attribute name in their scope uses, such as the `xmlns:rdf` and `xmlns:dc` that `removeMetadata` leaves behind, and an unused `xmlns:svg`. A declaration nobody uses draws nothing and changes nothing anyone reads. The default namespace, `xmlns`, stays.
- **Texts are joined** where a removed element stood between two, as for comments, so the output round-trips.
- **Corpus.** Every fixture and icon, after the context passes and `removeUnusedNamespaces`, round-trips, and every `href` and `url(#…)` that found an element still finds it. What they save is in [Documents](../website/src/content/docs/benchmarks.md#documents).

## Checked by pixels

`test/render.test.ts` runs in the browser projects only. It draws each document as an image, from a `Blob` URL, to a 128×128 canvas, before and after every pass, safe and context ones, and compares the two:

- **The measure.** The largest difference of one channel, averaged over blocks of 4×4 pixels, must stay within 32 of 255, an eighth of the range. Single pixels are a poor measure: browsers compute the coverage of a pixel from a few rows of samples, so an edge that moves by a hundredth of a pixel across a row of samples changes a line of pixels by up to a quarter, as rounding to `getPathPrecision` does. Averaged over a block, that stays below 16 on the corpus; rounding ten times coarser goes over 32 in one file of twenty, and a hundred times coarser in one of six, up to 236.
- **The corpus.** Every fixture and every 20th icon of each set, about 600 files, drawn in up to 7 seconds per browser. The passes that change no number, such as `minifyPaths`, draw exactly the same pixels; all the difference comes from rounding. Files with `<foreignObject>` are left out: Chromium does not let a canvas be read after drawing such an image.
- **Random documents.** Few paths in the corpus have a `transform` of their own, so 100 random closed shapes of lines, curves and arcs per run, with random translations, scales and rotations on the path and on its group, are drawn the same way. They exercise `applyTransforms`, `minifyTransforms` and `roundPaths` under a matrix.

## Compared with SVGO

`bun run optimize:compare` writes every corpus file as it is, after the passes that draw the same, after all passes, and after SVGO 4 with its default preset. The results, and where SVGO is ahead, are in [Compared with SVGO](../website/src/content/docs/benchmarks.md#compared-with-svgo).

## Deferred

- **Tree changes.** Collapsing `<g>` elements needs rules for filters, masks and the attributes a group passes on; it would save at most 0.3% of the corpus, and editors show groups as layers.
- **Shapes and merging.** Writing `<rect>`, `<circle>` and the other shapes as `<path>` and merging paths with the same attributes save bytes too, but change the elements a page may style or script.

## Module

Passes on values live in the module of the value: `roundPath` and `minifyPath` in `paths`, next to `parsePath` and `stringifyPath`, and `minifyTransform` in `transforms`. `minifyColor` and `minifyColors` live in `colors`, since rewriting a color where it is written needs the color scanner that `replaceColor` uses. The other document passes and `getPathPrecision` live in the `optimize` folder, which uses `ast`, `attributes`, `colors`, `paths`, `transforms`, `geometry`, `references` and `layout`, and which nothing else uses ([Module structure](ARCHITECTURE.md#module-structure)).
