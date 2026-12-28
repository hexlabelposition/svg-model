---
title: Layout
description: Find where elements are in a drawing, get their bounds and fit the viewBox.
sidebar:
  order: 7
---

These functions tell where an element ends up in the drawing, without a browser. The examples use one document:

```ts
import { find, getRoot, isElement, parse } from "svg-model";

const doc = parse(
  '<svg viewBox="0 0 100 100"><g transform="translate(5 6)"><rect transform="scale(2)" width="10" height="10"/></g></svg>',
);
const svg = getRoot(doc);
const group = find(svg, isElement)!;
const rect = find(group, isElement)!;
```

## Matrix of an element

`getElementMatrix` returns the matrix from an element to the root, through every `transform` and nested `<svg>` on the way:

```ts
import { getElementMatrix } from "svg-model";

getElementMatrix(svg, rect); // { a: 2, b: 0, c: 0, d: 2, e: 5, f: 6 }
```

It is `undefined` when the document does not tell, as for an element in `<defs>` or one that a `<style>` moves.

## Bounds

`getElementBounds` returns the box of a shape, or of everything in a group, in the coordinates of the root:

```ts
import { getElementBounds } from "svg-model";

getElementBounds(svg, rect); // { x: 5, y: 6, width: 20, height: 20 }
getElementBounds(svg, group); // { x: 5, y: 6, width: 20, height: 20 }
```

These are the bounds of the geometry, as `getBBox()` gives them. `painted: true` counts strokes, and leaves out shapes that are not visible:

```ts
// The stroke is 1 unit wide, scaled by 2:
rect.attributes.stroke = "red";
getElementBounds(svg, rect, { painted: true });
// { x: 4, y: 5, width: 22, height: 22 }
```

The size of a text depends on the font, so a group with a text has no bounds, unless the page measures the text:

```ts no-run
// `nodes` is a Map from the elements to their nodes on the page:
getElementBounds(svg, group, {
  measureText: (text) => nodes.get(text)?.getBBox(),
});
```

## Many elements

Each call searches the root for the element. For many elements, `getElementMatrices` and `getElementBoundsMap` do all of them in one pass:

```ts
import { getElementBoundsMap } from "svg-model";

const bounds = getElementBoundsMap(svg);
bounds.get(rect); // { x: 5, y: 6, width: 20, height: 20 }
```

The map describes the document as it was, and does not follow later changes.

## Fit the viewBox

`fitViewBox` removes the empty space around a drawing, with its strokes counted:

```ts
import { fitViewBox } from "svg-model";

const icon = parse(
  '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12"/></svg>',
);

fitViewBox(icon); // true
getRoot(icon).attributes.viewBox; // "4 6 16 12"
```

`padding` leaves some space on each side. The `viewBox` only gets smaller, never larger than it was, so pass the padding on the first call:

```ts
const padded = parse(
  '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12"/></svg>',
);

fitViewBox(padded, { padding: 1 }); // true
getRoot(padded).attributes.viewBox; // "3 5 18 14"
```

It returns `false` and changes nothing when that might spoil the drawing, as with a text, a filter or an animation.
