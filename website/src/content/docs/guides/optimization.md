---
title: Optimization
description: Make SVG files smaller without changing the picture, with the preset or pass by pass.
sidebar:
  order: 9
---

## The preset

`optimizeDocument` makes a document smaller and keeps its picture:

```ts
import { optimizeDocument, parse, stringify } from "svg-model";

const doc = parse(
  `<svg version="1.1" viewBox="0 0 24 24"><path fill="none" d="M0 0h24v24H0z"/>` +
    `<path fill="#ff0000" d="M 2,2 C 4.761,2 7,4.239 7,7 H 2 Z"/></svg>`,
);
optimizeDocument(doc);
stringify(doc);
// <svg viewBox="0 0 24 24"><path fill="red" d="m2 2a5 5 0 015 5H2z"/></svg>
```

Outlines move by at most about 2 × 10⁻⁴ of the larger side of the drawing: 0.2 px in one shown 1000 px wide. Run it on the original rather than on its own output, since rounding again may add to that.

The preset has no options. A minor version may add a pass that draws the same picture, so do not rely on the exact output.

## Passes in the preset

Behind the preset is a set of passes, each its own function. They keep the picture, and run in this order:

| Pass                         | What it does                                                           |
| ---------------------------- | ---------------------------------------------------------------------- |
| `removeComments`             | Removes comments, except those that start with `!`                     |
| `removeInvisibleElements`    | Removes what draws nothing: empty squares, hidden layers, empty groups |
| `removeRedundantAttributes`  | Removes attributes and `style` declarations that change nothing        |
| `minifyColors`               | Writes colors in their shortest form                                   |
| `applyTransforms`            | Applies `transform` to path data where that is shorter                 |
| `roundPaths`                 | Rounds paths, by the size of the drawing                               |
| `simplifyPaths`              | Writes curves as arcs, quadratic curves or lines where they match      |
| `minifyPaths`                | Writes path data in as few characters as possible                      |
| `minifyTransforms`           | Writes transforms in their shortest form                               |
| `removeUnusedNamespaces`     | Removes namespace declarations that nothing uses                       |
| `removeFormattingWhitespace` | Removes line breaks and indentation                                    |

For another set, call the ones you need, and only they get into your bundle:

```ts
import { minifyColors, minifyPaths, removeComments } from "svg-model";

const icon = parse(
  `<svg viewBox="0 0 24 24"><!-- Generator: editor -->` +
    `<path fill="#FF0000" d="M 10 20 L 10 30 L 15.5 30 Z"/></svg>`,
);
removeComments(icon);
minifyColors(icon);
minifyPaths(icon);
stringify(icon);
// <svg viewBox="0 0 24 24"><path fill="red" d="m10 20v10h5.5z"/></svg>
```

## Passes to call yourself

These keep the picture too, but remove what a page, an editor or a reader of the file may need, so the preset does not run them. Call them before it:

| Pass               | What it removes                                                     |
| ------------------ | ------------------------------------------------------------------- |
| `removeMetadata`   | `<metadata>`, where editors write the license and author            |
| `removeEditorData` | What Inkscape, Illustrator, Sketch and Affinity keep for themselves |
| `removeUnusedIds`  | Ids that nothing in the document refers to                          |

```ts
import { removeUnusedIds } from "svg-model";

const drawing = parse('<svg><path id="path12" d="M0 0h9v9"/></svg>');
removeUnusedIds(drawing);
optimizeDocument(drawing);
stringify(drawing);
// <svg><path d="M0 0h9v9"/></svg>
```

## Paths

The functions for one path take the precision from you, as rounding is never implicit:

```ts
import { minifyPath, parsePath, roundPath, simplifyPath } from "svg-model";

const path = parsePath("M10.0042 20.0018 L10.0042 30.5 L20 30.5 Z")!;
minifyPath(roundPath(path, 2)); // "m10 20v10.5h10z"

// Curves within 0.01 of an arc become arcs:
const curve = parsePath("M0 0 C2.761 0 5 2.239 5 5")!;
minifyPath(simplifyPath(curve, 0.01)); // "m0 0a5 5 0 015 5"
```

`getPathPrecision` gives the decimal places that suit a drawing, as `roundPaths` uses them:

```ts
import { getPathPrecision, getTransformMatrix } from "svg-model";

const viewBox = { x: 0, y: 0, width: 24, height: 24 };
getPathPrecision(viewBox, getTransformMatrix([])); // 3
```

## How it compares

Sizes compared with SVGO on icon sets and editor files are in [Benchmarks](https://github.com/hexlabelposition/svg-model/blob/main/docs/BENCHMARKS.md#compared-with-svgo), and how each pass decides what is safe is in [Optimization passes](https://github.com/hexlabelposition/svg-model/blob/main/docs/OPTIMIZE.md).
