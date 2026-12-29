---
title: Optimization
description: Make SVG files smaller without changing the picture, with the preset or pass by pass.
sidebar:
  order: 9
---

## The preset

`optimizeDocument` makes a document smaller and keeps its picture:

```ts
import * as som from "svg-model";
// or: import { optimizeDocument } from "svg-model";

const doc = som.parse(
  `<svg version="1.1" viewBox="0 0 24 24"><path fill="none" d="M0 0h24v24H0z"/>` +
    `<path fill="#ff0000" d="M 2,2 C 4.761,2 7,4.239 7,7 H 2 Z"/></svg>`,
);
som.optimizeDocument(doc);
som.stringify(doc);
// <svg viewBox="0 0 24 24"><path fill="red" d="m2 2a5 5 0 015 5H2z"/></svg>
```

When all you have is a string, `optimizeSvgString` parses, optimizes and writes it in one call:

```ts
import * as som from "svg-model";
// or: import { optimizeSvgString } from "svg-model";

som.optimizeSvgString(
  '<svg><!-- icon --><path fill="#ff0000" d="M 0 0 L 9 0 L 9 9 Z"/></svg>',
);
// <svg><path fill="red" d="m0 0h9v9z"/></svg>
```

Like `parse`, it throws an `SvgParseError` when the markup is not well-formed. To edit the document too, or to run other passes, call the functions one by one, as above.

Outlines move by at most about 2 × 10⁻⁴ of the larger side of the drawing: 0.2 px in one shown 1000 px wide. Run it on the original rather than on its own output, since rounding again may add to that.

A document without a `viewBox`, or a `width` and `height`, is not rounded, since its size is not known.

The preset has no options. A minor version may add a pass that draws the same picture, so do not rely on the exact output.

## Passes in the preset

Behind the preset is a set of passes, each its own function. They keep the picture, and run in this order:

| Pass                         | What it does                                                           |
| ---------------------------- | ---------------------------------------------------------------------- |
| `removeComments`             | Removes comments, except those that start with `!`                     |
| `removeInvisibleElements`    | Removes what draws nothing: empty squares, hidden layers, empty groups |
| `removeRedundantAttributes`  | Removes attributes and `style` declarations that change nothing        |
| `minifyAllColors`            | Writes colors in their shortest form                                   |
| `applyTransformsToPaths`     | Applies `transform` to path data where that is shorter                 |
| `roundAllPaths`              | Rounds paths, by the size of the drawing                               |
| `simplifyAllPaths`           | Writes curves as arcs, quadratic curves or lines where they match      |
| `minifyAllPaths`             | Writes path data in as few characters as possible                      |
| `minifyAllTransforms`        | Writes transforms in their shortest form                               |
| `removeUnusedNamespaces`     | Removes namespace declarations that nothing uses                       |
| `removeFormattingWhitespace` | Removes line breaks and indentation                                    |

For another set, call the ones you need, and only they get into your bundle:

```ts
import * as som from "svg-model";
// or: import { minifyAllColors, minifyAllPaths, removeComments } from "svg-model";

const icon = som.parse(
  `<svg viewBox="0 0 24 24"><!-- Generator: editor -->` +
    `<path fill="#FF0000" d="M 10 20 L 10 30 L 15.5 30 Z"/></svg>`,
);
som.removeComments(icon);
som.minifyAllColors(icon);
som.minifyAllPaths(icon);
som.stringify(icon);
// <svg viewBox="0 0 24 24"><path fill="red" d="m10 20v10h5.5z"/></svg>
```

### What stays

A pass leaves alone what it cannot be sure about. With a `<script>`, an event handler such as `onclick`, or a style sheet that is imported or linked, many of them change nothing, since it may read or change any element.

