---
title: Getting started
description: Install svg-model, then parse, edit and write an SVG document.
---

:::caution
svg-model is at 0.x: until 1.0, any minor release may change the API.
:::

## Install

```sh
npm install svg-model
```

The package is ESM only and has no dependencies. It runs in:

- Node.js 22 or later
- Bun 1.2.23 or later
- Deno 2
- Chromium, Firefox and WebKit

## Parse, edit, write

`parse` reads SVG into a tree of plain objects, and `stringify` writes it back:

```ts
import * as som from "svg-model";

const doc = som.parse(
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>',
);
const svg = som.getRoot(doc);

// The tree is plain data: edit it directly.
const circle = svg.children[0];
if (circle?.type === "element") {
  circle.attributes.fill = "currentColor";
}

som.stringify(doc);
// <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>
```

`som` stands for SVG Object Model. It holds the whole API, with the types, such as `som.SvgElement`, and bundlers still drop what is not used. You can also import functions by name, which gives a bundle of the same size:

```ts
import { parse, stringify } from "svg-model";

stringify(parse("<svg />")); // "<svg/>"
```

The examples in the guides use `som`, with the import by name in a comment.

Scripts and event handlers stay in the tree. Before you put an SVG from someone else into a page, sanitize it with a tool made for that.

## Keep the original

Operations change the document they are given. To keep the original, copy it first:

```ts
import * as som from "svg-model";
// or: import { clone } from "svg-model";

const copy = som.clone(doc);
```

## Handle errors

`parse` accepts only well-formed XML. Anything else throws an `SvgParseError` with a stable `code` and the `line`, `column` and `offset` of the problem:

```ts
import * as som from "svg-model";
// or: import { SvgParseError } from "svg-model";

try {
  som.parse("<svg><g></svg>");
} catch (error) {
  if (error instanceof som.SvgParseError) {
    console.log(error.code, error.line, error.column);
    // MALFORMED_XML 1 9
  }
}
```

To repair such markup instead, use `parseLenient`:

```ts
import * as som from "svg-model";
// or: import { parseLenient } from "svg-model";

som.stringify(som.parseLenient("<svg width=24><g></svg>"));
// <svg width="24"><g/></svg>
```

## Next

- [The document tree](../guides/tree/): walk, search and change what `parse` returns.
- [Parsing and writing](../guides/parsing/): errors, broken markup, SVG in HTML.
- [Attributes](../guides/attributes/): classes, styles, numbers and lengths.
- [Colors](../guides/colors/): find, compare and replace the colors of a document.
- [Paths and shapes](../guides/paths/): read, measure and convert path data.
- [Transforms](../guides/transforms/): lists, matrices and points.
- [Layout](../guides/layout/): bounds of elements, and fitting the `viewBox`.
- [Ids and sprites](../guides/ids-and-sprites/): several SVGs on one page.
- [Optimization](../guides/optimization/): smaller files with the same picture.
- [Benchmarks](../benchmarks/): speed, bundle sizes and savings.
