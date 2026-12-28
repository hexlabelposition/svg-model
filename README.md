# svg-model

Parse, edit, measure and optimize SVG as plain objects, in any JavaScript runtime. No dependencies, and a bundle contains only the functions you import.

**[Documentation](https://hexlabelposition.github.io/svg-model/)** · [Getting started](https://hexlabelposition.github.io/svg-model/getting-started/) · [Benchmarks](https://hexlabelposition.github.io/svg-model/benchmarks/)

```sh
npm install svg-model
```

```ts
import { optimizeDocument, parse, replaceColor, stringify } from "svg-model";

const icon = parse(
  '<svg viewBox="0 0 24 24"><path fill="red" d="M 4 4 L 20 4 L 20 20 Z"/></svg>',
);

replaceColor(icon, "red", "currentColor");
optimizeDocument(icon);

stringify(icon);
// <svg viewBox="0 0 24 24"><path fill="currentColor" d="m4 4h16v16z"/></svg>
```

> **0.x:** until 1.0, any minor release may change the API.

To work on svg-model itself, start with [CONTRIBUTING](./CONTRIBUTING.md) and [ARCHITECTURE](./ARCHITECTURE.md). To report a vulnerability, see [SECURITY](./SECURITY.md).

[MIT](./LICENSE)
