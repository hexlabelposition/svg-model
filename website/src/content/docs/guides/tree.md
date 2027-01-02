---
title: The document tree
description: The plain objects svg-model works with, and how to walk, search, change and copy them.
sidebar:
  order: 1
---

`parse` returns a document: a tree of plain objects. There are no classes, DOM nodes or parent references, so you can edit it with property access, store it as JSON or send it to a worker.

```ts
import * as som from "svg-model";
// or: import { getRoot } from "svg-model";

const doc = som.parse(
  '<svg viewBox="0 0 24 24"><title>Dot</title><circle r="8" fill="red"/></svg>',
);

const svg = som.getRoot(doc);
svg.name; // "svg"
svg.attributes; // { viewBox: "0 0 24 24" }
svg.children.length; // 2
```

Attribute values are always strings, with XML references such as `&amp;` and `&#10;` replaced by their characters. Numbers and colors stay as they are written. Functions that read them as numbers, lengths or colors are in [Attributes](../attributes/) and [Colors](../colors/).

## Node types

Every node has a `type`:

| `type`          | What it is                                 | Fields                           | Check             |
| --------------- | ------------------------------------------ | -------------------------------- | ----------------- |
| `"element"`     | An element                                 | `name`, `attributes`, `children` | `isElement()`     |
| `"text"`        | Text, whitespace between elements included | `value`                          | `isText()`        |
| `"cdata"`       | A CDATA section                            | `value`                          | `isCData()`       |
| `"comment"`     | A comment                                  | `value`                          | `isComment()`     |
| `"instruction"` | A processing instruction                   | `target`, `value`                | `isInstruction()` |
| `"doctype"`     | The document type declaration              | `value`                          | `isDoctype()`     |

The document itself has the type `"document"`. Its `children` are the root element and what stands around it, and `declaration` holds the `<?xml …?>` line if there is one. `getRoot` returns the root element.

The checks narrow the type in TypeScript, and work as array filters:

```ts
import * as som from "svg-model";
// or: import { isElement } from "svg-model";

svg.children.filter(som.isElement).map((element) => element.name);
// ["title", "circle"]
```

## Find nodes

`findElement` returns the first element with a name, and `findAllElements` all of them, in document order:

```ts
import * as som from "svg-model";
// or: import { findAllElements, findElement } from "svg-model";

som.findElement(doc, "circle")?.attributes.r; // "8"
som.findElement(doc, "rect"); // undefined
som.findAllElements(doc, "circle").length; // 1
```

They look inside of what they are given, not at it, and compare names as they are written, so `"rect"` does not find `<svg:rect>`.

For any other test there are `find` and `findAll`, which take a function and find nodes of every type:

```ts
import * as som from "svg-model";
// or: import { find, findAll } from "svg-model";

som.find(doc, som.isText)?.value; // "Dot"

for (const element of som.findAll(doc, som.isElement)) {
  if (element.attributes.fill === "red") element.attributes.fill = "blue";
}
```

`walk` visits every descendant. The callback can return `"skip"` to leave out the children of a node, or `"stop"` to end the walk:

```ts
import * as som from "svg-model";
// or: import { walk } from "svg-model";

// Count the elements outside of <defs>.
let count = 0;
som.walk(doc, (node) => {
  if (node.type !== "element") return;
  if (node.name === "defs") return "skip";
  count++;
});
count; // 3
```

The callback may change the node it gets, but must not add or remove its siblings. Collect those with `findAll`, and change the tree after the walk.

## Add and remove nodes

`createElement` makes an element from a name, attributes and children, and `removeElement` takes one out, wherever it is in the tree:

```ts
import * as som from "svg-model";
// or: import { createElement, removeElement } from "svg-model";

svg.children.push(som.createElement("path", { d: "M4 12H20" }));
som.removeElement(doc, som.findElement(doc, "title")!); // true

som.stringify(doc);
// <svg viewBox="0 0 24 24"><circle r="8" fill="blue"/><path d="M4 12H20"/></svg>
```

`removeElement` returns `false` when the element is not in the tree, or is the root of the document. References to its `id` stay: `findReferences` lists them, as described in [Ids and sprites](../ids-and-sprites/).

Text on both sides of a removed element stays as two text nodes. They are written as one text, so `parse` reads back one node.

To remove many elements, pass a test to `removeElements`. It goes through the tree once, while `removeElement` searches it each time:

```ts
import * as som from "svg-model";
// or: import { removeElements } from "svg-model";

const drawing = som.parse(
  "<svg><metadata/><g><desc>a</desc><path/></g><desc>b</desc></svg>",
);
const unwanted = ["metadata", "desc"];
som.removeElements(drawing, ({ name }) => unwanted.includes(name)); // 3
som.stringify(drawing); // <svg><g><path/></g></svg>
```

It returns how many it removed, without counting what was inside of them, and never removes the root. The test gets the parent of the element too.

Children are an array, so you can also change them as any other array, for example to put an element first with `unshift`.

Attributes can be numbers, which are written as strings, and a string among the children becomes a text node:

```ts
const label = som.createElement("text", { x: 4, y: 20 }, [
  "1 < ",
  som.createElement("tspan", { fill: "red" }, ["2"]),
]);
som.stringify(label);
// <text x="4" y="20">1 &lt; <tspan fill="red">2</tspan></text>
```

An element is a plain object, so you can also write it out: `{ type: "element", name: "g", attributes: {}, children: [] }`.

## Check for scripts and animations

`hasScripts` and `hasAnimations` look for code and animations in a document, or in an element with what is in it:

```ts
import * as som from "svg-model";
// or: import { hasAnimations, hasScripts } from "svg-model";

const button = som.parse(
  '<svg onclick="go()"><rect style="animation: a 1s"/></svg>',
);
som.hasScripts(button); // true
som.hasAnimations(button); // true
```

- **Scripts** are `<script>` elements, event handlers such as `onclick`, and `javascript:` links.
- **Animations** are elements such as `<animate>` and `<set>`, and the CSS property `animation`. A `transition` does not count, since it needs something else to change first. Whether an animation ever runs is not checked, so `animation: none 1s` counts as one.
- **Only the document is read,** not style sheets, images or pages it links to.

:::caution
`hasScripts` is not a security check. An SVG for which it returns `false` can still load files from other servers or hold HTML in a `<foreignObject>`. Before you put an SVG from someone else into a page, sanitize it with a tool made for that.
:::

## Copy

Functions that change a document change the one you pass. To keep the original, copy it with `clone`, which takes a document or any node:

```ts
import * as som from "svg-model";
// or: import { clone } from "svg-model";

const copy = som.clone(doc);
som.getRoot(copy).attributes.viewBox = "0 0 48 48";
svg.attributes.viewBox; // "0 0 24 24"
```