- **`removeInvisibleElements`** keeps transparent elements, which animations often show, and anything that something refers to. It also keeps shapes with a `<title>` or an ARIA attribute.
- **`removeRedundantAttributes`** keeps every property that a `<style>` mentions or an animation sets.
- **`minifyAllColors`** keeps transparent colors and `lab()`, `lch()`, `oklab()` and `oklch()`, which have no form that every SVG 1.1 renderer reads.
- **`applyTransformsToPaths`** keeps the `transform` of a path with a stroke, markers, a gradient or a clip path, since these would change.
- **`roundAllPaths`** and **`simplifyAllPaths`** keep paths whose scale is not known, such as those in `<defs>`, `<symbol>` or a nested `<svg>`. `simplifyAllPaths` also keeps paths with a stroke or markers.
- **`removeFormattingWhitespace`** keeps the spaces in `<text>`, `<title>`, `<desc>`, `<style>` and `<foreignObject>`, and under `xml:space="preserve"`.

Pass the whole document. For a single element, a pass does not know what it inherits or what refers to it, and does less.

### In a page

The picture stays the same for a file shown on its own, as in `<img>` or a CSS background. For an SVG written in the HTML of a page, check two things:

- **Inherited colors.** `fill="#000"` is the default, so it is removed. The icon then takes the `fill` of the page around it.
- **Hidden elements.** A script of the page no longer finds an element with `display="none"` by its class. If the page shows such elements, leave out `removeInvisibleElements`.

## Passes to call yourself

These keep the picture too, but remove what a page, an editor or a reader of the file may need, so the preset does not run them. Call them before it:

| Pass               | What it removes                                                     |
| ------------------ | ------------------------------------------------------------------- |
| `removeMetadata`   | `<metadata>`, where editors write the license and author            |
| `removeEditorData` | What Inkscape, Illustrator, Sketch and Affinity keep for themselves |
| `removeUnusedIds`  | Ids that nothing in the document refers to                          |

```ts
import * as som from "svg-model";
// or: import { removeUnusedIds } from "svg-model";

const drawing = som.parse('<svg><path id="path12" d="M0 0h9v9"/></svg>');
som.removeUnusedIds(drawing);
som.optimizeDocument(drawing);
som.stringify(drawing);
// <svg><path d="M0 0h9v9"/></svg>
```

`removeUnusedIds` keeps the ids of `<symbol>` and `<view>`, which are there for links from outside, and every id in a document with a `<script>`. It removes only ids that start with a letter or `_` and go on with letters, digits, `_` and `-`: `path12` may go, `123` stays. `removeMetadata` keeps `<title>` and `<desc>`, which screen readers use. After `removeEditorData`, the editor that made the file no longer finds its layers and guides.

## Paths

The functions for one path take the precision from you, as rounding is never implicit:

```ts
import * as som from "svg-model";
// or: import { minifyPath, roundPath, simplifyPath } from "svg-model";

const path = som.parsePath("M10.0042 20.0018 L10.0042 30.5 L20 30.5 Z")!;
som.minifyPath(som.roundPath(path, 2)); // "m10 20v10.5h10z"

// Curves within 0.01 of an arc become arcs:
const curve = som.parsePath("M0 0 C2.761 0 5 2.239 5 5")!;
som.minifyPath(som.simplifyPath(curve, 0.01)); // "m0 0a5 5 0 015 5"
```

- **`roundPath`** rounds positions, so errors do not add up along a path of relative commands. The radius of an arc is kept where rounding would change its shape.
- **`simplifyPath`** replaces segments one for one and does not merge them. Call it after rounding, and once: each call may move the outline by the tolerance again.
- **`minifyPath`** changes no number, only how the path is written.

`getPathDecimalPlaces` gives the decimal places that suit a drawing, as `roundAllPaths` uses them, or `undefined` when a path should not be rounded, such as one that `scale(0)` hides:

```ts
import * as som from "svg-model";
// or: import { getPathDecimalPlaces } from "svg-model";

const viewBox = { x: 0, y: 0, width: 24, height: 24 };
som.getPathDecimalPlaces(viewBox, som.getTransformMatrix([])); // 3
```

The second argument is the matrix from the path to the root, since a path in `scale(10)` needs more places. `getElementMatrix`, described in [Layout](../layout/#matrix-of-an-element), gives it.

## How it compares

Sizes compared with SVGO on icon sets and editor files are in [Benchmarks](../../benchmarks/#compared-with-svgo), and the reasons behind the passes are in [Optimization passes](https://github.com/hexlabelposition/svg-model/blob/main/ARCHITECTURE.md#optimization).
