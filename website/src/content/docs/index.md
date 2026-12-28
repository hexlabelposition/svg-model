---
title: svg-model
description: Zero-dependency, tree-shakeable ESM toolkit for working with SVG as plain objects.
template: splash
hero:
  tagline: Parse, edit, measure and optimize SVG as plain objects, in any JavaScript runtime.
  actions:
    - text: Get started
      link: ./getting-started/
      icon: right-arrow
    - text: GitHub
      link: https://github.com/hexlabelposition/svg-model
      icon: external
      variant: minimal
---

- **One model.** Parse once, run any number of operations on the same tree, serialize once.
- **Plain objects.** The tree has no DOM nodes or parent references: edit it with property access, store it as JSON or send it to a worker.
- **Lossless round trips.** Element order, text, comments, namespaces and unknown elements all survive `parse` → `stringify`.
- **Tree-shakeable.** The API is made of independent functions, so a bundle contains only what you import.
- **Zero dependencies.** It runs in Node.js, Bun, Deno and browsers.
