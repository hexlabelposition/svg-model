---
title: Paths and shapes
description: Read, change, measure and convert path data, and turn shapes into paths.
sidebar:
  order: 5
---

## Read and write

`parsePath` reads the `d` attribute into one plain object per command, and `stringifyPath` writes it back in a readable form:

```ts
import * as som from "svg-model";
// or: import { parsePath, stringifyPath } from "svg-model";

const path = som.parsePath("M10,20l5-5 10 0Z")!;
path;
// [
//   { type: "M", x: 10, y: 20 },
//   { type: "l", x: 5, y: -5 },
//   { type: "l", x: 10, y: 0 },
//   { type: "Z" },
// ]

som.stringifyPath(path); // "M10 20 l5 -5 l10 0 Z"

som.parsePath("M10 20 L"); // undefined: invalid path data
```

The `!` in the examples tells TypeScript that the path data is valid. For data you do not control, check for `undefined`. Browsers draw what comes before an error; `parsePath` gives nothing, so that the rest is not lost when you write the path back.

Each set of arguments is a command of its own, so `M0 0 10 10` reads as `M0 0` and `L10 10`. An empty text is an empty path, `[]`. The fields are:

| Command     | Fields                                                |
| ----------- | ----------------------------------------------------- |
| `M` `L` `T` | `x`, `y`                                              |
| `H`         | `x`                                                   |
| `V`         | `y`                                                   |
| `C`         | `x1`, `y1`, `x2`, `y2`, `x`, `y`                      |
| `S`         | `x2`, `y2`, `x`, `y`                                  |
| `Q`         | `x1`, `y1`, `x`, `y`                                  |
| `A`         | `rx`, `ry`, `rotation`, `largeArc`, `sweep`, `x`, `y` |
| `Z`         | None                                                  |

Lowercase commands have the same fields, relative to the current point.

