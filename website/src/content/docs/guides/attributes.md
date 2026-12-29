---
title: Attributes
description: Work with class and style, read typed values, and check names against the SVG specifications.
sidebar:
  order: 3
---

Attributes are strings on `element.attributes`. The functions on this page read and change what is written in them.

The examples use one element:

```ts
import * as som from "svg-model";

const doc = som.parse(
  '<svg><rect class="icon" style="fill: red; stroke: blue" width="50%" height="10" opacity="0.5"/></svg>',
);
const rect = som.findElement(doc, "rect")!;
```

## Classes

```ts
import * as som from "svg-model";
// or: import { addClass, hasClass, removeClass, toggleClass } from "svg-model";

som.hasClass(rect, "icon"); // true

som.addClass(rect, "active");
rect.attributes.class; // "icon active"

som.toggleClass(rect, "active"); // false: it is off now
som.removeClass(rect, "icon");
rect.attributes.class; // undefined: no class is left
```

They work as `classList` in the DOM. A list that does not change is not rewritten.

## Style

Properties in the `style` attribute are read and changed one by one. The rest of the text stays as it is written:

```ts
import * as som from "svg-model";
// or: import { getStyleProperty, hasStyleProperty, removeStyleProperty, setStyleProperty } from "svg-model";

som.getStyleProperty(rect, "fill"); // "red"
som.hasStyleProperty(rect, "opacity"); // false: only an attribute

som.setStyleProperty(rect, "fill", "green");
som.removeStyleProperty(rect, "stroke");
rect.attributes.style; // "fill: green;"
```

`parseStyle` and `stringifyStyle` convert the whole text to an object and back:

```ts
import * as som from "svg-model";
// or: import { parseStyle, stringifyStyle } from "svg-model";

som.parseStyle("fill: red; Stroke: url(#a;b) !important; fill: blue");
// { fill: "blue", stroke: "url(#a;b) !important" }
som.stringifyStyle({ fill: "red", "stroke-width": "2" });
// "fill: red; stroke-width: 2"
```

- **Repeated properties** are read as in CSS: the last one counts, or the last with `!important`. `setStyleProperty` leaves only the new one, and `removeStyleProperty` removes all.
- **Names** can be in any case, except custom properties such as `--main`.
- **Invalid declarations,** such as one without a `:`, are skipped when read. Whether a value suits its property is not checked: `fill: red; fill: bogus` gives `bogus`, where a browser keeps `red`. Writing a value that would break the ones after it, such as `red; x: 1`, throws a `TypeError`.
- **An empty `style`** is removed with its last property.

A property can be set by an attribute and by `style`. `getPresentationValue` tells which one applies on the element:

```ts
import * as som from "svg-model";
// or: import { getPresentationValue } from "svg-model";

rect.attributes.fill = "red";
som.getPresentationValue(rect, "fill");
// { value: "green", source: "style", important: false }
```

An attribute counts only where the specifications make it a presentation attribute: `cx` on a `<circle>`, but not on a `<rect>`. Pass `"1.1"` or `"2"` as the last argument to go by one version.

It reads only the element: `<style>` sheets and inherited values are not taken into account, and the value itself is not checked.

## Typed values

Values are never converted on their own. Read them with the function for their type, which returns `undefined` when the attribute is missing or is something else:

```ts
import * as som from "svg-model";
// or: import { getLength, getNumber } from "svg-model";

som.getNumber(rect, "opacity"); // 0.5
som.getNumber(rect, "width"); // undefined: "50%" is not a number

som.getLength(rect, "width"); // { value: 50, unit: "%" }
som.getLength(rect, "height"); // { value: 10, unit: "" }
```

Units are kept, not converted, since `50%` depends on the viewport and `2em` on the font.

| From an element          | From a string              | Result                                             |
| ------------------------ | -------------------------- | -------------------------------------------------- |
| `getNumber`              | `parseNumber`              | A number                                           |
| `getInteger`             | `parseInteger`             | An integer                                         |
| `getNumberList`          | `parseNumberList`          | Numbers, as in `tableValues`                       |
| `getNumberPair`          | `parseNumberPair`          | Two numbers, as in `stdDeviation`; one is repeated |
| `getNumberOrPercentage`  | `parseNumberOrPercentage`  | A number or a percentage, as in `offset`           |
| `getLength`              | `parseLength`              | A number with a unit                               |
| `getLengthList`          | `parseLengthList`          | Lengths, as in `x` on `<text>`                     |
| `getAngle`               | `parseAngle`               | An angle, as in `orient`                           |
| `getKeyword`             | `parseKeyword`             | One of the keywords you pass                       |
| `getViewBox`             | `parseViewBox`             | `x`, `y`, `width`, `height`                        |
| `getPreserveAspectRatio` | `parsePreserveAspectRatio` | The alignment, and `meet` or `slice`               |

```ts
import * as som from "svg-model";
// or: import { parseKeyword, parseLengthList, parseViewBox } from "svg-model";

som.parseViewBox("0 0 24 24"); // { x: 0, y: 0, width: 24, height: 24 }
som.parseLengthList("10 20%"); // [{ value: 10, unit: "" }, { value: 20, unit: "%" }]
som.parseKeyword("evenodd", ["nonzero", "evenodd"]); // "evenodd"
```

- **Any attribute** can be read with any of them, `inkscape:*` ones too. Whether the specifications give it that type is not checked.
- **Numbers** are those of CSS: `-.5` and `1e3`, but not `5.` or `0x10`.
- **Lists** are separated by spaces, a comma, or both. A list with an empty place, such as `1,,2`, is `undefined` as a whole.
- **Units** can be in any case and are returned in their usual spelling, `10MM` as `mm`. An angle without a unit is in degrees.
- **Keywords** are case-sensitive, as SVG defines them.

Colors, paths and transforms have guides of their own: [Colors](../colors/), [Paths and shapes](../paths/), [Transforms](../transforms/).

## Names in the specifications

Element and attribute names can be checked against SVG 1.1 and SVG 2, at run time and as types generated from the specifications:

```ts
import * as som from "svg-model";
// or: import { isSvgAttributeName, isSvgElementName, type SvgAttributeName } from "svg-model";

som.isSvgElementName("feDropShadow"); // true
som.isSvgElementName("altGlyph", "2"); // false: removed in SVG 2

som.isSvgAttributeName("rect", "rx"); // true
som.isSvgAttributeName("rect", "enable-background", "2"); // false: SVG 1.1 only

const name: som.SvgAttributeName<"rect", "2"> = "paint-order";
```

Without a version, a name is valid if either version has it, since editors still write attributes of SVG 1.1. Names are case-sensitive and include the prefixes of the specifications, such as `xlink:href`. `data-*` attributes and those of editors, such as `inkscape:label`, are not valid.

The tree itself takes any name, since a file may contain anything.

These functions carry the data of the specifications, so they add more to a bundle than most others.
