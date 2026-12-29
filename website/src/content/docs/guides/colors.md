---
title: Colors
description: Find, compare and replace the colors of an SVG document.
sidebar:
  order: 4
---

Colors in SVG are written in many places: in attributes, `style` attributes, `<style>` sheets and animations. svg-model finds and replaces them in all of these.

The examples on this page use one icon:

```ts
import * as som from "svg-model";

const icon = som.parse(
  '<svg><style>.a { fill: #F00 }</style><path fill="red" stroke="rgb(0 0 255)"/></svg>',
);
```

## Find colors

`extractColors` lists every use of a color, with its `value` as written:

```ts
import * as som from "svg-model";
// or: import { extractColors } from "svg-model";

som.extractColors(icon).map((use) => use.value);
// ["#F00", "red", "rgb(0 0 255)"]
```

Each use has these fields:

| Field      | What it is                                                                     |
| ---------- | ------------------------------------------------------------------------------ |
| `element`  | The element it is written on, a `<style>` for its rules                        |
| `property` | `fill`, `stroke`, `color`, `stop-color`, `flood-color` or `lighting-color`     |
| `source`   | `"attribute"`, `"style"`, `"stylesheet"` or `"animation"`                      |
| `value`    | The value as written, without `!important`                                     |
| `color`    | The color, if there is one: `none` and `url(#a)` have none                     |
| `url`      | The paint server, such as `#a` for `url(#a)`. A color after it is its fallback |

A color is found where it is written, not where it shows:

- A rule in a `<style>` is one use, whatever elements it selects.
- A `<g fill="red">` is one use on the `<g>`, not one on each child. An element without a `fill` is not reported as black.
- The colors of a gradient are on its `<stop>` elements.

## List distinct colors

`#F00` and `red` are the same color in two notations. `getUniqueColors` lists each color once, in one form, for example to show a palette:

```ts
import * as som from "svg-model";
// or: import { getUniqueColors } from "svg-model";

som.getUniqueColors(icon); // ["#f00", "#00f"]
```

The colors are in the order they first appear, and `replaceColor` takes them as they are. Only written colors are listed, not the black of shapes without a `fill`.

To compare two colors, use `isSameColor`:

```ts
import * as som from "svg-model";
// or: import { isSameColor } from "svg-model";

som.isSameColor("red", "#F00"); // true
som.isSameColor("red", "#f008"); // false: half-transparent
```

Colors are compared as `getUniqueColors` and `replaceColor` do, in the 256 steps per channel, alpha included, that a screen shows. So an alpha of `0.001` is the same as `0`. Text that is not a color, such as `none`, throws a `TypeError`.

## Replace a color

`replaceColor` changes every color that looks the same, whatever notation it is written in, and returns how many it replaced:

```ts
import * as som from "svg-model";
// or: import { replaceColor } from "svg-model";

som.replaceColor(icon, "red", "currentColor"); // 2

som.stringify(icon);
// <svg><style>.a { fill: currentColor }</style><path fill="currentColor" stroke="rgb(0 0 255)"/></svg>
```

This makes an icon take the text color of the page around it.

- **Transparency counts:** `red` does not match `#f008`.
- **Only the color changes.** `!important`, other declarations, comments and spacing stay. After `url(#a)`, only the fallback changes.
- **Gradients:** a new stop color shows in every shape that uses the gradient.
- **In animations,** `from`, `to` and `values` change. `by` stays, and so do all of them with `additive="sum"`, since they are added to another color.
- **Not a color:** `none` cannot be replaced or written, and a text that is not a color throws a `TypeError`.

## Replace all colors

`replaceAllColors` gives a drawing one color, whatever colors it has:

