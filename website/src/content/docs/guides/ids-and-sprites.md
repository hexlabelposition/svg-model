---
title: Ids and sprites
description: Find what uses an id, keep several SVGs apart on one page, and build sprites.
sidebar:
  order: 8
---

## Find references

`findReferences` lists what uses an element, such as the shapes a gradient fills:

```ts
import { findReferences, parse } from "svg-model";

const doc = parse('<svg><linearGradient id="a"/><path fill="url(#a)"/></svg>');

const { references, complete } = findReferences(doc, "a");
references.map(({ element, attribute }) => [element.name, attribute]);
// [["path", "fill"]]
complete; // true
```

`complete` is `false` when there may be more, as in a document with a `<script>`. Check it before you remove an element without references.

## Several SVGs on one page

SVGs in one HTML page share their ids, so the gradient of one can end up in another. A prefix for each keeps them apart:

```ts
import { prefixIds, stringify } from "svg-model";

prefixIds(doc, "icon1_"); // true
stringify(doc);
// <svg><linearGradient id="icon1_a"/><path fill="url(#icon1_a)"/></svg>
```

`prefixClasses` does the same for classes such as `.cls-1`, which Illustrator writes in every file, and for `@keyframes`. A class that no `<style>` in the document selects stays as it is, since the page may style it:

```ts
import { prefixClasses } from "svg-model";

const logo = parse(
  '<svg><style>.cls-1{fill:red}</style><path class="cls-1 icon"/></svg>',
);

prefixClasses(logo, "icon1_"); // true
stringify(logo);
// <svg><style>.icon1_cls-1{fill:red}</style><path class="icon1_cls-1 icon"/></svg>
```

Both return `false` and change nothing when they cannot update every reference, as in a document with a `<script>`.

## Sprites

`createSprite` puts icons into one file, each as a `<symbol>` with its names prefixed. The icons you pass do not change:

```ts
import { createSprite } from "svg-model";

const sprite = createSprite([
  {
    id: "home",
    document: parse('<svg viewBox="0 0 24 24"><path d="M3 9h18"/></svg>'),
  },
  {
    id: "plus",
    document: parse(
      '<svg viewBox="0 0 24 24"><path d="M3 12h18M12 3v18"/></svg>',
    ),
  },
]);

stringify(sprite);
// <svg xmlns="http://www.w3.org/2000/svg"><symbol id="home" viewBox="0 0 24 24"><path d="M3 9h18"/></symbol><symbol id="plus" viewBox="0 0 24 24"><path d="M3 12h18M12 3v18"/></symbol></svg>
```

Draw an icon in a page with `<use>`:

```html
<svg width="24" height="24"><use href="sprite.svg#home" /></svg>
```

`createSprite` throws for an icon that would change the others, such as one with `<style>path{fill:red}</style>`. It does not optimize icons: call `optimizeDocument` on each of them before.
