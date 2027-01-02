---
title: Ids and sprites
description: Find what uses an id, keep several SVGs apart on one page, and build sprites.
sidebar:
  order: 8
---

## Find references

`findReferences` lists what uses an element, such as the shapes a gradient fills:

```ts
import * as som from "svg-model";
// or: import { findReferences } from "svg-model";

const doc = som.parse(
  '<svg><linearGradient id="a"/><path fill="url(#a)"/></svg>',
);

const { references, complete } = som.findReferences(doc, "a");
references.map(({ element, attribute }) => [element.name, attribute]);
// [["path", "fill"]]
complete; // true
```

`complete` is `false` when there may be more, as in a document with a `<script>`. Check it before you remove an element without references.

- **What counts:** `href`, `url(#a)` in attributes and `<style>`, selectors such as `#a`, animations that wait for the element, and ARIA attributes. For a `<style>`, there is no `attribute`.
- **Only direct references.** If a path uses the gradient `b` and `b` links to `a`, only `b` refers to `a`.
- **The id does not have to exist,** so you can look for broken references too.

### All ids at once

Each call of `findReferences` reads the whole document. For many ids, `indexReferences` lists all of them in one pass: `targets` has the elements with each id, and `references` what refers to it:

```ts
import * as som from "svg-model";
// or: import { indexReferences } from "svg-model";

const drawing = som.parse(
  '<svg><mask id="a"/><mask id="b"/><path mask="url(#a)" fill="url(#c)"/></svg>',
);
const index = som.indexReferences(drawing);
index.references.get("a")?.length; // 1

// Not used:
[...index.targets.keys()].filter((id) => !index.references.has(id)); // ["b"]

// Missing:
[...index.references.keys()].filter((id) => !index.targets.has(id)); // ["c"]
```

- **Check `complete`** here too: when it is `false`, an id without references may still be used. And a link from another file, such as `sprite.svg#home`, is never known.
- **A missing id is not always a mistake.** A selector in a `<style>` may match nothing, and in an HTML page the element may be elsewhere.
- **More than one element** in `targets` means that the id is repeated.
- **The index** describes the document as it was, and does not follow later changes.

## Several SVGs on one page

SVGs in one HTML page share their ids, so the gradient of one can end up in another. A prefix for each keeps them apart:

```ts
import * as som from "svg-model";
// or: import { prefixIds } from "svg-model";

som.prefixIds(doc, "icon1_"); // true
som.stringify(doc);
// <svg><linearGradient id="icon1_a"/><path fill="url(#icon1_a)"/></svg>
```

`prefixClasses` does the same for classes such as `.cls-1`, which Illustrator writes in every file, and for `@keyframes`. A class that no `<style>` in the document selects stays as it is, since the page may style it:

```ts
import * as som from "svg-model";
// or: import { prefixClasses } from "svg-model";

const logo = som.parse(
  '<svg><style>.cls-1{fill:red}</style><path class="cls-1 icon"/></svg>',
);

som.prefixClasses(logo, "icon1_"); // true
som.stringify(logo);
// <svg><style>.icon1_cls-1{fill:red}</style><path class="icon1_cls-1 icon"/></svg>
```

`@keyframes` names get the prefix in `animation` and `animation-name` too. Selectors without a class, such as `path`, still match in the whole page.

Both return `false` and change nothing when they cannot update every reference: with a `<script>`, an event handler such as `onclick`, a `javascript:` link, `@import`, a linked style sheet, or a selector that matches part of the names, such as `[id^="a"]` for ids and `[class^="a"]` for classes.

- **The prefix** starts with a letter or `_`, followed by letters, digits, `_` and `-`. Anything else throws a `TypeError`.
- **End it with `_`,** not `-`: in animations, `-` reads as a minus, so `prefixIds` returns `false` where one waits for a changed id.
- **Choose another prefix** when a name that is not from the document would become one of the new ones: with an element `x` and a link to `#a_x` on the page, the prefix `a_` gives `false`.
- **Call each once.** A second call adds the prefix again.
- **Outside of the document,** links such as `icon.svg#a` and scripts of the page still use the old names.

## Sprites

`createSprite` puts icons into one file, each as a `<symbol>` with its names prefixed. The icons you pass do not change:

```ts
import * as som from "svg-model";
// or: import { createSprite } from "svg-model";

const sprite = som.createSprite([
  {
    id: "home",
    document: som.parse('<svg viewBox="0 0 24 24"><path d="M3 9h18"/></svg>'),
  },
  {
    id: "plus",
    document: som.parse(
      '<svg viewBox="0 0 24 24"><path d="M3 12h18M12 3v18"/></svg>',
    ),
  },
]);

som.stringify(sprite);
// <svg xmlns="http://www.w3.org/2000/svg"><symbol id="home" viewBox="0 0 24 24"><path d="M3 9h18"/></symbol><symbol id="plus" viewBox="0 0 24 24"><path d="M3 12h18M12 3v18"/></symbol></svg>
```

Draw an icon in a page with `<use>`:

```html
<svg width="24" height="24"><use href="sprite.svg#home" /></svg>
```

- **Attributes of the root** move to the `<symbol>`, so its `fill` or `stroke` still applies. `width` and `height` do not: the page sets the size. An icon without a `viewBox` gets one from them if both are positive lengths such as `24` or `1in`. With another size, such as `100%`, the symbol has no `viewBox` and does not scale.
- **Ids of icons** are letters, digits, `_` and `-`. Another one, or the same twice, throws a `TypeError`.
- **Names inside** get a prefix made from the id of the icon. Do not rely on the exact names. A class that the icon has no rule for stays, so the page can style it.
- **To put the sprite in an HTML page,** hide it with `width="0" height="0" style="position:absolute"` on its root. With `display:none`, gradients in it may not be drawn.
- **It does not optimize:** call `optimizeDocument` on each icon before.

`createSprite` throws an `Error` for an icon that would change the others or look different in a sprite:

- its `<style>` has a selector without a class or an id, such as `path`, or selects the root, as `svg` or `:root`;
- `prefixIds` or `prefixClasses` cannot change it, as with a `<script>`;
- it refers to an id that it does not have, but another icon does, such as `<use href="#plus"/>`;
- its root has a `transform`, `translate`, `rotate`, `scale`, `clip-path`, `mask` or `filter` other than `none`, as an attribute or in `style`.

One of these properties that a `<style>` sets on a class of the root is not found, and the icon may look different.

`canAddToSprite` checks one icon before, so that one bad icon does not stop the others. It does not know the ids or the other icons:

```ts
import * as som from "svg-model";
// or: import { canAddToSprite } from "svg-model";

som.canAddToSprite(som.parse('<svg><path d="M3 9h18"/></svg>')); // true
som.canAddToSprite(som.parse("<svg><style>path { fill: red }</style></svg>")); // false
```
