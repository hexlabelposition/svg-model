---
title: Paths and shapes
description: Read, change, measure and convert path data, and turn shapes into paths.
sidebar:
  order: 5
---

## Read and write

`parsePath` reads the `d` attribute into one plain object per command, and `stringifyPath` writes it back in a readable form:

```ts
import { parsePath, stringifyPath } from "svg-model";

const path = parsePath("M10,20l5-5 10 0Z")!;
path;
// [
//   { type: "M", x: 10, y: 20 },
//   { type: "l", x: 5, y: -5 },
//   { type: "l", x: 10, y: 0 },
//   { type: "Z" },
// ]

stringifyPath(path); // "M10 20 l5 -5 l10 0 Z"

parsePath("M10 20 L"); // undefined: invalid path data
```

The `!` in the examples tells TypeScript that the path data is valid. For data you do not control, check for `undefined`.

To write a path in as few characters as possible, use `minifyPath`, described in [Optimization](../optimization/#paths).

## Normalize

`normalizePath` rewrites a path with absolute, full commands, which is easier to work with. Relative coordinates are summed as decimals, so `0.1 + 0.2` is `0.3`:

```ts
import { normalizePath } from "svg-model";

stringifyPath(normalizePath(path)); // "M10 20 L15 15 L25 15 Z"
stringifyPath(normalizePath(parsePath("M0.1 0 l0.2 0 h0.4")!));
// "M0.1 0 L0.3 0 L0.7 0"
```

## Split and reverse

`splitPath` gives each subpath as a path of its own, and `reversePath` draws a path from its end to its start:

```ts
import { reversePath, splitPath } from "svg-model";

splitPath(parsePath("M0 0 h4 v4 z m1 1 h2")!).map(stringifyPath);
// ["M0 0 L4 0 L4 4 Z", "M1 1 L3 1"]

stringifyPath(reversePath(parsePath("M0 0 h4 q2 0 2 2")!));
// "M6 2 Q6 0 4 0 L0 0"
```

## Measure

Bounds and length include curves and arcs, as `getBBox()` and `getTotalLength()` measure them in browsers, but without a browser:

```ts
import { getPathBounds, getPathLength, getPointAtLength } from "svg-model";

getPathBounds(parsePath("M0 0 C0 -10 10 -10 10 0")!);
// { x: 0, y: -7.5, width: 10, height: 7.5 }

getPathLength(parsePath("M0 0 L3 4 Z")!); // 10

// The point 15 units along, and the direction there in degrees:
getPointAtLength(parsePath("M0 0 H10 V10")!, 15); // { x: 10, y: 5, angle: 90 }
```

For many points on one path, measure it once:

```ts
import { measurePath } from "svg-model";

const measure = measurePath(parsePath("M0 0 H10 V10")!);
measure.length; // 20
measure.getPointAtLength(5); // { x: 5, y: 0, angle: 0 }
```

## Convert to cubic curves

`pathToCubics` draws a path with cubic curves only, for morphing, a canvas or a font. Arcs are approximated to within 0.03% of the radius:

```ts
import { pathToCubics } from "svg-model";

stringifyPath(pathToCubics(parsePath("M0 0 h3 q3 0 3 3 z")!));
// "M0 0 C1 0 2 0 3 0 C5 0 6 1 6 3 Z"
```

## Shapes

`shapeToPath` converts a `<rect>`, `<circle>` or another basic shape to the path that draws it, so it can be measured and transformed too:

```ts
import { find, getRoot, isElement, parse, shapeToPath } from "svg-model";

const first = (source: string) => find(getRoot(parse(source)), isElement)!;

const rect = first('<svg><rect width="10" height="6"/></svg>');
stringifyPath(shapeToPath(rect)!); // "M0 0 L10 0 L10 6 L0 6 Z"

const circle = first('<svg><circle cx="5" cy="5" r="3"/></svg>');
getPathBounds(shapeToPath(circle)!); // { x: 2, y: 2, width: 6, height: 6 }

const relative = first('<svg><rect width="50%" height="6"/></svg>');
shapeToPath(relative); // undefined: depends on the viewport
```

For the bounds of an element where it is drawn, with every `transform` above it, see [Layout](../layout/).
