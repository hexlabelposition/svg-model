# Architecture

This document records the decisions behind svg-model and the rules that keep the codebase consistent. What the functions do for their users is on the [documentation site](website/src/content/docs/), with the measured speed and sizes in [Benchmarks](website/src/content/docs/benchmarks.md); this document does not repeat it. The tools, CI and releases are in [CONTRIBUTING](CONTRIBUTING.md). When a decision changes, update it here rather than leaving it implicit in code.

svg-model is a single package, written in TypeScript and published as ESM only. It has no runtime dependencies: the parser, the serializer and the AST are its own.

- [Data model](#data-model)
- [Module structure](#module-structure)
- [Public API](#public-api)
- [Parsing and serialization](#parsing-and-serialization)
- [Attributes module](#attributes-module)
- [Modules](#modules): [Spec data](#spec-data), [Colors](#colors), [Paths](#paths), [Geometry](#geometry), [Transforms](#transforms), [Shapes](#shapes), [Layout](#layout), [References](#references), [Sprites](#sprites)
- [Optimization](#optimization)
- [Compatibility](#compatibility)
- [Non-goals](#non-goals)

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
└── website/           # documentation site for users, a project of its own
```

### Boundary rules

1. **A folder's `index.ts` is its public boundary.** Code outside a folder imports only from that folder's `index.ts`, never from its internal files. Enforced with `eslint-plugin-boundaries`, which also rejects any package or Node.js built-in imported from library code.
2. **Dependencies flow one way** and never form cycles:

   ```text
   shared ← ast ← parse
                ← stringify
                ← attributes ← spec
          ← paths ← geometry
          ← transforms ←┘
   shared, ast, attributes, paths ← shapes
   shared, ast ← references
   shared, ast, attributes, references ← colors
   shared, ast, attributes, paths, geometry, transforms, shapes, references ← layout
   ast, attributes, shapes, references ← sprite
   shared, ast, parse, stringify, attributes, colors, paths, transforms, geometry, references, layout ← optimize
   ```

   `paths` works on strings only and uses `shared` for the CSS `<number>` scanner it shares with the typed reads ([Attributes module](#attributes-module)), and so does `transforms` ([Transforms](#transforms)). `geometry` measures path segments and draws them through matrices ([Transforms](#transforms)), so it uses `paths` and `transforms`, and `shared` for the exact decimal sums of normalization ([Paths](#paths)), which a translation uses too. `shapes` reads elements and gives path segments, so it uses `ast`, `attributes` and `paths`; it is a module of its own because `paths` and `geometry` work on values only (rule 3). `layout` places and measures elements, so it uses `transforms`, `geometry`, `shapes` for their paths and lengths in user units, and `references` for the ids that `<use>` links to. `references` finds where a document refers to ids, for `prefixIds` and `removeUnusedIds`. `sprite` builds a document from others, so it uses `ast`, `references` for their names, and `attributes` and `shapes` for the size of a root. `optimize` holds the document passes over path data and transforms ([Optimization](#optimization)), so it uses `ast`, `paths` and `transforms`, `geometry` for `transformPath`, `attributes` for the `viewBox` and `style` of elements, and `shared` for the whitespace rules it shares with pretty printing ([Whitespace](#whitespace)). Only `optimizeSvgString` uses `parse` and `stringify`, so a bundle of the passes holds neither.

   `spec` uses `attributes` for the `style` attribute; `attributes` never uses `spec`, so its helpers pull no spec data into a bundle. `colors` also uses `ast` and `shared` directly: the CSS tokenizer that `attributes` uses for `style` lives in `shared`, so `colors` reads `style` attributes and `<style>` sheets with it ([Colors](#colors)). It uses `references` to find what a mask is drawn with ([One color for all](#one-color-for-all)).

   A helper goes to the lowest module that has what it needs: one for strings and numbers, such as the center form of arcs, to `shared`, which knows no node types, and one for any elements, such as `listElements`, to `ast`.

   `parse` and `stringify` never import each other. They share only `ast` and `shared`, such as the XML character rules, so either one can be used, tested and tree-shaken on its own. Code that needs both lives outside them: `optimizeSvgString` in `optimize`, and the round-trip tests in `test/`.

3. **Value-level utilities do not depend on `ast`.** Functions like `parsePath("M0 0 L10 10")` or `parseColor("#fff")` work on strings, so they are usable with framework props, DOM attributes or any other source. AST-level functions (`replaceColor(doc, …)`) are built on top of them.
4. **`shared/` is never exported**, directly or through re-exports.
5. **A future separate package** is extracted from a folder into a workspace only when it needs its own dependencies or release cycle.

## Public API

- `svg-model` is the only entry point and exports the whole public API.
- `src/index.ts` lists every export by name. A module may also export functions for other modules, and `export *` would make those public; ESLint rejects it there. A new public function is added to the `index.ts` of its module and to `src/index.ts`.
- `package.json` `exports` lists exactly `.` and `./package.json`; tsdown builds one entry (`platform: "neutral"`, `target: "es2022"`, ESM, `.d.ts`).
- Core exports: `parse`, `parseLenient`, `extractSvgs`, `stringify`, `getRoot`, `clone`, `SvgParseError` and all node types.
- Options only where needed. Each function takes its data; an option is added as an optional last argument when a use needs it, which is not a breaking change ([Options](#options)). `parse` takes `positions`.

### Function names

A name tells what a function works on and whether it changes it, so that two functions with similar names cannot be confused:

- **The input is in the name** where the verb alone does not tell it: `getPathBounds` takes path data, `getElementBounds` an element, `optimizeDocument` a document.
- **`parse…` reads a string, `stringify…` writes one,** and `minify…` of one value returns its shortest string.
- **`get…` changes nothing.** `getNumber` reads an attribute of an element, `parseNumber` a string.
- **`All` means everything in the tree,** where a function for one value or element exists too: `minifyPath` returns a string, `minifyAllPaths` changes every path of a document. The two never differ by a plural `s` alone. The one exception is `removeElements`, since `removeAllElements` would read as removing every element; it takes a test where `removeElement` takes an element, so TypeScript finds a mix-up.
- **`is…`, `has…` and `can…` return a boolean** and change nothing. Where a document may not tell the answer, there is no such function, since `false` would hide that.
- **Plain words** rather than jargon: `applyTransformsToPaths`, not "bake".

### Quick functions

A quick function does in one call what takes several others, such as `optimizeSvgString` for `parse`, `optimizeDocument` and `stringify`.

- **When to add one.** It replaces at least three steps of a common task, or takes away a step that is easy to get wrong. Otherwise the API would grow with every pair of functions.
- **Built on the others.** The separate functions stay public, for whoever needs something in between, and give the same result.
- **No flags for steps.** An option that turns a step on would put that step in every bundle, and choosing steps is what the separate functions are for.

### Single entry point

Modules are not published as subpath exports such as `svg-model/spec` or `svg-model/paths`. Bundlers already drop what is not imported, so subpaths would not make bundles smaller; they would only add import paths to choose from and entries to keep stable, since removing or renaming a subpath is a breaking change. These rules keep the single entry point workable:

1. Export names are unique across the library, because the root entry point re-exports every module: `parsePath` and `parseColor`, not two functions named `parse`.
2. Modules have no side effects at import time and no shared state that changes a result, so unused code is tree-shaken and every call gives the same result for the same input. The one kind of state allowed is a bounded cache of a pure check, which cannot change a result: `stringify` keeps up to 1,024 names it found valid, since documents repeat a few names many times, and a cache per call costs more than it saves on small icons. Top-level values are built from literals only: `new Map([…])` and `new Set([…])` of literals are fine, but no other calls, such as `[…].map(…)`. Bundlers know the first kind has no side effects and drop it when unused; they cannot tell that of an arbitrary call, so they keep it, and everything it uses, in every bundle, even one that imports only `parse` (checked with Bun 1.4 and rolldown).

The one possible exception is a React integration, an open question: adding an entry point or a package is not a breaking change. It would need `react` as a peer dependency, which the main entry point cannot have, so it would be a separate entry point, `svg-model/react`, or a separate package ([Module structure](#module-structure), rule 5). That choice is made if the integration is added.

### Namespace import

To use the whole API through one name, an application imports it as a namespace. The docs call it `som`, for SVG Object Model:

```ts
import * as som from "svg-model";

const document = som.parse(input);
```

It has the types too, as `som.SvgElement`, and needs nothing from the package: named exports are the only API. Bun, esbuild, Rolldown (used by Vite), Rollup and webpack all tree-shake it, with the same sizes as named imports.

An export of the package's own, `import { s } from "svg-model"` like zod's `z`, or a default export, is deferred. It works well with every bundler measured except esbuild. Gzipped bundles of one call of `parse`, with Bun 1.4, esbuild 0.28, Rolldown 1.6, Rollup 5 and webpack 5:

| Import                       | Bun, Rolldown, Rollup, webpack | esbuild |
| ---------------------------- | ------------------------------ | ------- |
| `import { parse }`           | 5.5 kB                         | 5.5 kB  |
| `import * as som`            | 5.5 kB                         | 5.5 kB  |
| `import { s }` or `import s` | 5.5 kB                         | 58.6 kB |

- **esbuild keeps a re-exported namespace whole**, so one call brings the whole library. The build of the package cannot fix this: the application picks the bundler.
- **The build would have to change.** In one file, tsdown turns `export * as s` into an object, and no bundler drops unused properties of an object. The sizes above need the namespace in a file apart from the library, with `unbundle: true` or with the library as an external import of the entry.

We are not ready to make one name the main way to use the library while a common bundler keeps all of it. Adding `s` later is a new export, not a breaking change, so it can come in any release. It is reconsidered when esbuild drops unused members of a re-exported namespace.

- Every exported function has an explicit return type and TSDoc comment.
- Every build is validated with publint and arethetypeswrong (`esm-only` profile, `error` level).

## Parsing and serialization

### Parsing (`parse` module)

Behavior, error codes and limits: [Parsing and writing](website/src/content/docs/guides/parsing.md).

- Input is a string; streaming is out of scope.
- **Strict.** Only well-formed XML is accepted. `extractSvgs` reads SVG in HTML.
- **Any root element.** Telling whether a document is SVG needs namespace and element data, so it belongs to `spec`.
- **Errors.** Existing codes change only in major releases; new codes may appear in minor ones; message text may change at any time.
- **Resource limits.** External entities are never loaded. Input length (64 Mi chars), nesting depth (1,024), entity expansions (10,000, nested ones included) and expanded text length (1 Mi chars in total) are limited; predefined entities and character references do not count. The limits are fixed for now ([Deferred options](#deferred-options)).
- **Entities.** Text entities of the internal DTD subset are expanded, because Adobe Illustrator uses them. The DTD is otherwise not interpreted: no parameter entities, no `<!ATTLIST>` defaults.

### Source positions

`parse(input, { positions: true })` adds a `position` to every node, described in [Source positions](website/src/content/docs/guides/parsing.md#source-positions).

- **Ranges.** An element covers its start tag, content and end tag; text covers the text as written, before references are decoded. Siblings cover the input between them without gaps; the XML declaration is a field, not a node, and has no position.
- **Off by default.** Without the option the tree has no `position` fields, and parsing is as fast as before: points are computed only when asked for, scanning the input once.
- **`parseLenient` does not take it.** Repaired markup has no source range of its own, such as an element closed by a later end tag. Positions there can come when a use needs them.

### Lenient parsing (`parseLenient`)

`parseLenient(input)` reads markup that `parse` rejects, such as SVG written by hand or by tools that do not produce well-formed XML.

- **Guarantee.** The result is always a tree that `stringify` writes and `parse` reads back unchanged, and `parseLenient` reads that output back unchanged too. Well-formed input gives the same tree as `parse`; the corpus test checks this for every file and icon.
- **A separate function**. Repairing needs code that `parse` does not: as an option of `parse`, it would be in every bundle that parses. `parseLenient` reuses the readers of `parse` for references, the doctype and the XML declaration, and a bundle of `parse` alone is unchanged. Its size is in [Bundle sizes](website/src/content/docs/benchmarks.md#bundle-sizes).
- **Repairs.** What is repaired, and how, is listed in [What is repaired](website/src/content/docs/guides/parsing.md#what-is-repaired). The choices behind it:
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

`extractSvgs(html)` returns the `<svg>` elements written in an HTML page, each as a document with its `position` in the page. Behavior: [Find SVG in HTML](website/src/content/docs/guides/parsing.md#find-svg-in-html).

- **Read as HTML,** not repaired as XML, by the rules a browser has for SVG in a page: names in any case get their SVG spelling, comments end at `--!>` too, and a `<div>` or the end tag of an element around ends an `<svg>` that is not closed.
- **Guarantee.** `stringify` writes each document and `parse` reads it back unchanged, as for `parseLenient`. For that, `xmlns` and `xmlns:xlink` are declared, HTML in a `<foreignObject>`, `<desc>` or `<title>` gets its own `xmlns`, and attributes and elements with a name XML does not allow are dropped.
- **Put back.** Read as HTML again, what `stringify` writes gives the same tree, except for an `<svg>` with HTML in it.
- **HTML inside an `<svg>`** is read in a simple way: void elements, end tags that may be left out, and elements that hold only text. Not read as in a browser are formatting that is closed out of order, and content that is misplaced in a table.
- **One difference on purpose.** After `<foreignObject><div></svg>`, a browser takes the rest of the page into the `<svg>`. Here the end tag closes it.
- **Entities.** 32 common names and numbers. All 2,231 would be larger than the rest of the function.
- **A separate function,** so that `parse` and `parseLenient` do not grow.

### Serialization (`stringify` module)

Behavior: [Write](website/src/content/docs/guides/parsing.md#write).

- Works on any tree that matches the AST types, whether it came from `parse()` or was built by hand, and writes it as it is by default.
- **Pretty printing.** Element-only content is indented in place of the whitespace-only text there. Content where whitespace may be drawn or read is written as it is, descendants included, by the rules of `removeFormattingWhitespace` ([Whitespace](#whitespace)). So `removeFormattingWhitespace` gives the same tree for a document and for its pretty output read back, in documents it does not leave alone, and pretty output formats to itself; the corpus and property tests check both. `indent` without `pretty` is ignored.
- Characters that `parse()` would normalize are written as character references: `\r` in text, and tab, `\n` and `\r` in attribute values.
- **The output for a document reads back,** if its namespace prefixes are declared. Every character is checked to be allowed in XML, and anything that cannot be written so that `parse()` returns the same tree throws a `TypeError`: invalid names, `--` in a comment, `]]>` in CDATA, `?>` in a processing instruction, `\r` where it cannot be escaped, non-whitespace text outside the root element, or a document without exactly one root element. Namespace prefixes are not checked, so `parse()` rejects the output when an edit leaves one undeclared. A single node is written as a fragment, which `parse()` reads only if it is an element.

### Round-trip guarantee

- For any document from `parse()`, `parse(stringify(doc))` is deeply equal to `doc`. This is for a document read without `positions`, which tell where nodes were in the source, and written without `pretty`, which changes whitespace. A document changed by hand may differ: two text nodes next to each other, as `removeElement` may leave them, are read back as one.
- Kept: element order, text including whitespace, comments, CDATA, processing instructions, the XML declaration, DOCTYPE, namespaces, attribute order, unknown elements and attributes.
- Normalized: quote style, entity spelling and whitespace inside tags.

### Options

Few functions take options: `parse` (`positions`, [Source positions](#source-positions)), `parseLenient` and `extractSvgs` (`onRepair`), `stringify` (`pretty`, `indent`), `getElementBounds` and `getAllElementBounds` (such as `painted`), and `fitViewBox` (`padding`). Every option has this form, for every function alike:

- One `options` object as the optional last argument: `parse(input, options?)`.
- Every field is optional, and `{}` gives the same result as no argument.
- Field names are camelCase, such as `maxDepth`, and mean the same in every function that takes them.

#### Deferred options

Adding an option is not a breaking change. The candidates, and what would bring each back:

- **Trimming whitespace-only text** (`parse`). Removing text changes the tree and can change rendering, so it is an optimization pass of its own, `removeFormattingWhitespace` ([Whitespace](#whitespace)), run after `parse`. Neither an option nor a separate function such as `parseTrimmed` is added: whether whitespace may go depends on the whole document, a `<script>`, an event handler or `:empty` anywhere in it, so the parser could only collect the text nodes and decide at the end, with a second copy of the parse loop and of the rules; and the pass also works after `parseLenient` and on trees built by hand. Run after `parse`, the pass adds 15–20% to its time on the icon sets and the 1.1 MB sprite, against 5–11% for any walk over the fresh tree that reads the attribute names, as the check for event handlers must, so a function in the parser would save about 10–15 percentage points. Returns when a real use, such as a build of thousands of icons, needs that time.
- **Configurable limits** (`parse`, `parseLenient`). The fixed limits leave a wide margin over real files: measured for svg-serde on 16,904 files (icon sets, KDE Oxygen icons from Inkscape and Illustrator, the W3C SVG 1.1 test suite and large Wikimedia Commons maps), the deepest nesting is 13 levels and Illustrator files expand at most 7 entity references into 242 characters, while 99.9% of files are below 3.2M characters. A lower input limit is a check of `input.length` before parsing; lower depth and entity limits are not needed, since the defaults already stop the attacks they are for. The one case the fixed limits rule out is a trusted file over 64 Mi characters: one Wikimedia map has 90.8M. Returns, as options with the same names in both functions, such as `maxInputLength`, when a real use needs to parse such files.

### Performance rules

- No intermediate token arrays where a single pass works, no repeated parsing within one operation chain.
- Search with native code, not character loops in JavaScript: `indexOf()` and `includes()` find the next delimiter, and one regular expression pass checks that every character of the input or of a value is allowed in XML. Engines run both with vectorized code, several times faster than testing each character. Regular expressions do not parse markup: they only find characters.
- `parse` and `stringify` are benchmarked separately. Benchmarks measure the built `dist/`, the same entry point consumers use. Claims about speed in docs must come from the benchmark suite.

## Attributes module

Because attributes are already a plain object, `attributes` must add behavior that plain access does not give, not wrap `el.attributes[name]` in functions. v0.1 contains helpers for the `style` and `class` attributes. Mutating helpers return `void`, except `toggleClass`. Behavior: [Attributes](website/src/content/docs/guides/attributes.md).

### `style` attribute

- **Value level** (rule 3 in [Module structure](#module-structure), no `ast` import): `parseStyle` and `stringifyStyle`. Declarations are split with a small CSS tokenizer, so `;` and `:` inside strings, `url(…)` and comments do not break them. Values are kept as written, including `!important` and comments inside them.
- **Element level:** `getStyleProperty`, `setStyleProperty`, `removeStyleProperty`. Only the affected declaration is rewritten; other declarations, their order, comments and spacing stay as they are.
- **Duplicates** follow CSS: an `!important` declaration wins over any later one that is not. `set` writes into the last one and removes the earlier ones, so the new value is the only one left.
- **Written declarations always read back.** An empty value, or one that does not close its strings, comments and brackets or contains a top-level `;`, throws a `TypeError`, so it cannot swallow the declarations after it.

### `class` attribute

The semantics are those of DOM `classList`. An unchanged list is not rewritten; a changed one is written with single spaces and without duplicates.

### Typed reads

Typed reads parse attribute values that are numbers, lengths and similar simple kinds. Each kind has a value-level parser and an element-level reader that parses one attribute with it ([Module structure](#module-structure), rule 3); they are listed in [Typed values](website/src/content/docs/guides/attributes.md#typed-values).

- **`undefined` for missing and invalid values,** like `getStyleProperty`, so reading a document from any source never throws, as browsers ignore an invalid attribute. Plain access (`el.attributes[name]`) tells the two apart.
- **By syntax, not by spec.** The readers parse any attribute and do not check that the spec gives it that kind: `getLength(el, "fill")` parses `fill` as a length. So `attributes` does not depend on `spec` and pulls no spec data into a bundle; the spec types ([Spec data](#spec-data)) tell which reader fits an attribute.
- **Grammar.** Numbers follow CSS `<number>`; one too large to be finite is invalid. An `e` that no digits follow ends the number, so `1em` is a length. SVG whitespace (space, tab, line feed, form feed, carriage return) around a value is ignored.
- **Units are kept, not converted.** The CSS length units are read, which SVG 2 allows; percentages and relative units need a viewport or font size the attribute does not have.
- **Spec rules that are part of the syntax** are applied: `number-optional-number` with one number is that number twice, a `viewBox` with a negative width or height is invalid, and `preserveAspectRatio` keywords are case-sensitive and may start with SVG 1.1's `defer`.

### Presentation values

`getPresentationValue` ([Style](website/src/content/docs/guides/attributes.md#style)) lives in `spec`, because telling a presentation attribute from any other is spec data.

- **Only real presentation attributes count:** those in the presentation group, or the element's own, such as `cx` on `circle` in SVG 2. An attribute on an unknown or prefixed element does not count; a declaration in `style` always does, for any property.
- **Only the element.** The colors module does not compute inheritance either ([Colors](#colors)). `source` says where a value is written, so a caller can change it in the same place.

### Deferred

- **Bulk operations across a tree** (rename, remove or set an attribute on every matching element) are not added: with `findAll` they are a one-line loop over plain objects, so a helper would only wrap plain access. Removing the elements themselves is the exception, `removeElements`: nodes do not link to their parents, so a loop of `removeElement` searches the tree for each one, and a fast version is easy to get wrong.

## Modules

Why the modules that work on attribute values are the way they are: what was decided, what was rejected, and where browsers differ. How the functions work is in the comments of the code.

### Spec data

`src/spec/generated/` is built by `scripts/generate-spec` from pinned W3C sources and committed. `bun run spec:generate` writes it, and `bun run spec:check`, which CI runs, fails when it differs from its pins.

#### Sources

- **SVG 1.1** is the Second Edition (2011).
- **SVG 2** is the editor's draft in [w3c/svgwg](https://github.com/w3c/svgwg) at a pinned commit, not the 2018 Candidate Recommendation: the draft is what the working group maintains and what MDN links to. It includes Filter Effects, CSS Masking and SVG Animations, which SVG 2 relies on.

| Data                                    | SVG 1.1                                                                            | SVG 2                                                                                                                           |
| --------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Elements and their attributes           | Flat DTD `svg11-flat-20110816.dtd`                                                 | svgwg `master/definitions.xml`, `definitions-filters.xml`, `definitions-masking.xml`, `specs/animations/master/definitions.xml` |
| Attribute groups (core, conditional, …) | DTD parameter entities such as `%SVG.Core.attrib;`                                 | `<attributecategory>` entries                                                                                                   |
| Presentation attributes                 | `%SVG.Presentation.attrib;`                                                        | `presentationattributes` of the `presentation` category, plus `geometryproperties` per element                                  |
| Value types                             | DTD datatype entities such as `%Length.datatype;` and enumerations in `<!ATTLIST>` | `@webref/css` value syntax for presentation attributes, `@webref/idl` reflected types for other attributes, then SVG 1.1        |
| Cross-check of element names            | -                                                                                  | `@webref/elements` (`SVG2`, `filter-effects-1`, `css-masking-1`, `svg-animations`)                                              |
| Browser support (separate layer)        | -                                                                                  | `@mdn/browser-compat-data`: `svg.elements` and `svg.global_attributes`                                                          |

#### Rules

- **Validity comes from the specs only.** Browsers do not implement all of SVG 2, but a document that uses an unsupported feature is still valid. Browser support is generated as separate data, for functions that ask for it, and never adds or removes a name.
- **webref is a check, not a source.** The generator fails when the element names it reads from svgwg differ from `@webref/elements`, which catches a moved or renamed definitions file.
- **Nothing unknown passes.** An unknown datatype, an undefined name or an attribute without a value type fails the generator, and so does an override that is no longer used.
- **Pinning ([Dependency policy](CONTRIBUTING.md#dependency-policy)).** svgwg is pinned to a commit SHA, every downloaded file to a SHA-256 checksum, and the npm packages to exact versions ignored by Dependabot. Updating a source is a separate commit that regenerates the data.
- **Licenses.** The svgwg files are under the W3C Document License, the DTD under its W3C copyright notice, BCD under CC0, and webref and webidl2 under MIT. Only facts such as names, categories and types are generated, no spec text, and each generated file names its sources and their licenses in a header.
- **The data is not exported,** only the types and functions built on it, so its shape can change without a breaking change.

#### Value types

Every attribute has a value type: the keywords of an enumeration, or a kind from svg-model's own vocabulary in `scripts/generate-spec/model.ts`, so that each maps to a typed read. SVG 1.1 takes them from the DTD. SVG 2 has no single source for them, so `values.ts` tries several in order and has overrides for what none of them gives.

#### Types and runtime checks

- **The version is last and optional.** Without one, a name is valid if SVG 1.1 or SVG 2 defines it, which fits real files: editors still write SVG 1.1 attributes such as `enable-background`.
- **The AST is not narrowed** by these types, because a parsed document may contain anything.
- **`isSvgAttributeName` is a type guard only for an element name known at compile time.** For one known at run time, a guard would narrow to `never` or leave nothing for the `false` branch, so an overload returns a plain `boolean`.
- **Bundle size.** These functions are the largest exports, because the generated objects also carry the value types that the typed reads need. Splitting names from value types is possible later without an API change.

### Colors

The module works with colors where they are written, not with the color an element is rendered in: that needs the whole CSS cascade ([Non-goals](#non-goals)). So selectors, inheritance and `url(#…)` are not resolved. Every color `extractColors` reports is one that `replaceColor` can change, in the place it reports it.

#### Color values

- **The notation is kept,** so a color is written back as it was. Comparing colors is a separate step, `normalizeColor`.
- **Values are not clamped** when they are read, as CSS clamps them only when it renders the color.
- **`none` in a color is read as `0`,** as CSS Color 4 renders it and Chromium and Firefox draw it. WebKit draws an `lch()` or `oklch()` color whose hue is `none` as a gray. It differs from `0` only where CSS mixes two colors.
- **Not read** are other color functions, system colors, `calc()` and SVG 1.1 `icc-color(…)`. They can be added later without an API change.
- **Commas in `rgb()` and `hsl()`** are written because SVG 1.1 renderers read them too.

#### Normalization

- **sRGB with 8 bits for each channel** loses nothing a browser keeps for `rgb()`, `hsl()`, `hwb()`, hex and named colors: browsers store these the same way.
- **Colors outside of sRGB are clamped** in each channel. CSS Color 4 describes a mapping that lowers the chroma instead, but browsers clamp, and the result is the color they draw on an sRGB canvas.
- **`currentColor` equals only itself,** as the color alone does not tell its value.

#### Where colors are read

- **The color properties are a fixed list,** which a test checks against the spec data, so that `colors` pulls no spec data into a bundle ([Module structure](#module-structure), rule 2).
- **By syntax, on any element.** A value that is not a color or paint is skipped, not reported: `fill="freeze"` on `<animate>` is not a paint.
- **Animations** count, so that a replaced color does not come back when they run. Values that are added to another color do not, since they are not colors that show.
- **`<style>` sheets** count, because editors use them: Illustrator writes `.st0{fill:#D1DAE5;}`. Each text and CDATA child is read on its own, so a rule split by an XML comment is not read, and nested CSS rules are skipped.
- **Paints without a color,** such as `none`, are reported, so that the result also tells which shapes are unpainted.
- **`getUniqueColors` compares colors as `replaceColor` does.** It is a [quick function](#quick-functions): without the step of normalizing, which is easy to miss, `#F00` and `red` would be two colors.

#### One color for all

`replaceAllColors` keeps what a drawing shows and hides, which replacing every color in a loop would not.

- **The implicit black** of shapes without a `fill` is written as a `fill` on the root, which any other `fill` wins over. It needs a document: for an element, what it inherits is not known.
- **Masks** are left alone, and get the values they inherit as their own, since the elements around them change. Selectors are not matched, so a `<style>` changes for a mask too.
- **What a mask is drawn with** is left alone as well: gradients, the targets of `<use>` and what these refer to in turn. When the drawing uses one of them too, it keeps its old color there. A wrong color is easy to see and to correct, while a changed mask would hide a part of the drawing; a copy for the mask would need new ids.

### Paths

#### Path data model

- **Named fields, not value arrays.** The SVG 2 `getPathData()` draft uses `{ type, values: [...] }`; named fields let TypeScript check each command and read like the colors.
- **A plain array,** without a wrapper object, so a path can be edited, mapped and stored as JSON like the AST ([Data model](#data-model)).
- **Commands are kept as written.** Only the letters that a path may leave out are added, a lexical detail like the quote style in XML.

#### Parsing

- **Invalid is `undefined`, as a whole.** Browsers draw the commands before an error, but a path cut at the error would lose the rest when written back. A function that reads the valid prefix can be added if something needs one.
- **What browsers read.** `5.` is valid in SVG 1.1, but browsers reject it, and no browser implements the bearing command `B` of the SVG 2 draft. Neither is read.

#### Numbers

- **No implicit rounding.** Rounding loses data, and how much is acceptable depends on the use: 2-3 decimal places are enough for a 24×24 icon, not for a map. Numbers are read exactly, as doubles, which keep more than the 32-bit floats of browsers, and written in the shortest form that reads back.
- **Exact sums.** Making a relative command absolute adds coordinates, and in doubles about one sum in five of random decimals shows noise, such as `0.1 + 0.2 = 0.30000000000000004`. The result is rounded to the larger number of decimal places of its operands, which is exactly the decimal sum, so nothing is lost.

#### Output

- **`stringifyPath` writes one readable form,** with every letter and one space between numbers, which is easy to read and to compare in a diff. It is about 25% longer than the paths of icon sets. The shortest form is optimization, and `minifyPath` writes it ([Optimization](#optimization)).
- **Normalizing keeps arcs,** since curves in their place would change the geometry.

#### Splitting into subpaths

`splitPathIntoSubpaths` leaves nothing out, not even a moveto that draws nothing, so that `splitPathIntoSubpaths(path).flat()` draws the same as the path. To drop these, keep the subpaths with more than one segment.

#### Reversing

`reversePath` is for the direction of a dash animation, of text on a path or of a hole. It reverses the order of the subpaths too, so that the point at a distance from the start is the one that was at that distance from the end; `splitPathIntoSubpaths(path).flatMap(reversePath)` keeps the order. Points are swapped, not computed, so the result is exact.

### Geometry

#### Bounds

- **Exact, not those of the control points,** which are larger for most curves. This is what `getBBox()` returns, and what layout needs.
- **Browsers differ on degenerate paths.** In Chromium and Firefox, `getBBox()` leaves a moveto at the end of a path out of a path of lines but counts it in a path with curves; Chromium counts segments of zero length for lines only, and Firefox not at all. svg-model follows the geometry: such a moveto does not count, and such a segment does.
- **No function for the center:** it would only wrap one line.

#### Length

- **To a relative error below 10⁻¹⁰,** without an option: a length is cheap at this precision, so a lower one would not save enough.
- **Narrow dips.** Where a curve nearly stops and turns back, a quadrature that halves its interval can agree with itself and still miss the dip; property tests found such a curve off by 4 × 10⁻⁹. So the intervals are split around each dip first.
- **Browsers are less exact.** They draw arcs as cubic curves and measure them up to about 0.04% longer, or 0.2% where the radii are too small and get scaled up, and Firefox measures a curve that lies along a line up to a third too short.

#### Point at a length

- **The angle comes with the point,** since finding the parameter is the costly part and both need it. It is in degrees, as `rotate()` takes it.
- **Where segments meet,** the point and the angle are those of the segment that ends there.

#### Measuring once

`measurePath` returns a snapshot rather than relying on a hidden cache by path object, which would go stale when the path is changed in place. 500 points on a path of 292 segments take 0.14 ms instead of 32 ms. For one point, `getPathPointAtLength` is enough: it stops at the segment that holds the distance.

`measurePathSegments` is a function of its own rather than a field of that measure, so that it does not bring the search for points into a bundle. It keeps segments that draw nothing, so that an index in the result is also one in the path. How curves are divided to measure them is not in the result, since it may change.

#### Converting to cubic curves

A cubic curve cannot draw an ellipse, so arcs are approximated by a curve for each quarter turn or less. The largest distance is 0.027% of the radius, 0.003 units for a radius of 10, so there is no option for it.

### Transforms

#### Matrices

- **Plain objects of six numbers.** SVG transforms are 2D affine maps, and `DOMMatrix` is not a plain object and does not exist in Node.js.
- **No exported identity:** any caller could change it ([Public API](#public-api)). `getTransformMatrix([])` returns a new one.
- **Exact right angles.** Angles are reduced in degrees, before they are converted to radians. Otherwise `rotate(90)` would leave noise, since `Math.cos(Math.PI / 2)` is 6 × 10⁻¹⁷.

#### Grammar

- **SVG 1.1, as browsers apply it.** SVG 2 gives the attribute the syntax of the CSS property, but Chromium, Firefox and WebKit ignore `rotate(45deg)`, `translateX(10)` or `none` there. `parseTransform` reads what browsers draw, so baking a list into path data never changes the picture. The CSS syntax is read only for the matrices of elements ([CSS transforms](#css-transforms)).
- **One comma between functions.** The SVG 1.1 grammar allows several, but only Firefox reads them.
- **Optional arguments are kept as written,** so a list writes back as it was read.

#### Transforming path data

- **Arcs stay arcs,** since an affine map turns an ellipse into an ellipse. Similarities and scales along the axes are handled apart, as they are exact without a singular value decomposition.
- **A singular matrix** collapses the path onto a line or a point. Browsers do not render an element with such a transform, so a pass that bakes transforms into paths has to skip it.
- **`transformPath` is in `geometry`,** since it draws path segments through a matrix, so `transforms` depends only on `shared`.

### Shapes

- **The start and direction of SVG 2.** Dashes, and positions along the outline, count from the start, so they are part of what the shape draws.
- **Three results.** `[]` when the shape draws nothing, and `undefined` when the element alone does not tell. An invalid value makes the whole result `undefined`, as in `parsePath`, although browsers fall back to another value or draw the points before the error.
- **`replaceShapeWithPath` looks at the element alone,** so that it needs no document. It leaves a shape whose own children animate its outline, since the animation would do nothing on a `<path>`. Style sheets, animations that link to the shape from elsewhere and inherited markers are described in its TSDoc instead.

### Layout

The module works on elements, not on values, and only `fitViewBox`, `removeRootDimensions` and `transformElement` change them. When a document does not tell the answer, the result is `undefined` rather than a guess.

#### Element matrices

- **In the units of the root,** without its own `transform` and `viewBox`, so the result does not depend on the size on a page, which a file may not tell. `getCTM()` gives pixels.
- **A `<style>` counts for every element,** as selectors are not matched: a `transform` or the like anywhere in one under the root gives `undefined`. So does a sheet it imports.
- **A `transform` that does not parse** gives `undefined`, although browsers draw the element as if it had none.
- **One or many.** Nodes do not link to their parents, so `getElementMatrix` searches the root on each call. `getAllElementMatrices` does all in one pass and is a snapshot, like `measurePath`.
- **WebKit** ignores a `transform` on a nested `<svg>`, and applies the attribute in spite of `transform: none` in `style`. Chromium, Firefox and this module do as SVG 2 and CSS define.

#### Transforming elements

- **In the coordinates of the parent,** after the transform the element has, as an editor moves what is selected: a step of 10 to the right is that, however the element is turned.
- **Readable, but bounded.** `minifyTransform` would write `translate(10 0) scale(2)` as a matrix, and a person or an editor could no longer see the parts. So functions stay, neighbors of one kind are merged, and only a list of more than three becomes a matrix, so that moving an element many times does not make the attribute longer.
- **`false` rather than a guess** where the attribute does not decide alone, as with `transform-origin` or the CSS properties. A nested `<svg>` is left too, since WebKit ignores its `transform`.

#### CSS transforms

- **The property wins over the attribute,** `none` too. `translate`, `rotate` and `scale` are applied in this order, however they are written, and before `transform`.
- **`undefined` for a value that is not valid,** although browsers fall back to the attribute.

#### Fill boxes

- **`transform-box: fill-box`** is read because it is how CSS turns a shape around its center. The matrix functions have to include what measures the geometry for it, which makes their bundles about twice as large.
- **A group with rotated elements** has the tight box around them, as in Firefox. Chromium and WebKit take the box around the rotated boxes, so the center of such a group may differ there.
- **Not read** are `stroke-box`, `content-box` and `border-box`, and the box of a nested `<svg>`, in which browsers differ. The box of a text is known only to the bounds, with [`measureText`](#text-measured-by-the-page).

#### Element bounds

- **Tight.** Each shape is measured as its path drawn through the whole matrix, as in Firefox. Chromium and WebKit measure the box around the rotated box.
- **An element that draws nothing** has no bounds. `getBBox()` gives a box of zeros at the origin, like a point there.
- **Limits.** One call measures up to 500,000 elements in `<use>` elements and 1,500 one inside another, since a few `<use>` elements can draw billions. Beyond that the result is `undefined`.
- **`undefined` where browsers differ:** for a text, whose size differs by up to 20%; for a `<use>` of a `<symbol>` with a position, `refX`, `refY` or `transform`; and for a `<switch>` that starts with `<title>` or the like.

#### Painted bounds

- **The stroke is exact,** with its joins, caps and miter limit, drawn through the whole matrix; how it is measured is in `src/geometry/stroke.ts`. Dashes count as a solid line, with room for their caps at every corner.
- **Too large rather than too small.** Where a curve turns back on itself, the end counts as round with any join, although browsers leave some such ends flat. A `<style>` that sets `fill` may fill any shape, so all count as filled.
- **Any paint other than `none` counts,** also a transparent color and `opacity="0"`, which animations often show. The empty square behind many icons, with `fill="none"`, does not.

#### Text measured by the page

- **`measureText`** exists because the size of a text depends on the fonts of the page, which a page can measure and the library cannot.
- **Not tight.** Only the box of the letters is known, so the bounds of a rotated text are those of the rotated box, and a letter of some fonts reaches out of it. With `painted`, half the width of the widest stroke is added on each side, an estimate.
- **`undefined` for a text drawn by a `<use>`,** which may inherit another font there than where it was measured.
- **`fitViewBox` does not take it:** it promises to cut nothing, and letters may reach out of their box.

#### Fit the viewBox

- **It only trims.** What was cut at the edge of the old `viewBox` stays out of sight. A page shows free space beside a `viewBox` of other proportions, where such a part would appear, so on an axis where the drawing is cut, the `viewBox` keeps the old proportions or wider ones and may leave some empty space. This holds when the drawing is shown in the proportions of the old `viewBox`.
- **`true` when it fits**, also when it did before, so `false` always means that it could not tell.

#### Remove the size

- **Not a pass of the preset.** Without a size, an image fills the width it gets, so the picture on a page changes. Whether that is wanted only the caller knows.
- **Any `width` or `height` in a `<style>` stops it,** as selectors are not matched, and one that selects the root would keep the size.
- **`none` and `slice` stop it too,** since with them the drawing itself depends on the proportions of the size. With `meet`, only free space around it does.
- **The `viewBox` of a size** is computed as `createSprite` does it: a size in `style` wins over the attributes, as in a page. Chromium and Firefox ignore it in an `<img>`, and show such a file without a `viewBox` as 300 × 150 with the drawing in a corner.

### References

- **Finding and changing references share their code** with `removeUnusedIds` ([Context passes](#context-passes)) and the other passes, so they agree on what a link, a `<style>` and a script are. An `href` may have spaces and percent-encoding, and an element may have a prefix, as in `<svg:style>`.
- **All or nothing.** `prefixIds` and `prefixClasses` return `false` and change nothing when something may use a name in a way that cannot be read, such as a `<script>` or `[id^="a"]`. A partly renamed document would be broken, and without a result the caller would not know that its names still clash. The same goes for a prefix that would make a new name the same as one the document only refers to: `x` with `a_` next to a link to `#a_x`.
- **`complete` in `findReferences`** is `false` in the same cases. The result is an object, so that this is not missed.
- **`indexReferences` is a snapshot,** as `getAllElementBounds` is. Building it takes about as long as one call of `findReferences`, which reads the whole document each time. That one stays for a single id.
- **A missing id is listed once in the index.** `#a%20b` may mean `a%20b` or `a b`, and `findReferences` finds it by both. In the index it is listed under those that exist, or else only under `a b`, so that an id without an element is one that is really missing.
- **`_` is a better end of a prefix than `-`.** In `begin="a-b.click"` SMIL reads `-` as a minus: Firefox needs `a\-b.click`, and Chromium and WebKit do not find the id either way. So a prefix with `-` gives `false` when an animation waits for an id that would change.
- **Every call adds the prefix,** also to a name that starts with it. Skipping those would give `a` and `x_a` the same id, `x_a`.
- **Only classes that a `<style>` of the tree selects** change, as the page may style others. A selector changes also when no element has its class, or it would match elements of the page.
- **Selectors without a class,** such as `path`, are not limited to the SVG: that would take a class or an id more in each selector, which changes which rule wins.

### Sprites

- **Icons that cannot be isolated throw** rather than change others.
- **Names that an icon does not define** stay as they are: a class that the page may style, or a link to an id elsewhere. The prefixes are chosen so that no name in the sprite becomes the same. An id of a symbol cannot change, so an icon that refers to one throws.
- **A `transform`, `clip-path`, `mask` or `filter` on the root throws,** as it works on the box of the root in pixels of the page, and browsers show another picture on a symbol. One that a class of the root sets is not found.
- **An array, not an object,** keeps the order of icons with keys such as `"123"`.
- **When something in the icon refers to the id of its root,** a `<g>` around the content keeps it, since the symbol has the id of the icon.
- **The attributes that hide a sprite in an HTML page** are not added, since a file does not need them.

## Optimization

Why the optimization passes are the way they are: what counts as safe, how precision is chosen, and what was rejected. What the passes do is in the guide [Optimization](website/src/content/docs/guides/optimization.md), and exactly what each one leaves alone is in its TSDoc.

### Separate functions

Each pass is its own exported function; there is no `optimize(document, options)` with a plugin list.

- **Tree-shaking.** A bundle gets only the passes it imports ([Public API](#public-api)). A single function with flags would pull in every pass.
- **No options.** Each function takes only its data. The number of decimal places of `roundPath` is data: there is no default it could fall back to.
- **Values and documents.** Passes on values return new ones and live in the module of the value, such as `minifyPath` in `paths`. Passes on documents mutate the tree and live in `optimize`, except `minifyAllColors`, which needs the color scanner of `colors`.

### The preset

`optimizeDocument` runs the safe passes. It is a function on top of them, so the passes stay separate.

- **The order.** `applyTransformsToPaths` comes before `roundAllPaths`, which rounds by the transforms that are left, and `simplifyAllPaths` after it, since rounding later would undo what it saves. The order of the first four made no difference on the corpus.
- **No options.** They would not make a bundle smaller, since it would hold every pass.
- **Context passes come first,** when they are called at all, so that the preset removes the groups and namespaces they leave empty or unused.
- **On the original.** A second run may change a path a little more. On the icon sets, nothing changes after the third run, and the sides of the drawings had moved by at most 1.6 × 10⁻⁴ of the larger side.
- **For a string,** `optimizeSvgString` calls `parse`, the preset and `stringify`. It is strict, as `parse` is: repairing with `parseLenient` would hide broken input and make every bundle larger.
- **The exact output is not part of the API,** so a minor version may add a safe pass or make one better.

### What is safe

A pass is **safe** when the file, shown on its own, as in `<img>` or a CSS `background-image`, draws the same picture before and after it, except for the rounding the caller asked for. The stricter rule, that nothing changes in any context, would leave almost nothing to remove, because a page can style the inline SVG by class, script it, or link to its elements by `id`.

- **Context passes are separate.** Passes that are safe on their own but can break a page that uses the file are named for what they remove and say in their TSDoc what they can break. They will never be part of the preset.
- **When unsure, do nothing.** A pass that cannot tell whether a change is safe leaves the element alone rather than guess. Selectors are not matched ([Colors](#colors)), so a pass that depends on which styles apply skips what a `<style>` may set, and many passes change nothing in a document with a `<script>`, an event handler, or a style sheet that is imported or linked.
- **A document rather than an element.** For an element passed in, what it inherits is not known, so some passes remove less, and references from outside it are not seen, so `removeUnusedIds` may remove an id that is used.
- **Checked by pixels.** `test/render.test.ts` draws the corpus and random documents before and after every pass, safe and context ones, in Chromium, Firefox and WebKit and compares the pixels.

### Precision

- **Decimal places, not significant digits.** Coordinates in one drawing share one scale, so the same absolute error is what matters everywhere in it; significant digits would keep `0.5` to a millionth and move `1000.5` by a unit.
- **No accumulated error.** `roundPath` rounds absolute positions and writes relative commands as their exact differences ([Paths](#paths)). Rounding relative numbers on their own would add up: a hundred `l0.004` rounded to two decimals move the end of the path by 0.4.
- **What is not rounded.** The rotation of an arc, since an error in degrees moves a point by the radius times that error, and radii where rounding would change the shape.
- **10⁻⁴ of the larger side of the drawing** is the most `getPathDecimalPlaces` lets a point move, through the matrix of the path. That is 3 places for a 24×24 icon, where 2 would move a reflected control point by up to 0.015, and at most 0.2 px in a drawing shown 2000 px wide. The caller still passes the result to `roundPath`, so rounding is never implicit. A drawing so small that it needs more than the 100 places of `roundPath` is not rounded.
- **Arcs may need more.** The ends of an arc stay within that distance, but its middle may not: the center of a half circle moves by about the square root of the error of its radius. With 3 places, 38 of the 3466 Simple Icons had an arc off by more than 1.5 times the tolerance, the worst by 35 times. So `roundAllPaths` compares points of every arc and gives the path more places where it needs them.

### Path data

- **The whole path, not segment by segment.** The choice of one segment changes the next one only through the letter it can leave out and through what it ends with. `minifyPath` keeps the shortest text for each of these states, so the result is the shortest these forms allow.
- **No number changes.** A relative form is used only where adding its numbers back gives exactly the same numbers, and `S` and `T` only where the implied control point is exactly the written one.
- **Relative on a tie.** The bytes are the same, but relative numbers repeat more, so gzip makes them shorter, by 0.3 to 1.2 percentage points on the corpora.
- **Not removed:** segments of zero length, which draw a dot with a round or square line cap, and a line back to the start before `Z`, which changes the line join there.

### Simplifying

- **Within the tolerance, in both directions.** No point of the new outline is farther from the old one, and none of the old one from the new one.
- **One segment for one.** Segments are not merged, and each ends where it did, so errors do not add up along the path.
- **The tolerance of a document** is that of `roundAllPaths`. After both, an outline is within about 2 × 10⁻⁴ of where it was: 0.4 px in a drawing shown 2000 px wide.
- **Not with strokes and markers.** The direction at the end of a short curve may change more than its place does, which turns a marker and the end of a wide stroke.

### Values in documents

- **Comments that start with `!`** stay, such as `<!--! license -->`, as in JavaScript and CSS minifiers.
- **Colors in SVG 1.1 notations only.** `#rgba`, `transparent` and `rebeccapurple` are CSS Color 3 and 4, which SVG 1.1 renderers do not read, so `minifyColor` never writes them. It leaves `lab()` and the like alone, since browsers keep more of them than a hex color can.
- **Where the matrix is unknown, nothing is rounded,** as in `<defs>`, a nested `<svg>`, or a path that a `<use>` may draw again at any scale.
- **`applyTransformsToPaths` only where it is shorter,** usually for a translation or a scale, rarely for a rotation, whose sines are long. A path is left alone when anything depends on its coordinates: a transform scales the stroke and places paint servers, markers, clips, masks and filters.
- **Linked gradients and patterns.** One with an `href` takes the transform of the element it links to when it has none of its own, so an identity there is written `scale(1)` rather than removed.
- **Texts are joined** where a removed comment or element stood between two, as `parse` would read the output, so it round-trips.

### Whitespace

- **One set of rules** in `src/shared/whitespace.ts` decides where `removeFormattingWhitespace` removes whitespace and where `stringify(node, { pretty: true })` adds it ([Serialization](#serialization-stringify-module)), so the pass undoes pretty printing.
- **`:empty`** matches an element only without whitespace text, so an element whose only child is whitespace keeps it when a style sheet may use that selector.

### Invisible elements

- **The paint is that of [painted bounds](#painted-bounds),** so both agree on what is visible.
- **What may show stays:** transparent and animated elements, and shapes that a `<use>` may paint.
- **What acts without paint stays:** shapes with markers, a filter or `pointer-events`, those whose size counts for a clip path or a mask around them, the children of a `<switch>`, which would draw the next one, and what has a `<title>` or an ARIA attribute.

### Redundant attributes

- **By the computed value.** A property goes when its computed value stays the same without it, so an initial value stays where an ancestor sets another one.
- **Only known values.** A browser ignores a value that is not valid and uses another. So a value counts only when it is known to be valid, and most named colors, `var()` and lengths in other units than `px` stay.
- **What a `<use>` may draw** inherits from it too, so it keeps its inherited properties.
- **In a page,** an icon without its `fill="#000"` takes the `fill` around it. The file itself draws the same, so the pass is safe in the sense above.

### Context passes

`removeMetadata`, `removeEditorData` and `removeUnusedIds` remove data that draws nothing but that someone else may read: a page, a link to `file.svg#id`, or an editor that opens the file again.

- **Editors are recognized by the URI of their namespace,** whatever its prefix.
- **Some unused ids stay:** those of `<view>` and `<symbol>`, which are only there for links from outside, whatever their prefix is, and those that are not an ASCII letter or `_` followed by letters, digits, `_` and `-`, such as `123`, which editors rarely generate.
- **`removeUnusedNamespaces` is not a context pass:** a declaration nobody uses changes nothing anyone reads.

### Compared with SVGO

`bun run optimize:compare` compares the passes with SVGO 4 and its default preset. The results, and where SVGO is ahead, are in [Compared with SVGO](website/src/content/docs/benchmarks.md#compared-with-svgo).

### Deferred passes

- **Tree changes.** Collapsing `<g>` elements needs rules for filters, masks and the attributes a group passes on; it would save at most 0.3% of the corpus, and editors show groups as layers.
- **Shapes and merging.** Writing `<rect>`, `<circle>` and the other shapes as `<path>` and merging paths with the same attributes save bytes too, but change the elements a page may style or script.

## Compatibility

- svg-model works with SVG/XML markup. It does not parse JSX: JSX attributes can contain arbitrary JavaScript expressions.
- No DOM APIs are used in `src/`. Browser support means "runs in a browser", not "integrates with live DOM nodes".
- Node.js ≥ 22 is the minimum. Bun is tested from 1.2.23, and Deno in its latest 2.x version.

## Non-goals

- Rendering, canvas or editor UI.
- Parsing JSX/TSX.
- Sanitizing SVG. Parsed documents keep scripts, event handlers and external references and must not be injected into a page as is. `hasScripts` tells whether a document runs code, not whether it is safe.
- Interpreting the DTD beyond text entities, or resolving namespace URIs.
- Every optimization SVGO has: passes are added one at a time, each safe on its own ([Optimization](#optimization)).
- Complete coverage of the SVG specification: modules cover attribute values one kind at a time ([Modules](#modules)).
