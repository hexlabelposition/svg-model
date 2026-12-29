---
title: Parsing and writing
description: Read well-formed and broken SVG, find SVG in HTML, and write it back.
sidebar:
  order: 2
---

## Parse

`parse` accepts only well-formed XML. Element order, text, comments, CDATA, processing instructions, the doctype, namespaces, attribute order and unknown elements all survive `parse` → `stringify`:

```ts
import * as som from "svg-model";
// or: import { parse, stringify } from "svg-model";

som.stringify(
  som.parse('<!-- logo --><svg><my:icon xmlns:my="urn:my"/></svg>'),
);
// <!-- logo --><svg><my:icon xmlns:my="urn:my"/></svg>
```

What is kept is the tree, not the exact source: quote style, the spelling of entities and whitespace inside tags are normalized.

The root can be any element, such as `<symbol>` or `<svg:svg>`: `parse` checks that the input is XML, not that it is SVG. Text entities declared in the doctype, which Illustrator writes, are expanded.

## Errors

Anything that is not well-formed throws an `SvgParseError`, with a stable `code` and the `line`, `column` and `offset` of the problem:

```ts
import * as som from "svg-model";
// or: import { SvgParseError } from "svg-model";

let code;
try {
  som.parse("<svg>&nbsp;</svg>");
} catch (error) {
  if (error instanceof som.SvgParseError) code = error.code;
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

`line` and `column` start at 1, and columns and offsets count UTF-16 code units, like string indexes. Codes change only in a major version, though a minor one may add some. The text of the message may change at any time.

The limits and the refusal to load external entities bound what a hostile file can do to the parser. They do not make its content safe: a `<script>` or an event handler in it stays, so do not put SVG from others into a page without sanitizing it.

## Repair broken markup

`parseLenient` reads markup that is not well-formed, such as attributes without quotes, elements that are not closed, `&nbsp;`, or `xlink:href` without its namespace. The result is written as well-formed XML:

```ts
import * as som from "svg-model";
// or: import { parseLenient } from "svg-model";

som.stringify(som.parseLenient('<svg width=24><use xlink:href="#icon"></svg>'));
// <svg width="24" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#icon"/></svg>
```

`onRepair` reports each change, for example to show it on import:

```ts
import * as som from "svg-model";
// or: import { type SvgRepair } from "svg-model";

const repairs: som.SvgRepair[] = [];
som.parseLenient("<svg><g></svg>", {
  onRepair: (repair) => repairs.push(repair),
});
repairs;
// [{ code: "UNCLOSED_ELEMENT", name: "g", line: 1, column: 6, offset: 5 }]
```

### What is repaired

| Code                  | Problem                                                     | Result                                                          |
| --------------------- | ----------------------------------------------------------- | --------------------------------------------------------------- |
| `UNCLOSED_ELEMENT`    | An element has no end tag                                   | It is closed with the element around it, or at the end          |
| `UNMATCHED_END_TAG`   | An end tag closes no element                                | It is skipped                                                   |
| `UNDECLARED_PREFIX`   | A namespace prefix is not declared                          | It is declared on the root, and reported where it is used first |
| `UNDEFINED_ENTITY`    | A reference such as `&nbsp;`                                | It stays as text                                                |
| `INVALID_REFERENCE`   | A `&` alone, or a reference to a character XML forbids      | The `&` stays as text, the character becomes U+FFFD             |
| `INVALID_CHARACTER`   | A character XML forbids                                     | It becomes U+FFFD                                               |
| `INVALID_ATTRIBUTE`   | No value, no quotes, no space before it, or a `<` in it     | It is read, with `""` for no value                              |
| `DROPPED_ATTRIBUTE`   | A repeated attribute, or an invalid name or namespace       | It is dropped, so of repeated ones the first stays              |
| `UNTERMINATED_MARKUP` | A comment, CDATA section, instruction or tag does not end   | It runs to the end of the input; CDATA becomes text             |
| `INVALID_COMMENT`     | A comment with `--` in it                                   | It is written as `- -`                                          |
| `INVALID_TEXT`        | A `<` that starts no markup, or a `]]>`                     | It stays as text                                                |
| `INVALID_MARKUP`      | A mistake in a doctype, declaration, instruction or end tag | It is read anyway                                               |
| `DROPPED_MARKUP`      | One of these that cannot be read                            | It is dropped                                                   |
| `DROPPED_CONTENT`     | Text or an element outside of the root, which is the first  | It is dropped with everything in it, and reported once          |

One problem may be reported as more than one repair. The calls come after parsing, in the order of the input. Input that `parse` accepts gives the same tree and no repairs.

### What still throws

External entities and the limits are checked as in `parse`, and so are entities with markup in them. Input without any element throws `MISSING_ROOT`.

`parseLenient` does not take `positions`.

## Find SVG in HTML

`extractSvgs` finds the `<svg>` elements in an HTML page and reads them as a browser does, with names in any case and without namespaces. Each comes with its place in the page, so you can put it back:

```ts
import * as som from "svg-model";
// or: import { extractSvgs } from "svg-model";

