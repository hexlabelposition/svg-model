---
title: Parsing and writing
description: Read well-formed and broken SVG, find SVG in HTML, and write it back.
sidebar:
  order: 2
---

## Parse

`parse` accepts only well-formed XML. Element order, text, comments, CDATA, processing instructions, the doctype, namespaces, attribute order and unknown elements all survive `parse` → `stringify`:

```ts
import { parse, stringify } from "svg-model";

stringify(parse('<!-- logo --><svg><my:icon xmlns:my="urn:my"/></svg>'));
// <!-- logo --><svg><my:icon xmlns:my="urn:my"/></svg>
```

What is kept is the tree, not the exact source: quote style, the spelling of entities and whitespace inside tags are normalized.

## Errors

Anything that is not well-formed throws an `SvgParseError`, with a stable `code` and the `line`, `column` and `offset` of the problem:

```ts
import { SvgParseError } from "svg-model";

let code;
try {
  parse("<svg>&nbsp;</svg>");
} catch (error) {
  if (error instanceof SvgParseError) code = error.code;
}
code; // "UNDEFINED_ENTITY"
```

| Code                             | Reason                                                      |
| -------------------------------- | ----------------------------------------------------------- |
| `MALFORMED_XML`                  | The input is not well-formed XML                            |
| `MISSING_ROOT`                   | There is no root element                                    |
| `UNDECLARED_PREFIX`              | A namespace prefix is not declared                          |
| `UNDEFINED_ENTITY`               | An entity such as `&nbsp;` is not declared                  |
| `EXTERNAL_ENTITY`                | An entity points to an external one, which is never loaded  |
| `UNSUPPORTED_ENTITY`             | An entity has markup, or the doctype has parameter entities |
| `MAX_INPUT_LENGTH_EXCEEDED`      | The input is longer than 64 Mi characters                   |
| `MAX_DEPTH_EXCEEDED`             | Elements are nested deeper than 1,024 levels                |
| `MAX_ENTITY_EXPANSIONS_EXCEEDED` | Entities are expanded more than 10,000 times                |
| `MAX_EXPANDED_LENGTH_EXCEEDED`   | Entities expand to more than 1 Mi characters                |

The limits and the refusal to load external entities bound what a hostile file can do to the parser. They do not make its content safe: a `<script>` or an event handler in it stays, so do not put SVG from others into a page without sanitizing it.

## Repair broken markup

`parseLenient` reads markup that is not well-formed, such as attributes without quotes, elements that are not closed, `&nbsp;`, or `xlink:href` without its namespace. The result is written as well-formed XML:

```ts
import { parseLenient } from "svg-model";

stringify(parseLenient('<svg width=24><use xlink:href="#icon"></svg>'));
// <svg width="24" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#icon"/></svg>
```

`onRepair` reports each change, for example to show it on import:

```ts
import { type SvgRepair } from "svg-model";

const repairs: SvgRepair[] = [];
parseLenient("<svg><g></svg>", { onRepair: (repair) => repairs.push(repair) });
repairs;
// [{ code: "UNCLOSED_ELEMENT", name: "g", line: 1, column: 6, offset: 5 }]
```

External entities and the limits are checked as in `parse`.

## Find SVG in HTML

`extractSvgs` finds the `<svg>` elements in an HTML page and reads them as a browser does, with names in any case and without namespaces. Each comes with its place in the page, so you can put it back:

```ts
import { extractSvgs, optimizeDocument } from "svg-model";

const html = '<p>Icon: <svg viewbox="0 0 9 9"><path d=M0,0H9 /></svg></p>';
const [icon] = extractSvgs(html);
stringify(icon!.document);
// <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0,0H9"/></svg>

optimizeDocument(icon!.document);
const page =
  html.slice(0, icon!.position.start.offset) +
  stringify(icon!.document) +
  html.slice(icon!.position.end.offset);
```

## Source positions

With `positions: true`, every node gets its range in the source, for example to highlight an element in a code editor:

```ts
import { getRoot } from "svg-model";

const source = '<svg>\n  <rect width="10"/>\n</svg>';
const [, rect] = getRoot(parse(source, { positions: true })).children;
const { start, end } = rect!.position!;

start; // { line: 2, column: 3, offset: 8 }
source.slice(start.offset, end.offset);
// <rect width="10"/>
```

Positions describe the source that was parsed. They are not updated when the tree changes.

## Write

`stringify` writes a document. `pretty: true` puts each element on its own line, indented by `indent` spaces, 2 by default. Whitespace that may be drawn, as in `<text>`, stays as it is:

```ts
stringify(parse("<svg><g><rect/></g><text> a </text></svg>"), { pretty: true });
// <svg>
//   <g>
//     <rect/>
//   </g>
//   <text> a </text>
// </svg>
```

To write as few characters as possible, see [Optimization](../optimization/).