Numbers are never rounded: a path that is read and written has exactly the numbers it had. To round, call `roundPath`, described in [Optimization](../optimization/#paths).

To write a path in as few characters as possible, use `minifyPath`, described in [Optimization](../optimization/#paths).

## Normalize

`normalizePath` rewrites a path with absolute, full commands, which is easier to work with. Relative coordinates are summed as decimals, so `0.1 + 0.2` is `0.3`:

```ts
import * as som from "svg-model";
// or: import { normalizePath } from "svg-model";

som.stringifyPath(som.normalizePath(path)); // "M10 20 L15 15 L25 15 Z"
som.stringifyPath(som.normalizePath(som.parsePath("M0.1 0 l0.2 0 h0.4")!));
// "M0.1 0 L0.3 0 L0.7 0"
```

The result has only `M`, `L`, `C`, `Q`, `A` and `Z`. Arcs stay arcs. The functions below that return a path return it in this form.

## Split and reverse

`splitPathIntoSubpaths` gives each subpath as a path of its own, and `reversePath` draws a path from its end to its start:

```ts
import * as som from "svg-model";
// or: import { reversePath, splitPathIntoSubpaths } from "svg-model";

som
  .splitPathIntoSubpaths(som.parsePath("M0 0 h4 v4 z m1 1 h2")!)
  .map(som.stringifyPath);
// ["M0 0 L4 0 L4 4 Z", "M1 1 L3 1"]

som.stringifyPath(som.reversePath(som.parsePath("M0 0 h4 q2 0 2 2")!));
// "M6 2 Q6 0 4 0 L0 0"
```

`isClosedPath` tells whether every part of a path ends with `Z`:

```ts
import * as som from "svg-model";
// or: import { isClosedPath } from "svg-model";

som.isClosedPath(som.parsePath("M0 0 h4 v4 z")!); // true
som.isClosedPath(som.parsePath("M0 0 h4 v4 L0 0")!); // false: only comes back
```

Only the commands count, not the area: `M0 0 Z` is closed, and a path that draws nothing, such as `M0 0`, is not.

- **Holes.** A subpath that is a hole is filled when it becomes a path of its own. `splitPathIntoSubpaths` does not keep outlines and their holes together.
- **Closed subpaths** stay closed when reversed, and start at the same point.
- **The order of subpaths** is reversed too. To keep it, use `splitPathIntoSubpaths(path).flatMap(reversePath)`.
- **Fill and markers.** Reversing the whole path does not change its fill, but reversing some subpaths may, with `fill-rule="nonzero"`. `marker-start` and `marker-end` change places.

## Measure

Bounds and length include curves and arcs, as `getBBox()` and `getTotalLength()` measure them in browsers, but without a browser:

```ts
import * as som from "svg-model";
// or: import { getPathBounds, getPathLength, getPathPointAtLength } from "svg-model";

som.getPathBounds(som.parsePath("M0 0 C0 -10 10 -10 10 0")!);
// { x: 0, y: -7.5, width: 10, height: 7.5 }

som.getPathLength(som.parsePath("M0 0 L3 4 Z")!); // 10

// The point 15 units along, and the direction there in degrees:
som.getPathPointAtLength(som.parsePath("M0 0 H10 V10")!, 15); // { x: 10, y: 5, angle: 90 }
```

- **Only the path.** The stroke, markers and `transform` are not counted. For these, see [Layout](../layout/).
- **Place an object** along the path with `translate(x y) rotate(angle)`.
- **A distance outside the path** gives its start or its end.
- **An empty path** has the length 0, and `undefined` for its bounds and points.
- **Browsers differ a little:** they measure arcs up to about 0.04% longer, since they draw them as curves.

For many points on one path, measure it once:

```ts
import * as som from "svg-model";
// or: import { measurePath } from "svg-model";

const measure = som.measurePath(som.parsePath("M0 0 H10 V10")!);
measure.length; // 20
measure.getPointAtLength(5); // { x: 5, y: 0, angle: 0 }
```

The measure does not follow later changes of the path.

`measurePathSegments` gives the length of each segment, and the distances along the path at which it starts and ends:

```ts
import * as som from "svg-model";
// or: import { measurePathSegments } from "svg-model";

const segments = som.measurePathSegments(som.parsePath("M0 0 H3 V4 Z")!);
segments.map(({ length }) => length); // [0, 3, 4, 5]
segments[2];
// { segment: { type: "L", x: 3, y: 4 }, start: 3, end: 7, length: 4 }

// The segment 5 units along:
segments.findIndex(({ end }) => end >= 5); // 2
```

- **One item for each segment** of the path, in the same order, with the segment as `normalizePath` writes it.
- **`M` has the length 0,** and `Z` that of the line back to the start of the subpath.

## Convert to cubic curves

`pathToCubics` draws a path with cubic curves only, for morphing, a canvas or a font. Arcs are approximated to within 0.03% of the radius:

```ts
import * as som from "svg-model";
// or: import { pathToCubics } from "svg-model";

som.stringifyPath(som.pathToCubics(som.parsePath("M0 0 h3 q3 0 3 3 z")!));
// "M0 0 C1 0 2 0 3 0 C5 0 6 1 6 3 Z"
```

Morphing also needs the same number of curves in both paths and matching starting points, which `pathToCubics` does not add.

## Shapes

`shapeToPath` converts a `<rect>`, `<circle>` or another basic shape to the path that draws it, so it can be measured and transformed too:

```ts
import * as som from "svg-model";
// or: import { shapeToPath } from "svg-model";

const rect = som.createElement("rect", { width: 10, height: 6 });
som.stringifyPath(som.shapeToPath(rect)!); // "M0 0 L10 0 L10 6 L0 6 Z"

const circle = som.createElement("circle", { cx: 5, cy: 5, r: 3 });
som.getPathBounds(som.shapeToPath(circle)!); // { x: 2, y: 2, width: 6, height: 6 }

const relative = som.createElement("rect", { width: "50%", height: 6 });
som.shapeToPath(relative); // undefined: depends on the viewport
```

It takes `<rect>`, `<circle>`, `<ellipse>`, `<line>`, `<polyline>`, `<polygon>` and `<path>`, and reads sizes in `style` too. The result is one of three:

- **A path,** which starts where SVG says the outline of the shape starts, so dashes stay in place.
- **`[]`** when the shape draws nothing, as with a `width` of 0.
- **`undefined`** for any other element, an invalid value, or one that depends on the viewport or font, such as `50%` or `2em`.

A `<style>` sheet, the `transform` and the stroke are not taken into account.

`isShape` checks whether a node is one of these elements, by its name without a prefix, and works with `findAll`:

```ts
import * as som from "svg-model";
// or: import { findAll, isShape } from "svg-model";

const drawing = som.parse("<svg><g><rect/><path/></g><text>a</text></svg>");
som.findAll(drawing, som.isShape).map((shape) => shape.name); // ["rect", "path"]
```

`shapeToPath` leaves the element alone. To turn the element itself into a `<path>`, use `replaceShapeWithPath`:

```ts
import * as som from "svg-model";
// or: import { replaceShapeWithPath } from "svg-model";

const box = som.createElement("rect", { width: 10, height: 6, fill: "red" });
som.replaceShapeWithPath(box); // true
som.stringify(box); // <path fill="red" d="M0 0 L10 0 L10 6 L0 6 Z"/>
```

It returns `false` and changes nothing when the element is not a shape, when its outline is not known, as with `50%`, or when an `<animate>` or `<set>` inside of it changes the outline. A rule in a `<style>` that selects the old name, such as `rect { … }`, no longer applies to the element.

`canReplaceShapeWithPath` tells the result without changing the element, for example to disable a button in an editor. For a `<path>` both return `true`, whatever its `d` is:

```ts
import * as som from "svg-model";
// or: import { canReplaceShapeWithPath } from "svg-model";

som.canReplaceShapeWithPath(som.createElement("circle", { r: 8 })); // true
som.canReplaceShapeWithPath(som.createElement("circle", { r: "50%" })); // false
```

For the bounds of an element where it is drawn, with every `transform` above it, see [Layout](../layout/).