```ts
import * as som from "svg-model";
// or: import { replaceAllColors } from "svg-model";

const logo = som.parse(
  '<svg><path d="M0 0h9v9z"/><path fill="none" stroke="red" d="M0 0h9"/></svg>',
);
som.replaceAllColors(logo, "currentColor"); // 2

som.stringify(logo);
// <svg fill="currentColor"><path d="M0 0h9v9z"/><path fill="none" stroke="currentColor" d="M0 0h9"/></svg>
```

It does what a loop over `replaceColor` would miss:

- **Shapes without a `fill`** are black, although no color is written. In a document, the root gets a `fill` for them. An element alone does not tell what it inherits, so there only written colors are replaced.
- **Masks** stay as they are, since black and white in a `<mask>` mean hidden and shown. So does what a mask is drawn with, such as a gradient or the target of a `<use>`, also where the drawing itself uses it.
- **`none` and transparent colors** stay, so nothing appears that was not visible. A half-transparent color is replaced as a whole, with its alpha; `opacity` and `fill-opacity` stay.

A rule in a `<style>` is changed wherever it applies, also in a mask. A gradient gets the same color at every stop, but a stop without a `stop-color` stays black.

## Supported notations

| Notation       | Examples                                     | Fields besides `type`                     |
| -------------- | -------------------------------------------- | ----------------------------------------- |
| Hex            | `#f00`, `#ff000080`                          | `red`, `green`, `blue`, `alpha`           |
| `rgb()`        | `rgb(255, 0, 0)`, `rgb(100% 0% 0% / 50%)`    | `red`, `green`, `blue`, `alpha`           |
| `hsl()`        | `hsl(120, 100%, 25%)`, `hsl(0.5turn 100 25)` | `hue`, `saturation`, `lightness`, `alpha` |
| `hwb()`        | `hwb(120 20% 0%)`                            | `hue`, `whiteness`, `blackness`, `alpha`  |
| `lab()`        | `lab(50% 40 -20)`                            | `lightness`, `a`, `b`, `alpha`            |
| `lch()`        | `lch(50% 40 120)`                            | `lightness`, `chroma`, `hue`, `alpha`     |
| `oklab()`      | `oklab(70% 0.1 -0.05)`                       | `lightness`, `a`, `b`, `alpha`            |
| `oklch()`      | `oklch(70% 0.1 150)`                         | `lightness`, `chroma`, `hue`, `alpha`     |
| Named          | `red`, `RebeccaPurple`, `transparent`        | `name`                                    |
| `currentColor` | `currentColor`                               | None                                      |

Channels of `rgb()` are from 0 to 255, hues in degrees and `alpha` from 0 to 1, whatever units they are written in. Values outside the range, such as `rgb(300, 0, 0)`, are kept.

Not read are `color()`, `color-mix()`, `calc()`, `var()` and system colors such as `Canvas`. `parseColor` returns `undefined` for them, and `replaceColor` leaves them as they are.

`parseColor` and `stringifyColor` read and write a single color, and `minifyColor` gives its shortest form:

```ts
import * as som from "svg-model";
// or: import { minifyColor, parseColor } from "svg-model";

som.parseColor("#f00"); // { type: "hex", red: 255, green: 0, blue: 0, alpha: 1 }
som.minifyColor(som.parseColor("rgb(255, 0, 0)")!); // "red"
som.minifyColor(som.parseColor("#f008")!); // undefined: transparent
```

`minifyColor` gives only forms that every SVG 1.1 renderer reads. It returns `undefined` for transparent colors, `currentColor`, and `lab()`, `lch()`, `oklab()` and `oklch()`.

`normalizeColor` converts a color to sRGB with 8 bits for each channel. A color outside of sRGB is clamped, as browsers do on an sRGB screen, so keep the original for wide-gamut screens. `currentColor` stays as it is:

```ts
som.stringifyColor(som.normalizeColor(som.parseColor("oklch(0.7 0.4 150)")!)); // "#00d600"
som.stringifyColor(som.normalizeColor(som.parseColor("rgb(300, 0, 0)")!)); // "#f00"
```
