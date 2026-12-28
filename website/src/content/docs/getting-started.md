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
import { getRoot, parse, stringify } from "svg-model";

const doc = parse(
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>',
);
const svg = getRoot(doc);

// The tree is plain data: edit it directly.
const circle = svg.children[0];
if (circle?.type === "element") {
  circle.attributes.fill = "currentColor";
}

stringify(doc);
// <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>
```

You can also reach the whole API, with its types, through one name, such as `som`, for SVG Object Model. Bundlers still drop what is not used:

```ts
import * as som from "svg-model";

som.stringify(som.parse("<svg />")); // "<svg/>"
```

## Keep the original

Operations change the document they are given. To keep the original, copy it first:

```ts
import { clone } from "svg-model";

const copy = clone(doc);
```

## Handle errors

`parse` accepts only well-formed XML. Anything else throws an `SvgParseError` with a stable `code` and the `line`, `column` and `offset` of the problem:

```ts
import { parse, SvgParseError } from "svg-model";

try {
  parse("<svg><g></svg>");
} catch (error) {
  if (error instanceof SvgParseError) {
    console.log(error.code, error.line, error.column);
    // MALFORMED_XML 1 9
  }
}
```

To repair such markup instead, use `parseLenient`:

```ts
import { parseLenient, stringify } from "svg-model";

stringify(parseLenient("<svg width=24><g></svg>"));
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
