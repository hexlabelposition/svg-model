<div align="center">

<img src="https://raw.githubusercontent.com/hexlabelposition/svg-model/main/website/public/favicon.svg" alt="" width="96" height="96" />

# svg-model

Parse, edit, measure and optimize SVG as plain objects, in Node.js, Bun, Deno and browsers.

[![npm](https://img.shields.io/npm/v/svg-model)](https://www.npmjs.com/package/svg-model)
[![CI](https://github.com/hexlabelposition/svg-model/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hexlabelposition/svg-model/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/svg-model)](./LICENSE)

**[Documentation](https://hexlabelposition.github.io/svg-model/)** · [Getting started](https://hexlabelposition.github.io/svg-model/getting-started/) · [Benchmarks](https://hexlabelposition.github.io/svg-model/benchmarks/)

</div>

> **0.x:** until 1.0, any minor release may change the API.

No DOM and no dependencies: a document is a tree of plain objects, and a bundle contains only the functions you use.

```sh
npm install svg-model
```

## How to use

Take an icon from an editor, make it follow the text color, optimize it and trim the empty space around it:

```ts
import * as som from "svg-model";

const icon = som.parse(`
  <svg viewBox="0 0 24 24">
    <!-- Exported from an editor -->
    <rect width="24" height="24" fill="none"/>
    <path fill="#FF0000" d="M 12,4 C 16.418,4 20,7.582 20,12 L 4,12 C 4,7.582 7.582,4 12,4 Z"/>
  </svg>
`);

// Edit: elements and attributes are plain objects
const svg = som.getRoot(icon);
svg.attributes.class = "icon";
som.replaceColor(icon, "red", "currentColor"); // 1

// Measure: without a browser
som.getElementBounds(svg, svg, { painted: true });
// { x: 4, y: 4, width: 16, height: 8 }

// Optimize, then trim the empty space
som.optimizeDocument(icon);
som.fitViewBox(icon); // true

som.stringify(icon);
// <svg viewBox="4 4 16 8" class="icon"><path fill="currentColor" d="m12 4c4.418 0 8 3.582 8 8H4c0-4.418 3.582-8 8-8z"/></svg>
```

Scripts and event handlers in an SVG stay in it. Before you put one from someone else into a page, sanitize it with a tool made for that.

## Learn more

The example is a small part of the library. It also works with paths, transforms, colors, ids and sprites, and the guides cover each of them with examples.

- [Guides](https://hexlabelposition.github.io/svg-model/guides/tree/): every part of the library, one page at a time
- [Release notes](https://github.com/hexlabelposition/svg-model/releases): what changed in each version
- [Issues and ideas](https://github.com/hexlabelposition/svg-model/issues): report a bug or suggest a feature
- [Architecture](./ARCHITECTURE.md): why the library is built this way
- [Contributing](./CONTRIBUTING.md): how to set up the project and run the checks
- [Security](./SECURITY.md): how to report a vulnerability

## License

[MIT](./LICENSE)