const html = '<p>Icon: <svg viewbox="0 0 9 9"><path d=M0,0H9 /></svg></p>';
const [icon] = som.extractSvgs(html);
som.stringify(icon!.document);
// <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0,0H9"/></svg>

som.optimizeDocument(icon!.document);
const page =
  html.slice(0, icon!.position.start.offset) +
  som.stringify(icon!.document) +
  html.slice(icon!.position.end.offset);
```

- **Where it looks.** An `<svg>` in a comment, a `<script>`, a `<style>` or an attribute is not one.
- **The result is XML.** The namespaces are declared, and attributes with a name XML does not allow, such as `@click`, are dropped.
- **Entities.** Numbers and 32 common names, such as `&nbsp;` and `&copy;`, are decoded. Others stay as text.
- **`onRepair`** works as in `parseLenient`, for what a browser repairs. What HTML allows, such as attributes without quotes, is not reported.
- **HTML in a `<foreignObject>`** is read in a simpler way than in a browser. Do not put such an `<svg>` back as XML: an empty `<div/>` is a start tag in HTML.
- **Not included:** the styles of the page, symbols from another `<svg>`, and SVG in files or `data:` addresses.

## Source positions

With `positions: true`, every node gets its range in the source, for example to highlight an element in a code editor:

```ts
import * as som from "svg-model";

const source = '<svg>\n  <rect width="10"/>\n</svg>';
const [, rect] = som.getRoot(som.parse(source, { positions: true })).children;
const { start, end } = rect!.position!;

start; // { line: 2, column: 3, offset: 8 }
source.slice(start.offset, end.offset);
// <rect width="10"/>
```

`end` is the character after the node. Positions describe the source that was parsed: they are not updated when the tree changes, `clone` copies them, and `stringify` ignores them.

## Write

`stringify` writes a document. `pretty: true` puts each element on its own line, indented by `indent` spaces, 2 by default. Whitespace that may be drawn, as in `<text>`, stays as it is:

```ts
som.stringify(som.parse("<svg><g><rect/></g><text> a </text></svg>"), {
  pretty: true,
});
// <svg>
//   <g>
//     <rect/>
//   </g>
//   <text> a </text>
// </svg>
```

Whitespace also stays in `<style>`, `<script>`, `<title>`, `<desc>`, `<metadata>` and `<foreignObject>`, under `xml:space="preserve"`, and next to other text.

You can pass a document or a single node, parsed or built by hand. Text and attribute values are escaped, so put plain characters in the tree:

```ts
const label = som.createElement("text", { "data-note": 'a "b"' }, ["1 < 2"]);
som.stringify(label);
// <text data-note="a &quot;b&quot;">1 &lt; 2</text>
```

`parse` reads back what `stringify` writes for a document. For a tree that XML cannot express, such as an invalid name or a comment with `--`, it throws a `TypeError`. Two things to know when you change a tree by hand:

- **Prefixes are not checked.** If you use one, such as `xlink:href`, declare it with `xmlns:xlink` on the element or above it, or `parse` throws `UNDECLARED_PREFIX`.
- **A single node is only a part of a document:** text or a comment on its own is written, but `parse` needs a root element.

To write as few characters as possible, see [Optimization](../optimization/).
