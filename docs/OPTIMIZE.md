# Optimization

Why the optimization passes are the way they are: what counts as safe, how precision is chosen, and what was rejected. What the passes do is in the guide [Optimization](../website/src/content/docs/guides/optimization.md), and exactly what each one leaves alone is in its TSDoc. The rules every module follows are in [ARCHITECTURE](ARCHITECTURE.md).

## Separate functions

Each pass is its own exported function; there is no `optimize(document, options)` with a plugin list.

- **Tree-shaking.** A bundle gets only the passes it imports ([Public API](ARCHITECTURE.md#public-api)). A single function with flags would pull in every pass.
- **No options.** Each function takes only its data. The number of decimal places of `roundPath` is data: there is no default it could fall back to.
- **Values and documents.** Passes on values return new ones and live in the module of the value, such as `minifyPath` in `paths`. Passes on documents mutate the tree and live in `optimize`, except `minifyColors`, which needs the color scanner of `colors`.

## The preset

`optimizeDocument` runs the safe passes. It is a function on top of them, so the passes stay separate.

- **The order.** `applyTransforms` comes before `roundPaths`, which rounds by the transforms that are left, and `simplifyPaths` after it, since rounding later would undo what it saves. The order of the first four made no difference on the corpus.
- **No options.** They would not make a bundle smaller, since it would hold every pass.
- **Context passes come first,** when they are called at all, so that the preset removes the groups and namespaces they leave empty or unused.
- **On the original.** A second run may change a path a little more. On the icon sets, nothing changes after the third run, and the sides of the drawings had moved by at most 1.6 × 10⁻⁴ of the larger side.
- **The exact output is not part of the API,** so a minor version may add a safe pass or make one better.

## What is safe

A pass is **safe** when the file, shown on its own, as in `<img>` or a CSS `background-image`, draws the same picture before and after it, except for the rounding the caller asked for. The stricter rule, that nothing changes in any context, would leave almost nothing to remove, because a page can style the inline SVG by class, script it, or link to its elements by `id`.

- **Context passes are separate.** Passes that are safe on their own but can break a page that uses the file are named for what they remove and say in their TSDoc what they can break. They will never be part of the preset.
- **When unsure, do nothing.** A pass that cannot tell whether a change is safe leaves the element alone rather than guess. Selectors are not matched ([Colors](MODULES.md#colors)), so a pass that depends on which styles apply skips what a `<style>` may set, and many passes change nothing in a document with a `<script>`.
- **A document rather than an element.** For an element passed in, what it inherits is not known, so some passes remove less, and references from outside it are not seen, so `removeUnusedIds` may remove an id that is used.
- **Checked by pixels.** `test/render.test.ts` draws the corpus and random documents before and after every pass, safe and context ones, in Chromium, Firefox and WebKit and compares the pixels.

## Precision

- **Decimal places, not significant digits.** Coordinates in one drawing share one scale, so the same absolute error is what matters everywhere in it; significant digits would keep `0.5` to a millionth and move `1000.5` by a unit.
- **No accumulated error.** `roundPath` rounds absolute positions and writes relative commands as their exact differences ([Paths](MODULES.md#paths)). Rounding relative numbers on their own would add up: a hundred `l0.004` rounded to two decimals move the end of the path by 0.4.
- **What is not rounded.** The rotation of an arc, since an error in degrees moves a point by the radius times that error, and radii where rounding would change the shape.
- **10⁻⁴ of the larger side of the drawing** is the most `getPathPrecision` lets a point move, through the matrix of the path. That is 3 places for a 24×24 icon, where 2 would move a reflected control point by up to 0.015, and at most 0.2 px in a drawing shown 2000 px wide. The caller still passes the result to `roundPath`, so rounding is never implicit.
- **Arcs may need more.** The ends of an arc stay within that distance, but its middle may not: the center of a half circle moves by about the square root of the error of its radius. With 3 places, 38 of the 3466 Simple Icons had an arc off by more than 1.5 times the tolerance, the worst by 35 times. So `roundPaths` compares points of every arc and gives the path more places where it needs them.

## Path data

- **The whole path, not segment by segment.** The choice of one segment changes the next one only through the letter it can leave out and through what it ends with. `minifyPath` keeps the shortest text for each of these states, so the result is the shortest these forms allow.
- **No number changes.** A relative form is used only where adding its numbers back gives exactly the same numbers, and `S` and `T` only where the implied control point is exactly the written one.
- **Relative on a tie.** The bytes are the same, but relative numbers repeat more, so gzip makes them shorter, by 0.3 to 1.2 percentage points on the corpora.
- **Not removed:** segments of zero length, which draw a dot with a round or square line cap, and a line back to the start before `Z`, which changes the line join there.

## Simplifying

- **Within the tolerance, in both directions.** No point of the new outline is farther from the old one, and none of the old one from the new one.
- **One segment for one.** Segments are not merged, and each ends where it did, so errors do not add up along the path.
- **The tolerance of a document** is that of `roundPaths`. After both, an outline is within about 2 × 10⁻⁴ of where it was: 0.4 px in a drawing shown 2000 px wide.
- **Not with strokes and markers.** The direction at the end of a short curve may change more than its place does, which turns a marker and the end of a wide stroke.

## Values in documents

- **Comments that start with `!`** stay, such as `<!--! license -->`, as in JavaScript and CSS minifiers.
- **Colors in SVG 1.1 notations only.** `#rgba`, `transparent` and `rebeccapurple` are CSS Color 3 and 4, which SVG 1.1 renderers do not read, so `minifyColor` never writes them. It leaves `lab()` and the like alone, since browsers keep more of them than a hex color can.
- **Where the matrix is unknown, nothing is rounded,** as in `<defs>`, a nested `<svg>`, or a path that a `<use>` may draw again at any scale.
- **`applyTransforms` only where it is shorter,** usually for a translation or a scale, rarely for a rotation, whose sines are long. A path is left alone when anything depends on its coordinates: a transform scales the stroke and places paint servers, markers, clips, masks and filters.
- **Linked gradients and patterns.** One with an `href` takes the transform of the element it links to when it has none of its own, so an identity there is written `scale(1)` rather than removed.
- **Texts are joined** where a removed comment or element stood between two, as `parse` would read the output, so it round-trips.

## Whitespace

- **One set of rules** in `src/shared/whitespace.ts` decides where `removeFormattingWhitespace` removes whitespace and where `stringify(node, { pretty: true })` adds it ([Serialization](ARCHITECTURE.md#serialization-stringify-module)), so the pass undoes pretty printing.
- **`:empty`** matches an element only without whitespace text, so an element whose only child is whitespace keeps it when a style sheet may use that selector.

## Invisible elements

- **The paint is that of [painted bounds](MODULES.md#painted-bounds),** so both agree on what is visible.
- **What may show stays:** transparent and animated elements, and shapes that a `<use>` may paint.
- **What acts without paint stays:** shapes with markers, a filter or `pointer-events`, those whose size counts for a clip path or a mask around them, the children of a `<switch>`, which would draw the next one, and what has a `<title>` or an ARIA attribute.

## Redundant attributes

- **By the computed value.** A property goes when its computed value stays the same without it, so an initial value stays where an ancestor sets another one.
- **Only known values.** A browser ignores a value that is not valid and uses another. So a value counts only when it is known to be valid, and most named colors, `var()` and lengths in other units than `px` stay.
- **What a `<use>` may draw** inherits from it too, so it keeps its inherited properties.
- **In a page,** an icon without its `fill="#000"` takes the `fill` around it. The file itself draws the same, so the pass is safe in the sense above.

## Context passes

`removeMetadata`, `removeEditorData` and `removeUnusedIds` remove data that draws nothing but that someone else may read: a page, a link to `file.svg#id`, or an editor that opens the file again.

- **Editors are recognized by the URI of their namespace,** whatever its prefix.
- **Some unused ids stay:** those of `<view>` and `<symbol>`, which are only there for links from outside, and those with anything but ASCII letters, digits, `_` and `-`, which editors rarely generate.
- **`removeUnusedNamespaces` is not a context pass:** a declaration nobody uses changes nothing anyone reads.

## Compared with SVGO

`bun run optimize:compare` compares the passes with SVGO 4 and its default preset. The results, and where SVGO is ahead, are in [Compared with SVGO](../website/src/content/docs/benchmarks.md#compared-with-svgo).

## Deferred

- **Tree changes.** Collapsing `<g>` elements needs rules for filters, masks and the attributes a group passes on; it would save at most 0.3% of the corpus, and editors show groups as layers.
- **Shapes and merging.** Writing `<rect>`, `<circle>` and the other shapes as `<path>` and merging paths with the same attributes save bytes too, but change the elements a page may style or script.
