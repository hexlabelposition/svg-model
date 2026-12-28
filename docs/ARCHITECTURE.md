# Architecture

This document records the decisions behind svg-model and the rules that keep the codebase consistent. The design of the modules that work on attribute values is in [MODULES](MODULES.md), the optimization passes are in [OPTIMIZE](OPTIMIZE.md), the measured speed, bundle sizes and optimization results are in [Benchmarks](../website/src/content/docs/benchmarks.md), and the tools, CI and releases are in [TOOLING](TOOLING.md). What the functions do for their users is on the [documentation site](../website/src/content/docs/); this document does not repeat it. When a decision changes, update it here rather than leaving it implicit in code.

svg-model is a single package, written in TypeScript and published as ESM only. It has no runtime dependencies: the parser, the serializer and the AST are its own.

## Data model

The AST is the public contract of the whole library: every module reads and writes it.

```ts
interface SvgDocument {
  type: "document";
  declaration?: SvgXmlDeclaration; // <?xml version encoding standalone?>
  children: SvgDocumentChild[]; // exactly one SvgElement among them
}

interface SvgElement {
  type: "element";
  name: string; // qualified name as written: "svg", "sodipodi:namedview"
  attributes: Record<string, string>;
  children: SvgNode[];
}

interface SvgText {
  type: "text";
  value: string;
}
interface SvgCData {
  type: "cdata";
  value: string;
}
interface SvgComment {
  type: "comment";
  value: string;
}
interface SvgInstruction {
  type: "instruction";
  target: string;
  value: string;
}
interface SvgDoctype {
  type: "doctype";
  value: string;
}

type SvgNode = SvgElement | SvgText | SvgCData | SvgComment | SvgInstruction;

type SvgDocumentChild =
  SvgElement | SvgText | SvgComment | SvgInstruction | SvgDoctype;

interface SvgXmlDeclaration {
  version: string;
  encoding?: string;
  standalone?: "yes" | "no";
}
```

Rules:

