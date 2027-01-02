---
title: Layout
description: Find where elements are in a drawing, get their bounds and fit the viewBox.
sidebar:
  order: 7
---

These functions tell where an element ends up in the drawing, without a browser. The examples use one document:

```ts
import * as som from "svg-model";

const doc = som.parse(
  '<svg viewBox="0 0 100 100"><g transform="translate(5 6)"><rect transform="scale(2)" width="10" height="10"/></g></svg>',
);
const svg = som.getRoot(doc);
const group = som.find(svg, som.isElement)!;
const rect = som.find(group, som.isElement)!;
```

## Matrix of an element

`getElementMatrix` returns the matrix from an element to the root, through every `transform` and nested `<svg>` on the way:

```ts
import * as som from "svg-model";
// or: import { getElementMatrix } from "svg-model";

som.getElementMatrix(svg, rect); // { a: 2, b: 0, c: 0, d: 2, e: 5, f: 6 }
```

The `transform` and `viewBox` of the root itself are not part of it, so the result does not depend on the size of the drawing on a page.

A `transform` in a `style` attribute counts too, and so do `translate`, `rotate`, `scale`, `transform-origin` and `transform-box: fill-box`, with absolute units such as `px`, `mm` and `deg`:

```ts
const turned = som.parse(
  '<svg><rect style="transform: translate(10px, 5px) rotate(90deg)"/></svg>',
);
som.getElementMatrix(
  som.getRoot(turned),
  som.find(som.getRoot(turned), som.isElement)!,
);
// { a: 0, b: 1, c: -1, d: 0, e: 10, f: 5 }
```

It is `undefined` when the document does not tell where the element is:

- it is in `<defs>`, `<symbol>`, `<clipPath>`, `<mask>`, `<pattern>` or `<marker>`, which are drawn elsewhere. For coordinates in a `<symbol>`, pass the symbol as the root;
- it is in a `<foreignObject>`, or its name has a prefix;
- a `<style>` sheet sets a `transform` or the like, on any element, since selectors are not matched;
- a `transform` is not valid, or needs the page: `em`, `calc()`, `var()`, 3D functions, or percentages without `transform-box: fill-box`;
- a nested `<svg>` on the way has a relative position, or a `viewBox` without an absolute size.

Animations and scripts are not taken into account.

## Bounds

`getElementBounds` returns the box of a shape, or of everything in a group, in the coordinates of the root:

```ts
import * as som from "svg-model";
// or: import { getElementBounds } from "svg-model";

som.getElementBounds(svg, rect); // { x: 5, y: 6, width: 20, height: 20 }
som.getElementBounds(svg, group); // { x: 5, y: 6, width: 20, height: 20 }
```

For the bounds in the coordinates of the element, as `getBBox()` gives them, pass it as the root too: `getElementBounds(rect, rect)`.

- **Only the geometry** counts by default, without strokes, markers and filters. What a clip path or a mask hides still counts, and so does what is transparent.
- **Rotated shapes** are measured themselves, not their rotated boxes, so the bounds are tight.
- **`<use>`** counts as the element it draws.
- **What draws nothing** has no bounds, such as an empty group or `display="none"`.

They are `undefined` when the matrix is, and also when something in the element has a size that cannot be told: a text, a relative length such as `50%`, an `<image>` without a size, a `<use>` of another file, or a `<style>` that sets `display`, `width` and the like.

### With strokes

`painted: true` counts strokes, with their joins and caps, and leaves out shapes that are not visible:

```ts
// The stroke is 1 unit wide, scaled by 2:
rect.attributes.stroke = "red";
som.getElementBounds(svg, rect, { painted: true });
// { x: 4, y: 5, width: 22, height: 22 }
```

Not visible are shapes without a fill and a stroke, and those with `visibility="hidden"`. Transparent ones count, since animations often show them. Dashes count as a solid line, and markers and filters are not included.

A `fill` or `stroke` is inherited only from inside the root you pass. The result is also `undefined` for a stroke with a relative width or `vector-effect="non-scaling-stroke"`.

### With text

The size of a text depends on the font, so a group with a text has no bounds, unless the page measures the text:

```ts no-run
// `nodes` is a Map from the elements to their nodes on the page:
som.getElementBounds(svg, group, {
  measureText: (text) => nodes.get(text)?.getBBox(),
});
```

Return the box in the coordinates of the text, without its `transform`, as `getBBox()` does. The bounds are not tight around the letters, and with `painted` the stroke of a text is an estimate. A text drawn by a `<use>` still has no bounds.

## Many elements

Each call searches the root for the element. For many elements, `getAllElementMatrices` and `getAllElementBounds` do all of them in one pass:

```ts
import * as som from "svg-model";
// or: import { getAllElementBounds } from "svg-model";

const bounds = som.getAllElementBounds(svg);
bounds.get(rect); // { x: 5, y: 6, width: 20, height: 20 }
```

An element without a matrix or bounds is not in the map. The map describes the document as it was, and does not follow later changes.

## Fit the viewBox

`fitViewBox` removes the empty space around a drawing, with its strokes counted:

```ts
import * as som from "svg-model";
// or: import { fitViewBox } from "svg-model";

const icon = som.parse(
  '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12"/></svg>',
);

som.fitViewBox(icon); // true
som.getRoot(icon).attributes.viewBox; // "4 6 16 12"
```

`padding` leaves some space on each side, in the units of the `viewBox`, and may go past its old edge:

```ts
const padded = som.parse(
  '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12"/></svg>',
);

som.fitViewBox(padded, { padding: 1 }); // true
som.getRoot(padded).attributes.viewBox; // "3 5 18 14"
```

- **`width` and `height` stay,** so an icon keeps its size on the page and its drawing gets larger.
- **What was cut off stays hidden.** Where the drawing goes over the edge of the old `viewBox`, some empty space may be left, so that a page does not show the hidden part.
- **Without a `viewBox`,** the document gets one around the whole drawing.

It returns `false` and changes nothing when that might spoil the drawing:

- there is a text, or something else without known bounds, or nothing visible at all;
- there are markers, filters, animations or a `<script>`;
- a length is relative to the `viewBox`, such as `50%`;
- `preserveAspectRatio` is `none` or `slice`.

## Let the page set the size

`removeRootDimensions` removes `width` and `height` from the root, for icons that take their size from the page. A document without a `viewBox` gets one of the old size, so that it scales:

```ts
import * as som from "svg-model";
// or: import { removeRootDimensions } from "svg-model";

const fixed = som.parse(
  '<svg width="24" height="24"><path d="M4 4h16v16z"/></svg>',
);

som.removeRootDimensions(fixed); // true
som.stringify(fixed);
// <svg viewBox="0 0 24 24"><path d="M4 4h16v16z"/></svg>
```

- **The empty space stays,** unlike with `fitViewBox`, so icons of one set stay aligned.
- **Set a size on the page,** such as `width: 1em` in CSS. Without one, an SVG takes all the width it gets.
- **The proportions** become those of the `viewBox`, if the old size had others.

It returns `false` and changes nothing when the result might look different:

- there is no `viewBox`, and the size is missing or relative, such as `100%`;
- the `viewBox` is not valid, or its width or height is 0;
- `preserveAspectRatio` is `none` or `slice`;
- a `<style>` sets a `width` or `height` on any element, or loads another style sheet.
