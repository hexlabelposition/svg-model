---
title: Colors
description: Find, compare and replace the colors of an SVG document.
sidebar:
  order: 4
---

Colors in SVG are written in many places: in attributes, `style` attributes, `<style>` sheets and animations. svg-model finds and replaces them in all of these.

The examples on this page use one icon:

```ts
import { parse } from "svg-model";

const icon = parse(
  '<svg><style>.a { fill: #F00 }</style><path fill="red" stroke="rgb(0 0 255)"/></svg>',
);
```

## Find colors

`extractColors` lists every use of a color, with its `value` as written:

```ts
import { extractColors } from "svg-model";

extractColors(icon).map((use) => use.value);
// ["#F00", "red", "rgb(0 0 255)"]
```

## List distinct colors

`#F00` and `red` are the same color in two notations. To show a palette, bring the colors to one form with `normalizeColor` and `stringifyColor`:

```ts
import { extractColors, normalizeColor, stringifyColor } from "svg-model";

const colors = extractColors(icon).flatMap(({ color }) =>
  color ? [stringifyColor(normalizeColor(color))] : [],
);

[...new Set(colors)];
// ["#f00", "#00f"]
```

## Replace a color

`replaceColor` changes every color that looks the same, whatever notation it is written in, and returns how many it replaced:

```ts
import { replaceColor, stringify } from "svg-model";

replaceColor(icon, "red", "currentColor"); // 2

stringify(icon);
// <svg><style>.a { fill: currentColor }</style><path fill="currentColor" stroke="rgb(0 0 255)"/></svg>
```

This makes an icon take the text color of the page around it.

## Supported notations

Colors are read as hex, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, names and `currentColor`. `normalizeColor` converts them to sRGB, and clamps a color outside of it as browsers do on an sRGB screen.

`parseColor` and `stringifyColor` read and write a single color, and `minifyColor` gives its shortest form:

```ts
import { minifyColor, parseColor } from "svg-model";

parseColor("#f00"); // { type: "hex", red: 255, green: 0, blue: 0, alpha: 1 }
minifyColor(parseColor("rgb(255, 0, 0)")!); // "red"
```
