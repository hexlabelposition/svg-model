---
title: Transforms
description: Read transform lists, combine them into matrices and apply them to paths and points.
sidebar:
  order: 6
---

## Read and write

`parseTransform` reads a `transform` attribute in the syntax browsers apply there, and `stringifyTransform` writes the list back:

```ts
import * as som from "svg-model";
// or: import { parseTransform, stringifyTransform } from "svg-model";

const list = som.parseTransform("translate(10,20) rotate(90)")!;
list;
// [{ type: "translate", x: 10, y: 20 }, { type: "rotate", angle: 90 }]

som.stringifyTransform(list); // "translate(10 20) rotate(90)"

som.parseTransform("rotate(45deg)"); // undefined: units work only in CSS
```

| Function                               | Fields                       |
| -------------------------------------- | ---------------------------- |
| `matrix(a b c d e f)`                  | `a`, `b`, `c`, `d`, `e`, `f` |
| `translate(x)`, `translate(x y)`       | `x`, `y`                     |
| `scale(x)`, `scale(x y)`               | `x`, `y`                     |
| `rotate(angle)`, `rotate(angle cx cy)` | `angle`, `cx`, `cy`          |
| `skewX(angle)`, `skewY(angle)`         | `angle`                      |

Arguments that are left out are left out of the result too. The syntax of the CSS property, such as `translateX(10px)` or `none`, is not read, and browsers ignore it in the attribute as well. An invalid list is `undefined` as a whole, and an empty one is `[]`.

`minifyTransform` writes a list as short as possible, with the same matrix:

```ts
import * as som from "svg-model";
// or: import { minifyTransform } from "svg-model";

som.minifyTransform(som.parseTransform("matrix(1, 0, 0, 1, 10, 20)")!);
// "translate(10 20)"
```

## Matrices

`getTransformMatrix` combines a list into one matrix, with the fields of a `DOMMatrix`:

```ts
import * as som from "svg-model";
// or: import { getTransformMatrix } from "svg-model";

const matrix = som.getTransformMatrix(list);
matrix; // { a: 0, b: 1, c: -1, d: 0, e: 10, f: 20 }

som.stringifyTransform([{ type: "matrix", ...matrix }]); // "matrix(0 1 -1 0 10 20)"
```

The last function in a list applies first: `translate(10 20) rotate(90)` rotates, then moves. Right angles are exact, without noise such as `6e-17`. For the identity, call `getTransformMatrix([])`, and `isIdentityMatrix` tells whether a matrix is one. It compares exactly, so a matrix that is off by a rounding error is not.

`multiplyMatrices(m, n)` applies `n` first and then `m`, `invertMatrix` undoes a matrix, and `transformPoint` maps a point:

```ts
import * as som from "svg-model";
// or: import { invertMatrix, multiplyMatrices, transformPoint } from "svg-model";

const translate = { a: 1, b: 0, c: 0, d: 1, e: 10, f: 0 };
const scale = { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 };

const both = som.multiplyMatrices(translate, scale); // scales, then moves
som.transformPoint(both, { x: 1, y: 1 }); // { x: 12, y: 2 }
som.transformPoint(som.invertMatrix(both)!, { x: 12, y: 2 }); // { x: 1, y: 1 }
```

`invertMatrix` returns `undefined` for a matrix without an inverse, such as that of `scale(0)`, or whose inverse has numbers too large to write. `canInvertMatrix` tells whether it has one.

## Transform an element

`transformElement` moves, scales or turns an element, by adding a transform to the one it has:

```ts
import * as som from "svg-model";
// or: import { transformElement } from "svg-model";

const box = som.createElement("rect", { width: 5, transform: "scale(2)" });

som.transformElement(box, "translate(10 0)"); // true
box.attributes.transform; // "translate(10 0) scale(2)"

som.transformElement(box, "translate(-4 3)"); // true
box.attributes.transform; // "translate(6 3) scale(2)"
```

The new transform is in the coordinates around the element and comes after its own, so `translate(10 0)` moves it by 10 to the right, also when it is scaled or turned already. It can be a matrix too. The attribute does not grow with each call: two translations, scales or rotations in a row become one, and a list of more than three functions becomes a `matrix(…)`.

It returns `false` and changes nothing when the attribute would not do that: on an element that does not take it, such as `<svg>`, `<tspan>` or a gradient, when the present `transform` does not parse, and with a `transform-origin`, or a `transform`, `rotate` or the like in `style`. A new transform that is not valid throws a `TypeError`.

## Transform a path

`transformPath` draws path data through a matrix, arcs included:

```ts
import * as som from "svg-model";
// or: import { transformPath } from "svg-model";

const path = som.parsePath("M0 0 h10 a5 5 0 0 1 0 10")!;
som.stringifyPath(som.transformPath(path, matrix));
// "M10 20 L10 30 A5 5 0 0 1 0 30"
```

The result is [normalized](../paths/#normalize), and arcs stay arcs, unless the matrix flattens the path to a line. The stroke is not scaled, since it is not part of the path. Numbers are not rounded.

To do so for every path of a document, use `applyTransformsToPaths`, described in [Optimization](../optimization/). For the matrix of an element through all its ancestors, see [Layout](../layout/).
