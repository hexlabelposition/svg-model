---
title: Attributes
description: Work with class and style, read typed values, and check names against the SVG specifications.
sidebar:
  order: 3
---

Attributes are strings on `element.attributes`. The functions on this page read and change what is written in them.

The examples use one element:

```ts
import { find, isElement, parse } from "svg-model";

const doc = parse(
  '<svg><rect class="icon" style="fill: red; stroke: blue" width="50%" height="10" opacity="0.5"/></svg>',
);
const rect = find(doc, (node) => isElement(node) && node.name === "rect");
if (rect?.type !== "element") throw new Error("No <rect>");
```

## Classes

```ts
import { addClass, hasClass, removeClass, toggleClass } from "svg-model";

hasClass(rect, "icon"); // true

addClass(rect, "active");
rect.attributes.class; // "icon active"

toggleClass(rect, "active"); // false: it is off now
removeClass(rect, "icon");
rect.attributes.class; // undefined: no class is left
```

## Style

Properties in the `style` attribute are read and changed one by one. The rest of the text stays as it is written:

```ts
import {
  getStyleProperty,
  removeStyleProperty,
  setStyleProperty,
} from "svg-model";

getStyleProperty(rect, "fill"); // "red"

setStyleProperty(rect, "fill", "green");
removeStyleProperty(rect, "stroke");
rect.attributes.style; // "fill: green;"
```

`parseStyle` and `stringifyStyle` convert the whole text to an object and back:

```ts
import { parseStyle, stringifyStyle } from "svg-model";

parseStyle("fill: red; Stroke: url(#a;b) !important; fill: blue");
// { fill: "blue", stroke: "url(#a;b) !important" }
stringifyStyle({ fill: "red", "stroke-width": "2" });
// "fill: red; stroke-width: 2"
```

A property can be set by an attribute and by `style`. `getPresentationValue` tells which one applies on the element:

```ts
import { getPresentationValue } from "svg-model";

rect.attributes.fill = "red";
getPresentationValue(rect, "fill");
// { value: "green", source: "style", important: false }
```

It reads only the element: `<style>` sheets and inherited values are not taken into account.

## Typed values

Values are never converted on their own. Read them with the function for their type, which returns `undefined` when the attribute is missing or is something else:

```ts
import { getLength, getNumber } from "svg-model";

getNumber(rect, "opacity"); // 0.5
getNumber(rect, "width"); // undefined: "50%" is not a number

getLength(rect, "width"); // { value: 50, unit: "%" }
getLength(rect, "height"); // { value: 10, unit: "" }
```

Units are kept, not converted, since `50%` depends on the viewport and `2em` on the font.

| From an element          | From a string              | Result                                   |
| ------------------------ | -------------------------- | ---------------------------------------- |
| `getNumber`              | `parseNumber`              | A number                                 |
| `getInteger`             | `parseInteger`             | An integer                               |
| `getNumberList`          | `parseNumberList`          | Numbers, as in `tableValues`             |
| `getNumberPair`          | `parseNumberPair`          | One or two numbers, as in `stdDeviation` |
| `getNumberOrPercentage`  | `parseNumberOrPercentage`  | A number or a percentage, as in `offset` |
| `getLength`              | `parseLength`              | A number with a unit                     |
| `getLengthList`          | `parseLengthList`          | Lengths, as in `x` on `<text>`           |
| `getAngle`               | `parseAngle`               | An angle, as in `orient`                 |
| `getKeyword`             | `parseKeyword`             | One of the keywords you pass             |
| `getViewBox`             | `parseViewBox`             | `x`, `y`, `width`, `height`              |
| `getPreserveAspectRatio` | `parsePreserveAspectRatio` | The alignment, and `meet` or `slice`     |

```ts
import { parseKeyword, parseLengthList, parseViewBox } from "svg-model";

parseViewBox("0 0 24 24"); // { x: 0, y: 0, width: 24, height: 24 }
parseLengthList("10 20%"); // [{ value: 10, unit: "" }, { value: 20, unit: "%" }]
parseKeyword("evenodd", ["nonzero", "evenodd"]); // "evenodd"
```

Colors, paths and transforms have guides of their own: [Colors](../colors/), [Paths and shapes](../paths/), [Transforms](../transforms/).

## Names in the specifications

Element and attribute names can be checked against SVG 1.1 and SVG 2, at run time and as types generated from the specifications:

```ts
import {
  isSvgAttributeName,
  isSvgElementName,
  type SvgAttributeName,
} from "svg-model";

isSvgElementName("feDropShadow"); // true
isSvgElementName("altGlyph", "2"); // false: removed in SVG 2

isSvgAttributeName("rect", "rx"); // true
isSvgAttributeName("rect", "enable-background", "2"); // false: SVG 1.1 only

const name: SvgAttributeName<"rect", "2"> = "paint-order";
```

These functions carry the data of the specifications, so they add more to a bundle than most others.