- **Attribute values are strings** with character and entity references decoded, and tabs and line breaks replaced by spaces as XML requires. Typed parsing (numbers, lengths, colors, path data) lives in the modules that need it.
- **Attribute order is the object's insertion order**, kept by `stringify()`. This is reliable because XML names cannot start with a digit.
- **Namespaces are kept as written.** Prefixes stay in names; `xmlns` declarations are ordinary attributes. Namespace URIs are not resolved; undeclared prefixes are rejected by the parser.
- **The document is an ordinary parent.** Its `children` hold the root element and the nodes around it, as in DOM and unist, so traversal treats it like any element. `getRoot()` finds the root element; a dedicated `root` field would make every traversal special-case the document.
- **The XML declaration is a field, not a node.** Set or delete `declaration` to control whether `stringify()` writes it.
- **Doctype appears only at document level; CDATA only inside elements.** The two child unions encode this.
- **No parent pointers.** The tree is plain data: it can be stored as JSON or sent to a worker. Traversal helpers pass the parent to callbacks instead.
- **Positions are optional.** Every node except the document may have a `position` with its source range, added by `parse(input, { positions: true })` ([Source positions](#source-positions)). Hand-built nodes do not need one.
- **Mutation is the default.** Editing is plain object editing (`el.attributes.fill = "red"`, `delete el.attributes.style`, splicing `children`). Helper functions mutate too. `clone(node)` makes a deep copy.
- **Mutating helpers return `void`.** Returning the node would suggest a new copy, as in immutable APIs, and invite `const b = addClass(a, "x")` with `b === a` as a surprise; nested calls are no shorter than two statements anyway. A helper returns a value only when it tells the caller something they could not see before the call, as DOM does: `toggleClass` returns whether the class is present afterwards.

New node fields may only be added as optional fields. Changing or removing an existing field is a major release.

## Module structure

One package, organized by domain folders. Each folder is treated as an internal package with an explicit public surface. Unit tests sit next to the code they test.

```text
svg-model/
├── src/
│   ├── index.ts       # the root entry: every public export, by name
│   ├── ast/           # node types, getRoot, clone, traversal, type guards
│   ├── parse/         # string → AST: parse, parseLenient, extractSvgs
│   ├── stringify/     # AST → string
│   ├── attributes/    # style, class, typed reads
│   ├── spec/          # elements and attributes per SVG version; generated/ is built by a script
│   ├── colors/        # color values, and finding them in a document
│   ├── paths/         # path data
│   ├── transforms/    # transform lists and matrices
│   ├── geometry/      # measuring and transforming path data
│   ├── shapes/        # shapes as path data
│   ├── layout/        # matrices and bounds of elements, fitViewBox
│   ├── references/    # references to ids and classes
│   ├── sprite/        # createSprite
│   ├── optimize/      # document passes and the preset
│   └── shared/        # helpers used by several modules, never exported
├── test/              # tests of the whole library, and fixtures/ with their licenses
├── scripts/           # benchmarks, bundle sizes, comparison with SVGO, package test, spec data
├── docs/              # documentation for those who change the code
└── website/           # documentation site for users, a project of its own
```

### Boundary rules

1. **A folder's `index.ts` is its public boundary.** Code outside a folder imports only from that folder's `index.ts`, never from its internal files. Enforced with `eslint-plugin-boundaries`, which also rejects any package or Node.js built-in imported from library code.
2. **Dependencies flow one way** and never form cycles:

   ```text
   shared ← ast ← parse
                ← stringify
                ← attributes ← colors
                             ← spec
          ← paths ← geometry
          ← transforms ←┘
   shared, ast, attributes, paths ← shapes
   ast ← references
   shared, ast, attributes, paths, geometry, transforms, shapes, references ← layout
   ast, attributes, shapes, references ← sprite
   shared, ast, attributes, colors, paths, transforms, geometry, references, layout ← optimize
   ```

   `paths` works on strings only and uses `shared` for the CSS `<number>` scanner it shares with the typed reads ([Attributes module](#attributes-module)), and so does `transforms` ([Transforms](MODULES.md#transforms)). `geometry` measures path segments and draws them through matrices ([Transforms](MODULES.md#transforms)), so it uses `paths` and `transforms`, and `shared` for the exact decimal sums of normalization ([Paths](MODULES.md#paths)), which a translation uses too. `shapes` reads elements and gives path segments, so it uses `ast`, `attributes` and `paths`; it is a module of its own because `paths` and `geometry` work on values only (rule 3). `layout` places and measures elements, so it uses `transforms`, `geometry`, `shapes` for their paths and lengths in user units, and `references` for the ids that `<use>` links to. `references` finds where a document refers to ids, for `prefixIds` and `removeUnusedIds`. `sprite` builds a document from others, so it uses `ast`, `references` for their names, and `attributes` and `shapes` for the size of a root. `optimize` holds the document passes over path data and transforms ([OPTIMIZE](OPTIMIZE.md)), so it uses `ast`, `paths` and `transforms`, `geometry` for `transformPath`, `attributes` for the `viewBox` and `style` of elements, and `shared` for the whitespace rules it shares with pretty printing ([Whitespace](OPTIMIZE.md#whitespace)).

   `spec` uses `attributes` for the `style` attribute; `attributes` never uses `spec`, so its helpers pull no spec data into a bundle. `colors` also uses `ast` and `shared` directly: the CSS tokenizer that `attributes` uses for `style` lives in `shared`, so `colors` reads `style` attributes and `<style>` sheets with it ([Colors](MODULES.md#colors)).

   `parse` and `stringify` never import each other. They share only `ast` and `shared`, such as the XML character rules, so either one can be used, tested and tree-shaken on its own. Code that needs both, like the round-trip tests, lives outside them in `test/`.

3. **Value-level utilities do not depend on `ast`.** Functions like `parsePath("M0 0 L10 10")` or `parseColor("#fff")` work on strings, so they are usable with framework props, DOM attributes or any other source. AST-level functions (`replaceColor(doc, …)`) are built on top of them.
4. **`shared/` is never exported**, directly or through re-exports.
5. **A future separate package** is extracted from a folder into a workspace only when it needs its own dependencies or release cycle.

## Public API

- `svg-model` is the only entry point and exports the whole public API.
- `src/index.ts` lists every export by name. A module may also export functions for other modules, and `export *` would make those public; ESLint rejects it there. A new public function is added to the `index.ts` of its module and to `src/index.ts`.
- `package.json` `exports` lists exactly `.` and `./package.json`; tsdown builds one entry (`platform: "neutral"`, `target: "es2022"`, ESM, `.d.ts`).
- Core exports: `parse`, `parseLenient`, `extractSvgs`, `stringify`, `getRoot`, `clone`, `SvgParseError` and all node types.
- Options only where needed. Each function takes its data; an option is added as an optional last argument when a use needs it, which is not a breaking change ([Options](#options)). `parse` takes `positions`.

### Single entry point

Modules are not published as subpath exports such as `svg-model/spec` or `svg-model/paths`. Bundlers already drop what is not imported, so subpaths would not make bundles smaller; they would only add import paths to choose from and entries to keep stable, since removing or renaming a subpath is a breaking change. These rules keep the single entry point workable:

1. Export names are unique across the library, because the root entry point re-exports every module: `parsePath` and `parseColor`, not two functions named `parse`.
2. Modules have no side effects at import time and no shared state that changes a result, so unused code is tree-shaken and every call gives the same result for the same input. The one kind of state allowed is a bounded cache of a pure check, which cannot change a result: `stringify` keeps up to 1,024 names it found valid, since documents repeat a few names many times, and a cache per call costs more than it saves on small icons. Top-level values are built from literals only: `new Map([…])` and `new Set([…])` of literals are fine, but no other calls, such as `[…].map(…)`. Bundlers know the first kind has no side effects and drop it when unused; they cannot tell that of an arbitrary call, so they keep it, and everything it uses, in every bundle, even one that imports only `parse` (checked with Bun 1.4 and rolldown).

The one possible exception is a React integration, an open question: adding an entry point or a package is not a breaking change. It would need `react` as a peer dependency, which the main entry point cannot have, so it would be a separate entry point, `svg-model/react`, or a separate package ([Module structure](#module-structure), rule 5). That choice is made if the integration is added.

### Namespace export (deferred)

A namespace export like zod's `z` was planned:

```ts
import { s } from "svg-model";

const document = s.parse(input);
```

It is deferred because it breaks tree-shaking. A measurement before v1.0 compared gzipped bundles of one call, `parse` (5.0 kB alone) and `minifyPath` (2.3 kB alone), with Bun 1.4, esbuild 0.28, Rolldown 1.3 (used by Vite), Rollup 5 and webpack 5:

- **tsdown builds `s` as an object.** It turns `export * as s` into an object that holds all exports, with one file or with `--unbundle`, and no bundler drops unused properties of an object: `s.parse` gives 30 kB, the whole library, in Bun, esbuild, Rolldown and Rollup.
- **esbuild keeps a re-exported namespace whole.** With `export * as s` written by hand, as zod ships it, Bun, Rolldown, Rollup and webpack drop what is not used, but esbuild still bundles all 30 kB. The build cannot fix this: the application picks the bundler.
- **`import * as s from "svg-model"` already works.** A namespace that the application imports itself is tree-shaken by all five bundlers, with the same sizes as named imports, and gives the same `s.` completion. [Getting started](../website/src/content/docs/getting-started.md#parse-edit-write) shows it.

So named exports stay the only API. Adding `s` later is a new export, not a breaking change, so it can come in any later release. It is reconsidered when esbuild drops unused members of a re-exported namespace; the JavaScript build would then emit `export * as s` as written, with `tsc` or a hand-written file, not through tsdown.

- Every exported function has an explicit return type and TSDoc comment.
- Every build is validated with publint and arethetypeswrong (`esm-only` profile, `error` level).

## Parsing and serialization

### Parsing (`parse` module)

Behavior, error codes and limits: [Parsing and writing](../website/src/content/docs/guides/parsing.md).

- Input is a string; streaming is out of scope.
- **Strict.** Only well-formed XML is accepted. `extractSvgs` reads SVG in HTML.
- **Any root element.** Telling whether a document is SVG needs namespace and element data, so it belongs to `spec`.
- **Errors.** Existing codes change only in major releases; new codes may appear in minor ones; message text may change at any time.
- **Resource limits.** External entities are never loaded. Input length (64 Mi chars), nesting depth (1,024), entity expansions (10,000, nested ones included) and expanded text length (1 Mi chars in total) are limited; predefined entities and character references do not count. The limits are fixed for now ([Deferred options](#deferred-options)).
- **Entities.** Text entities of the internal DTD subset are expanded, because Adobe Illustrator uses them. The DTD is otherwise not interpreted: no parameter entities, no `<!ATTLIST>` defaults.

### Source positions

`parse(input, { positions: true })` adds a `position` to every node, described in [Source positions](../website/src/content/docs/guides/parsing.md#source-positions).

- **Ranges.** An element covers its start tag, content and end tag; text covers the text as written, before references are decoded. Siblings cover the input between them without gaps; the XML declaration is a field, not a node, and has no position.
- **Off by default.** Without the option the tree has no `position` fields, and parsing is as fast as before: points are computed only when asked for, scanning the input once.
- **`parseLenient` does not take it.** Repaired markup has no source range of its own, such as an element closed by a later end tag. Positions there can come when a use needs them.

### Lenient parsing (`parseLenient`)

`parseLenient(input)` reads markup that `parse` rejects, such as SVG written by hand or by tools that do not produce well-formed XML.

- **Guarantee.** The result is always a tree that `stringify` writes and `parse` reads back unchanged, and `parseLenient` reads that output back unchanged too. Well-formed input gives the same tree as `parse`; the corpus test checks this for every file and icon.
- **A separate function**. Repairing needs code that `parse` does not: as an option of `parse`, it would be in every bundle that parses. `parseLenient` reuses the readers of `parse` for references, the doctype and the XML declaration, and a bundle of `parse` alone is unchanged. Its size is in [Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes).
- **Repairs.** What is repaired, and how, is listed in [What is repaired](../website/src/content/docs/guides/parsing.md#what-is-repaired). The choices behind it:
  - `xlink` and `svg` are declared with their namespaces, other prefixes with `urn:svg-model:undeclared:prefix`. Of two attributes with the same local name in the same namespace, the first is kept.
  - There is no table of HTML entities: it has over 2,000 names.
  - A quoted value without its closing quote ends at the next `>`, and an unquoted one at whitespace or `>`. Of repeated attributes the first is kept, as in HTML.
  - An end tag closes the innermost open element of its name and the elements inside it.
  - An unterminated CDATA section becomes text, since written back as CDATA a value ending with `]` would read back shorter.
  - A doctype is read in any case; a malformed one, or one after the root, is dropped with its entities.
  - Characters not allowed in XML, lone surrogates included, become U+FFFD before parsing, so offsets in errors still point into the input. In a name, U+FFFD is a valid name character and stays in it.
- **Not relaxed.** All resource limits apply, and declared entities are expanded as `parse` expands them, so an entity that contains markup or a malformed reference still throws.
- **Report of repairs**. `onRepair` gets stable codes, listed at `SvgRepairCode`.
  - Input that `parse` accepts has no repairs, and input that it rejects has at least one. Property tests check both on random markup and damaged files, and the corpus test the first.
  - The calls come after parsing, and not at all when `parseLenient` throws. So the result is complete, and lines are counted in one pass.
  - There is no message: a program shows its own, in the language of its user.

### Extracting from HTML (`extractSvgs`)

`extractSvgs(html)` returns the `<svg>` elements written in an HTML page, each as a document with its `position` in the page. Behavior: [Find SVG in HTML](../website/src/content/docs/guides/parsing.md#find-svg-in-html).

- **Read as HTML,** not repaired as XML, by the rules a browser has for SVG in a page: names in any case get their SVG spelling, comments end at `--!>` too, and a `<div>` or the end tag of an element around ends an `<svg>` that is not closed.
- **Guarantee.** `stringify` writes each document and `parse` reads it back unchanged, as for `parseLenient`. For that, `xmlns` and `xmlns:xlink` are declared, HTML in a `<foreignObject>`, `<desc>` or `<title>` gets its own `xmlns`, and attributes and elements with a name XML does not allow are dropped.
- **Put back.** Read as HTML again, what `stringify` writes gives the same tree, except for an `<svg>` with HTML in it.
- **HTML inside an `<svg>`** is read in a simple way: void elements, end tags that may be left out, and elements that hold only text. Not read as in a browser are formatting that is closed out of order, and content that is misplaced in a table.
- **One difference on purpose.** After `<foreignObject><div></svg>`, a browser takes the rest of the page into the `<svg>`. Here the end tag closes it.
- **Entities.** 32 common names and numbers. All 2,231 would be larger than the rest of the function.
- **A separate function,** so that `parse` and `parseLenient` do not grow.
- **Tests.** In the three browsers, 2,000 random pages per run give the trees of `DOMParser`.

### Serialization (`stringify` module)

Behavior: [Write](../website/src/content/docs/guides/parsing.md#write).

- Works on any tree that matches the AST types, whether it came from `parse()` or was built by hand, and writes it as it is by default.
- **Pretty printing.** Element-only content is indented in place of the whitespace-only text there. Content where whitespace may be drawn or read is written as it is, descendants included, by the rules of `removeFormattingWhitespace` ([Whitespace](OPTIMIZE.md#whitespace)). So `removeFormattingWhitespace` gives the same tree for a document and for its pretty output read back, in documents it does not leave alone, and pretty output formats to itself; the corpus and property tests check both. `indent` without `pretty` is ignored.
- Characters that `parse()` would normalize are written as character references: `\r` in text, and tab, `\n` and `\r` in attribute values.
- **Output always reads back.** Every character is checked to be allowed in XML, and anything that cannot be written so that `parse()` returns the same tree throws a `TypeError`: invalid names, `--` in a comment, `]]>` in CDATA, `?>` in a processing instruction, `\r` where it cannot be escaped, non-whitespace text outside the root element, or a document without exactly one root element. Namespace prefixes are not checked.

### Round-trip guarantee

- For any document from `parse()`, `parse(stringify(doc))` is deeply equal to `doc`.
- Kept: element order, text including whitespace, comments, CDATA, processing instructions, the XML declaration, DOCTYPE, namespaces, attribute order, unknown elements and attributes.
- Normalized: quote style, entity spelling and whitespace inside tags.

### Options

`parse` takes `positions` ([Source positions](#source-positions)) and `stringify` takes `pretty` and `indent`; no other function takes options yet. Every option has this form, for every function alike:

- One `options` object as the optional last argument: `parse(input, options?)`.
- Every field is optional, and `{}` gives the same result as no argument.
- Field names are camelCase, such as `maxDepth`, and mean the same in every function that takes them.

#### Deferred options

Adding an option is not a breaking change. The candidates, and what would bring each back:

- **Trimming whitespace-only text** (`parse`). Removing text changes the tree and can change rendering, so it is an optimization pass of its own, `removeFormattingWhitespace` ([Whitespace](OPTIMIZE.md#whitespace)), run after `parse`. Neither an option nor a separate function such as `parseTrimmed` is added: whether whitespace may go depends on the whole document, a `<script>`, an event handler or `:empty` anywhere in it, so the parser could only collect the text nodes and decide at the end, with a second copy of the parse loop and of the rules; and the pass also works after `parseLenient` and on trees built by hand. Run after `parse`, the pass adds 15–20% to its time on the icon sets and the 1.1 MB sprite, against 5–11% for any walk over the fresh tree that reads the attribute names, as the check for event handlers must, so a function in the parser would save about 10–15 percentage points. Returns when a real use, such as a build of thousands of icons, needs that time.
- **Configurable limits** (`parse`, `parseLenient`). The fixed limits leave a wide margin over real files: measured for svg-serde on 16,904 files (icon sets, KDE Oxygen icons from Inkscape and Illustrator, the W3C SVG 1.1 test suite and large Wikimedia Commons maps), the deepest nesting is 13 levels and Illustrator files expand at most 7 entity references into 242 characters, while 99.9% of files are below 3.2M characters. A lower input limit is a check of `input.length` before parsing; lower depth and entity limits are not needed, since the defaults already stop the attacks they are for. The one case the fixed limits rule out is a trusted file over 64 Mi characters: one Wikimedia map has 90.8M. Returns, as options with the same names in both functions, such as `maxInputLength`, when a real use needs to parse such files.

### Performance rules

- No intermediate token arrays where a single pass works, no repeated parsing within one operation chain.
- Search with native code, not character loops in JavaScript: `indexOf()` and `includes()` find the next delimiter, and one regular expression pass checks that every character of the input or of a value is allowed in XML. Engines run both with vectorized code, several times faster than testing each character. Regular expressions do not parse markup: they only find characters.
- `parse` and `stringify` are benchmarked separately. Benchmarks measure the built `dist/`, the same entry point consumers use. Claims about speed in docs must come from the benchmark suite.

## Attributes module

Because attributes are already a plain object, `attributes` must add behavior that plain access does not give, not wrap `el.attributes[name]` in functions. v0.1 contains helpers for the `style` and `class` attributes. Mutating helpers return `void`, except `toggleClass`. Behavior: [Attributes](../website/src/content/docs/guides/attributes.md).

### `style` attribute

- **Value level** (rule 3 in [Module structure](#module-structure), no `ast` import): `parseStyle` and `stringifyStyle`. Declarations are split with a small CSS tokenizer, so `;` and `:` inside strings, `url(…)` and comments do not break them. Values are kept as written, including `!important` and comments inside them.
- **Element level:** `getStyleProperty`, `setStyleProperty`, `removeStyleProperty`. Only the affected declaration is rewritten; other declarations, their order, comments and spacing stay as they are.
- **Duplicates** follow CSS: an `!important` declaration wins over any later one that is not. `set` writes into the last one and removes the earlier ones, so the new value is the only one left.
- **Written declarations always read back.** An empty value, or one that does not close its strings, comments and brackets or contains a top-level `;`, throws a `TypeError`, so it cannot swallow the declarations after it.

### `class` attribute

The semantics are those of DOM `classList`. An unchanged list is not rewritten; a changed one is written with single spaces and without duplicates.

### Typed reads

Typed reads parse attribute values that are numbers, lengths and similar simple kinds. Each kind has a value-level parser and an element-level reader that parses one attribute with it ([Module structure](#module-structure), rule 3); they are listed in [Typed values](../website/src/content/docs/guides/attributes.md#typed-values).

- **`undefined` for missing and invalid values,** like `getStyleProperty`, so reading a document from any source never throws, as browsers ignore an invalid attribute. Plain access (`el.attributes[name]`) tells the two apart.
- **By syntax, not by spec.** The readers parse any attribute and do not check that the spec gives it that kind: `getLength(el, "fill")` parses `fill` as a length. So `attributes` does not depend on `spec` and pulls no spec data into a bundle; the spec types ([Spec data](MODULES.md#spec-data)) tell which reader fits an attribute.
- **Grammar.** Numbers follow CSS `<number>`; one too large to be finite is invalid. An `e` that no digits follow ends the number, so `1em` is a length. SVG whitespace (space, tab, line feed, form feed, carriage return) around a value is ignored.
- **Units are kept, not converted.** The CSS length units are read, which SVG 2 allows; percentages and relative units need a viewport or font size the attribute does not have.
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): the readers use no spec data, and a bundle of `parse` alone does not change.
- **Spec rules that are part of the syntax** are applied: `number-optional-number` with one number is that number twice, a `viewBox` with a negative width or height is invalid, and `preserveAspectRatio` keywords are case-sensitive and may start with SVG 1.1's `defer`.

### Presentation values

`getPresentationValue` ([Style](../website/src/content/docs/guides/attributes.md#style)) lives in `spec`, because telling a presentation attribute from any other is spec data.

- **Only real presentation attributes count:** those in the presentation group, or the element's own, such as `cx` on `circle` in SVG 2. An attribute on an unknown or prefixed element does not count; a declaration in `style` always does, for any property.
- **Only the element.** The colors module does not compute inheritance either ([Colors](MODULES.md#colors)). `source` says where a value is written, so a caller can change it in the same place.

### Deferred

- **Bulk operations across a tree** (rename, remove or set an attribute on every matching element) are not added: with `findAll` they are a one-line loop over plain objects, so a helper would only wrap plain access.

## Compatibility

- svg-model works with SVG/XML markup. It does not parse JSX: JSX attributes can contain arbitrary JavaScript expressions.
- No DOM APIs are used in `src/`. Browser support means "runs in a browser", not "integrates with live DOM nodes".
- Node.js ≥ 22 is the minimum. Bun is tested from 1.2.23, and Deno in its latest 2.x version.

## Non-goals

- Rendering, canvas or editor UI.
- Parsing JSX/TSX.
- Sanitizing SVG. Parsed documents keep scripts, event handlers and external references and must not be injected into a page as is.
- Interpreting the DTD beyond text entities, or resolving namespace URIs.
- Every optimization SVGO has: passes are added one at a time, each safe on its own ([OPTIMIZE](OPTIMIZE.md)).
- Complete coverage of the SVG specification: modules cover attribute values one kind at a time ([MODULES](MODULES.md)).
