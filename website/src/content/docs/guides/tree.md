---
title: The document tree
description: The plain objects svg-model works with, and how to walk, search, change and copy them.
sidebar:
  order: 1
---

`parse` returns a document: a tree of plain objects. There are no classes, DOM nodes or parent references, so you can edit it with property access, store it as JSON or send it to a worker.

```ts
import { getRoot, parse } from "svg-model";

const doc = parse(
  '<svg viewBox="0 0 24 24"><title>Dot</title><circle r="8" fill="red"/></svg>',
);

const svg = getRoot(doc);
svg.name; // "svg"
svg.attributes; // { viewBox: "0 0 24 24" }
svg.children.length; // 2
```

Attribute values are always strings, as they are written. Functions that read them as numbers, lengths or colors are in [Attributes](../attributes/) and [Colors](../colors/).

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
import { isElement } from "svg-model";

svg.children.filter(isElement).map((element) => element.name);
// ["title", "circle"]
```

## Find nodes

`find` returns the first descendant that passes a test, and `findAll` all of them, in document order:

```ts
import { find, findAll, isElement } from "svg-model";

find(doc, (node) => isElement(node) && node.name === "circle")?.type; // "element"

for (const element of findAll(doc, isElement)) {
  if (element.attributes.fill === "red") element.attributes.fill = "blue";
}
```

`walk` visits every descendant. The callback can return `"skip"` to leave out the children of a node, or `"stop"` to end the walk:

```ts
import { walk } from "svg-model";

// Count the elements outside of <defs>.
let count = 0;
walk(doc, (node) => {
  if (node.type !== "element") return;
  if (node.name === "defs") return "skip";
  count++;
});
count; // 3
```

The callback may change the node it gets, but must not add or remove its siblings. Collect those with `findAll`, and change the tree after the walk.

## Add and remove nodes

Children are an array, so change them as any other array:

```ts
import { stringify, type SvgElement } from "svg-model";

const line: SvgElement = {
  type: "element",
  name: "path",
  attributes: { d: "M4 12H20" },
  children: [],
};
svg.children.push(line);
svg.children = svg.children.filter(
  (node) => !(node.type === "element" && node.name === "title"),
);

stringify(doc);
// <svg viewBox="0 0 24 24"><circle r="8" fill="blue"/><path d="M4 12H20"/></svg>
```

## Copy

Functions that change a document change the one you pass. To keep the original, copy it with `clone`, which takes a document or any node:

```ts
import { clone } from "svg-model";

const copy = clone(doc);
getRoot(copy).attributes.viewBox = "0 0 48 48";
svg.attributes.viewBox; // "0 0 24 24"
```
