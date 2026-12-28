# Architecture

This document records the decisions behind svg-model and the rules that keep the codebase consistent. The design of the modules that work on attribute values is in [MODULES](MODULES.md), the optimization passes are in [OPTIMIZE](OPTIMIZE.md), the measured speed, bundle sizes and optimization results are in [Benchmarks](../website/src/content/docs/benchmarks.md), and the tools, CI and releases are in [TOOLING](TOOLING.md). Decisions marked **Accepted** are settled; **Proposed** ones are still under discussion. When a decision changes, update it here rather than leaving it implicit in code.

## Decision log

| #   | Decision                                                                                                                                                                                                                                                | Status   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| A1  | Single package `svg-model` (called som and published as `@hexlabelposition/som` until v0.7), MIT, TypeScript, ESM-only                                                                                                                                  | Accepted |
| A2  | Zero runtime dependencies                                                                                                                                                                                                                               | Accepted |
| A3  | The parser, serializer and AST are part of svg-model itself, not a dependency on another SVG library                                                                                                                                                    | Accepted |
| A4  | The AST is made of plain objects, mutated in place and copied explicitly with `clone()`                                                                                                                                                                 | Accepted |
| A5  | Pure JavaScript, no DOM: Node.js ≥ 22, Bun, browsers                                                                                                                                                                                                    | Accepted |
| A6  | Round trips are lossless at the tree level; lexical details are normalized ([Parsing and serialization](#parsing-and-serialization))                                                                                                                    | Accepted |
| A7  | Single entry point `svg-model`; modules are not split into subpath exports such as `/spec` or `/paths` ([Public API](#public-api))                                                                                                                      | Accepted |
| A8  | Source organized as folders inside one package, not as workspace packages                                                                                                                                                                               | Accepted |
| A9  | v0.1 scope: `parse`, `stringify` + `attributes`                                                                                                                                                                                                         | Accepted |
| A10 | `parse` is strict: only well-formed XML is accepted; `parseLenient` repairs other input into a tree `parse` reads back ([Parsing and serialization](#parsing-and-serialization))                                                                        | Accepted |
| A11 | Parsing never loads external entities and enforces fixed resource limits                                                                                                                                                                                | Accepted |
| A12 | Parse errors are `SvgParseError` with stable `code` values and a source position                                                                                                                                                                        | Accepted |
| A13 | Dependency pinning policy ([Dependency policy](TOOLING.md#dependency-policy))                                                                                                                                                                           | Accepted |
| A14 | Parsing and serialization are separate modules, `parse` and `stringify`, that do not depend on each other                                                                                                                                               | Accepted |
| A15 | Options only where needed: functions take their data, and an option is added as an optional last `options` argument when a use needs it ([Options](#options))                                                                                           | Accepted |
| A16 | v0.1 `attributes` helpers cover the `style` and `class` attributes; effective values and bulk operations are deferred ([Attributes module](#attributes-module))                                                                                         | Accepted |
| A17 | Mutating helpers return `void`; they return a value only when it tells the caller something new, like `toggleClass` ([Data model](#data-model))                                                                                                         | Accepted |
| A18 | Spec data comes from pinned W3C sources; browser support from MDN BCD is a separate layer that never changes what is valid ([Spec data](MODULES.md#spec-data))                                                                                          | Accepted |
| A19 | A namespace export `import { s } from "svg-model"`, as zod does with `z`, is deferred: esbuild keeps the whole library for it; named exports stay ([Public API](#public-api))                                                                           | Deferred |
| A20 | Spec types take the SVG version as an optional last parameter; without it, a name is valid if any version defines it ([Spec data](MODULES.md#spec-data))                                                                                                | Accepted |
| A21 | Typed reads parse by syntax, without the spec data; a missing or invalid value is `undefined`, and units are kept as written ([Attributes module](#attributes-module))                                                                                  | Accepted |
| A22 | Colors are read and replaced where they are written, in attributes, `style` and `<style>`; selectors, inheritance and `url(#…)` are not resolved ([Colors](MODULES.md#colors))                                                                          | Accepted |
| A23 | Path numbers are kept as exact doubles and written in their shortest form; rounding is never implicit, and absolute coordinates are summed exactly ([Paths](MODULES.md#paths))                                                                          | Accepted |
| A24 | Path bounds are exact, as `getBBox()` measures them: curves and arcs up to their extremes, only what is drawn; transforms and stroke are left out ([Geometry](MODULES.md#geometry))                                                                     | Accepted |
| A25 | Path length is the length of the true curves, to a relative error below 10⁻¹⁰; browsers measure arcs about 0.014% longer ([Geometry](MODULES.md#geometry))                                                                                              | Accepted |
| A26 | Transforms are 2D matrices `{ a, b, c, d, e, f }`, read in the SVG 1.1 syntax that browsers apply in the attributes, with plain numbers ([Transforms](MODULES.md#transforms))                                                                           | Accepted |
| A27 | A matrix applied to path data maps arcs to arcs exactly, `sweep` flipped by a reflection; the result is normalized ([Transforms](MODULES.md#transforms))                                                                                                | Accepted |
| A28 | Bundle sizes are measured one way: `bun build --minify` of one entry per export of `dist/`, gzip level 6, in kB of 1000 bytes ([Tools](TOOLING.md#tools))                                                                                               | Accepted |
| A29 | Optimization passes are separate functions; safe means the same picture of the file on its own; precision is always explicit ([OPTIMIZE](OPTIMIZE.md))                                                                                                  | Accepted |
| A30 | Lenient parsing is a separate function, `parseLenient`, not an option of `parse`, so a bundle of `parse` alone does not grow ([Parsing and serialization](#parsing-and-serialization))                                                                  | Accepted |
| A31 | `parse(input, { positions: true })` adds the source range of every node as an optional `position` field; `stringify()` ignores it ([Source positions](#source-positions))                                                                               | Accepted |
| A32 | `stringify(node, { pretty: true, indent })` indents element-only content by the whitespace rules of `removeFormattingWhitespace`, which undoes it ([Serialization](#serialization-stringify-module))                                                    | Accepted |
| A33 | `shapeToPath(element)` reads a shape from the element alone: `[]` when it draws nothing, `undefined` when a value is invalid or depends on the viewport or font ([Shapes](MODULES.md#shapes))                                                           | Accepted |
| A34 | `getPointAtLength(path, distance)` gives the point and the tangent angle in degrees on the true curve; a distance outside the path gives its nearest end ([Point at a length](MODULES.md#point-at-a-length))                                            | Accepted |
| A35 | `measurePath(path)` measures a path once and returns its length and a function for points on it; the measure is a snapshot, and no function caches by path object ([Measuring once](MODULES.md#measuring-once))                                         | Accepted |
| A36 | `prefixIds(parent, prefix)` renames every `id` and the references to it in place; it returns `false` and changes nothing when it cannot update every reference ([References](MODULES.md#references))                                                    | Accepted |
| A37 | `getElementMatrix(root, element)` and `getElementMatrices(root)` give matrices in the units of the root, and `undefined` where CSS or a relative value decides or an element is drawn elsewhere ([Element matrices](MODULES.md#element-matrices))       | Accepted |
| A38 | `getElementBounds(root, element)` and `getElementBoundsMap(root)` measure the geometry an element draws, tight and without the stroke, in the units of the root; a text makes them `undefined` ([Element bounds](MODULES.md#element-bounds))            | Accepted |
| A39 | With `painted`, element bounds include the stroke, exactly, and leave out shapes without a fill and a stroke ([Painted bounds](MODULES.md#painted-bounds))                                                                                              | Accepted |
| A40 | `fitViewBox(document)` only trims, keeps `width` and `height`, and returns `false` without a change when trimming might spoil the drawing ([Fit the viewBox](MODULES.md#fit-the-viewbox))                                                               | Accepted |
| A41 | `removeInvisibleElements(document)` removes what draws nothing in the file itself, also with `display="none"`; transparent and referenced elements stay ([Invisible elements](OPTIMIZE.md#invisible-elements))                                          | Accepted |
| A42 | `simplifyPath(path, tolerance)` replaces curves and arcs one for one within a tolerance; `simplifyPaths(document)` takes 10⁻⁴ of the drawing and leaves strokes and markers alone; `roundPaths` stays as it is ([Simplifying](OPTIMIZE.md#simplifying)) | Accepted |
| A43 | `removeRedundantAttributes(document)` removes what leaves the computed style as it is, or what a shape does not use; a page may then pass on its own `fill`; groups are not collapsed ([Redundant attributes](OPTIMIZE.md#redundant-attributes))        | Accepted |
| A44 | `optimizeDocument(document)` is the preset: every safe pass, rounding and simplifying included, without options or context passes; its exact output may change in a minor version ([The preset](OPTIMIZE.md#the-preset))                                | Accepted |
| A45 | `prefixClasses(parent, prefix)` renames the classes that a `<style>` selects and `@keyframes` in place, under the same all or nothing rule as `prefixIds`; classes no `<style>` selects stay for the page ([References](MODULES.md#references))         | Accepted |
| A46 | `findReferences(parent, id)` lists the elements and attributes that refer to an id, and `complete: false` when some may be missing, instead of no result ([References](MODULES.md#references))                                                          | Accepted |
| A47 | `createSprite(icons)` makes a new document with a `<symbol>` for each icon, with its names prefixed, and throws for an icon that would change others ([Sprites](MODULES.md#sprites))                                                                    | Accepted |
| A48 | `splitPath(path)` gives each subpath as a normalized path with its own `M`, also after a `Z` that no moveto follows, and leaves nothing out ([Splitting into subpaths](MODULES.md#splitting-into-subpaths))                                             | Accepted |
| A49 | `reversePath(path)` draws the whole path from its end to its start, subpaths in the opposite order; a closed subpath stays closed and keeps its start ([Reversing](MODULES.md#reversing))                                                               | Accepted |
| A50 | `pathToCubics(path)` gives only `M`, `C` and `Z`, lines as curves too; an arc becomes a curve for each quarter turn, at most 0.03% of the radius off, without an option ([Converting to cubic curves](MODULES.md#converting-to-cubic-curves))           | Accepted |
| A51 | `lab()`, `lch()`, `oklab()` and `oklch()` colors outside of sRGB normalize to hex with each channel clamped, as browsers draw them on an sRGB canvas; `minifyColor` leaves these notations as written ([Normalization](MODULES.md#normalization))       | Accepted |
| A52 | Colors are also read and replaced in `from`, `to` and `values` of the animations of a color property, not in `by` or additive ones ([Where colors are read](MODULES.md#where-colors-are-read))                                                          | Accepted |
| A53 | A text has bounds only when the page measures it: `measureText` gives its `getBBox()`; not for a text in a `<use>`, nor in `fitViewBox` ([Text measured by the page](MODULES.md#text-measured-by-the-page))                                             | Accepted |
| A54 | Matrices and bounds read the CSS `transform`, `translate`, `rotate` and `scale` of a `style` attribute with absolute units; relative and 3D values and a `<style>` still give `undefined` ([CSS transforms](MODULES.md#css-transforms))                 | Accepted |
| A55 | `transform-box: fill-box` in `style` is read, with the origin and percentages relative to the geometry of the element, at the price of larger matrix functions ([Fill boxes](MODULES.md#fill-boxes))                                                    | Accepted |
| A56 | `parseLenient` reports its repairs to `onRepair`, with stable codes and positions, exactly for input that `parse` rejects ([Parsing and serialization](#parsing-and-serialization))                                                                     | Accepted |
| A57 | `extractSvgs` reads the `<svg>` elements of an HTML page by the rules of HTML, as documents with their place in the page; without the page's styles and with common entities only ([Extracting from HTML](#extracting-from-html-extractsvgs))           | Accepted |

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
- **Mutating helpers return `void` (A17).** Returning the node would suggest a new copy, as in immutable APIs, and invite `const b = addClass(a, "x")` with `b === a` as a surprise; nested calls are no shorter than two statements anyway. A helper returns a value only when it tells the caller something they could not see before the call, as DOM does: `toggleClass` returns whether the class is present afterwards.

New node fields may only be added as optional fields. Changing or removing an existing field is a major release.

## Module structure

One package, organized by domain folders. Each folder is treated as an internal package with an explicit public surface. Unit tests sit next to the code they test.

```text
svg-model/
├── src/
│   ├── index.ts            # root entry: re-exports the public API of each module
│   ├── ast/                # node types, getRoot, clone, walk/find, type guards
│   │   ├── types.ts        #   node types
│   │   └── index.ts
│   ├── parse/              # parser: string → AST
│   │   ├── parse.ts        #   parse
│   │   ├── lenient.ts      #   parseLenient
│   │   ├── html.ts         #   extractSvgs
│   │   ├── html-names.ts   #   names of elements and attributes in HTML
│   │   ├── html-references.ts # references in HTML
│   │   ├── repairs.ts      #   what parseLenient repaired
│   │   ├── errors.ts       #   SvgParseError, SvgParseErrorCode
│   │   ├── scanner.ts      #   cursor and low-level reading shared by the files below
│   │   ├── markup.ts, entities.ts, doctype.ts, declaration.ts, namespaces.ts, limits.ts
│   │   ├── *.test.ts
│   │   └── index.ts
│   ├── stringify/          # serializer: AST → string
│   │   ├── stringify.ts    #   stringify
│   │   ├── escape.ts
│   │   ├── *.test.ts
│   │   └── index.ts
│   ├── attributes/            # attribute helpers ([Attributes module](#attributes-module))
│   │   ├── style.ts           #   parseStyle, stringifyStyle (value level)
│   │   ├── style-property.ts  # get/set/removeStyleProperty
│   │   ├── class.ts           #   has/add/remove/toggleClass
│   │   └── index.ts
│   ├── spec/               # element and attribute data per SVG version
│   │   ├── generated/      # output of scripts/generate-spec, committed
│   │   └── index.ts
│   ├── colors/             # color values ([Colors](MODULES.md#colors))
│   │   ├── color.ts        #   parseColor, stringifyColor, color types
│   │   ├── named.ts        #   named color table
│   │   ├── normalize.ts    #   normalizeColor
│   │   ├── extract.ts      #   extractColors
│   │   ├── replace.ts      #   replaceColor
│   │   ├── minify.ts       #   minifyColor, minifyColors
│   │   ├── scan.ts         #   finds colors in a tree, SvgColorUse
│   │   └── index.ts
│   ├── paths/              # path data ([Paths](MODULES.md#paths))
│   │   ├── types.ts        #   SvgPathSegment and one type per command
│   │   ├── parse.ts        #   parsePath
│   │   ├── stringify.ts    #   stringifyPath
│   │   ├── normalize.ts    #   normalizePath
│   │   ├── split.ts        #   splitPath
│   │   ├── reverse.ts      #   reversePath
│   │   ├── round.ts        #   roundPath
│   │   ├── minify.ts       #   minifyPath
│   │   └── index.ts
│   ├── transforms/         # transform lists and matrices ([Transforms](MODULES.md#transforms))
│   │   ├── types.ts        #   SvgTransformFunction, one type per function, SvgMatrix, SvgPoint
│   │   ├── functions.ts    #   argument names and counts of each function
│   │   ├── parse.ts        #   parseTransform
│   │   ├── stringify.ts    #   stringifyTransform
│   │   ├── matrix.ts       #   getTransformMatrix, multiplyMatrix, invertMatrix, transformPoint
│   │   ├── minify.ts       #   minifyTransform
│   │   └── index.ts
│   ├── geometry/           # measuring path data ([Geometry](MODULES.md#geometry))
│   │   ├── bounds.ts       #   getPathBounds, SvgBounds
│   │   ├── length.ts       #   getPathLength
│   │   ├── point.ts        #   getPointAtLength, SvgPathPoint
│   │   ├── measure.ts      #   measurePath, SvgPathMeasure
│   │   ├── transform.ts    #   transformPath
│   │   ├── cubics.ts       #   pathToCubics, SvgCubicPathSegment
│   │   ├── simplify.ts     #   simplifyPath
│   │   ├── stroke.ts       #   the edges of a stroke
│   │   ├── arc.ts          #   arcs in center parameterization
│   │   ├── quadrature.ts   #   adaptive Gauss-Legendre quadrature
│   │   ├── polynomial.ts   #   roots of quadratics and cubics in (0, 1)
│   │   └── index.ts
│   ├── shapes/             # shapes as path data ([Shapes](MODULES.md#shapes))
│   │   ├── shape-to-path.ts #  shapeToPath
│   │   ├── size.ts         #   lengths in user units
│   │   └── index.ts
│   ├── layout/             # where elements are ([Layout](MODULES.md#layout))
│   │   ├── bounds.ts       #   getElementBounds, getElementBoundsMap
│   │   ├── css-transform.ts #  transforms in `style`
│   │   ├── fit.ts          #   fitViewBox
│   │   ├── matrix.ts       #   getElementMatrix, getElementMatrices
│   │   ├── paint.ts        #   what fill and stroke paint
│   │   ├── place.ts        #   the matrix from an element to its parent
│   │   └── index.ts
│   ├── references/         # references to ids and classes ([References](MODULES.md#references))
│   │   ├── prefix.ts       #   prefixIds
│   │   ├── classes.ts      #   prefixClasses
│   │   ├── insert.ts       #   inserting a prefix
│   │   ├── find.ts         #   findReferences
│   │   ├── tokens.ts       #   the parts of a style sheet
│   │   ├── selectors.ts    #   finding selectors that match in the whole page
│   │   ├── scan.ts         #   finding them in attributes and style sheets
│   │   └── index.ts
│   ├── sprite/             # createSprite ([Sprites](MODULES.md#sprites))
│   ├── optimize/           # document passes ([OPTIMIZE](OPTIMIZE.md))
│   │   ├── document.ts     #   optimizeDocument
│   │   ├── comments.ts     #   removeComments
│   │   ├── paths.ts        #   minifyPaths
│   │   ├── transforms.ts   #   minifyTransforms
│   │   ├── precision.ts    #   getPathPrecision
│   │   ├── round.ts        #   roundPaths
│   │   ├── simplify.ts     #   simplifyPaths
│   │   ├── drawn.ts        #   paths whose scale is known
│   │   ├── metadata.ts     #   removeMetadata
│   │   ├── editor.ts       #   removeEditorData
│   │   ├── ids.ts          #   removeUnusedIds
│   │   ├── invisible.ts    #   removeInvisibleElements
│   │   ├── redundant.ts    #   removeRedundantAttributes
│   │   ├── namespaces.ts   #   removeUnusedNamespaces
│   │   ├── whitespace.ts   #   removeFormattingWhitespace
│   │   ├── apply.ts        #   applyTransforms
│   │   ├── children.ts     #   removing children, prefixes of names
│   │   ├── tree.ts         #   containers, links, style sheets, declared values
│   │   └── index.ts
│   └── shared/             # helpers used by several modules (XML character rules, CSS tokenizer, number scanner, …), never exported
├── test/
│   ├── api-docs.test.ts    # every public export has TSDoc and a return type
│   ├── corpus.test.ts      # every fixture parses, round-trips, prints stably
│   ├── round-trip.test.ts  # property-based parse ↔ stringify tests (A6)
│   └── fixtures/           # Figma, Illustrator, Inkscape, SVGO inputs + licenses/
├── scripts/
│   ├── benchmarks/         # vitest bench suites for parse and stringify vs svgson and svg-parser
│   ├── package/            # test of the packed and installed package
│   └── generate-spec/      # builds src/spec/generated from spec sources
├── .github/                # CI, docs, release workflows; Dependabot
├── docs/                   # documentation for those who change the code
│   ├── ARCHITECTURE.md     # decisions, data model, module structure, API, parsing
│   ├── MODULES.md          # spec data, colors, paths, geometry, transforms, shapes, layout, references, sprites
│   ├── OPTIMIZE.md         # optimization passes
│   └── TOOLING.md          # tools, CI, releases, bundle sizes, dependencies
├── website/                # documentation site for users, a project of its own
└── README.md
```

### Boundary rules

1. **A folder's `index.ts` is its public boundary.** Code outside a folder imports only from that folder's `index.ts`, never from its internal files. Enforced with `eslint-plugin-boundaries`, which also rejects any package or Node.js built-in imported from library code (A2).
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

   `spec` uses `attributes` for the `style` attribute; `attributes` never uses `spec`, so its helpers pull no spec data into a bundle (A21). `colors` also uses `ast` and `shared` directly: the CSS tokenizer that `attributes` uses for `style` lives in `shared`, so `colors` reads `style` attributes and `<style>` sheets with it ([Colors](MODULES.md#colors)).

   `parse` and `stringify` never import each other (A14). They share only `ast` and `shared`, such as the XML character rules, so either one can be used, tested and tree-shaken on its own. Code that needs both, like the round-trip tests, lives outside them in `test/`.

3. **Value-level utilities do not depend on `ast`.** Functions like `parsePath("M0 0 L10 10")` or `parseColor("#fff")` work on strings, so they are usable with framework props, DOM attributes or any other source. AST-level functions (`replaceColor(doc, …)`) are built on top of them.
4. **`shared/` is never exported**, directly or through re-exports.
5. **A future separate package** is extracted from a folder into a workspace only when it needs its own dependencies or release cycle.

## Public API

- `svg-model` is the only entry point and exports the whole public API (A7).
- `src/index.ts` lists every export by name. A module may also export functions for other modules, and `export *` would make those public; ESLint rejects it there. A new public function is added to the `index.ts` of its module and to `src/index.ts`.
- `package.json` `exports` lists exactly `.` and `./package.json`; tsdown builds one entry (`platform: "neutral"`, `target: "es2022"`, ESM, `.d.ts`).
- Core exports: `parse`, `parseLenient`, `extractSvgs`, `stringify`, `getRoot`, `clone`, `SvgParseError` and all node types.
- Options only where needed (A15). Each function takes its data; an option is added as an optional last argument when a use needs it, which is not a breaking change ([Options](#options)). `parse` takes `positions` (A31).

### Single entry point

Modules are not published as subpath exports such as `svg-model/spec` or `svg-model/paths` (A7). Bundlers already drop what is not imported, so subpaths would not make bundles smaller; they would only add import paths to choose from and entries to keep stable, since removing or renaming a subpath is a breaking change. These rules keep the single entry point workable:

1. Export names are unique across the library, because the root entry point re-exports every module: `parsePath` and `parseColor`, not two functions named `parse`.
2. Modules have no side effects at import time and no shared state that changes a result, so unused code is tree-shaken and every call gives the same result for the same input. The one kind of state allowed is a bounded cache of a pure check, which cannot change a result: `stringify` keeps up to 1,024 names it found valid, since documents repeat a few names many times, and a cache per call costs more than it saves on small icons. Top-level values are built from literals only: `new Map([…])` and `new Set([…])` of literals are fine, but no other calls, such as `[…].map(…)`. Bundlers know the first kind has no side effects and drop it when unused; they cannot tell that of an arbitrary call, so they keep it, and everything it uses, in every bundle, even one that imports only `parse` (checked with Bun 1.4 and rolldown).

The one possible exception is a React integration, an open question: adding an entry point or a package is not a breaking change. It would need `react` as a peer dependency, which the main entry point cannot have (A2), so it would be a separate entry point, `svg-model/react`, or a separate package ([Module structure](#module-structure), rule 5). That choice is made if the integration is added.

### Namespace export (deferred)

A namespace export like zod's `z` was planned (A19):

```ts
import { s } from "svg-model";

const document = s.parse(input);
```

It is deferred because it breaks tree-shaking. A measurement before v1.0 compared gzipped bundles of one call, `parse` (5.0 kB alone) and `minifyPath` (2.3 kB alone), with Bun 1.4, esbuild 0.28, Rolldown 1.3 (used by Vite), Rollup 5 and webpack 5:

- **tsdown builds `s` as an object.** It turns `export * as s` into an object that holds all exports, with one file or with `--unbundle`, and no bundler drops unused properties of an object: `s.parse` gives 30 kB, the whole library, in Bun, esbuild, Rolldown and Rollup.
- **esbuild keeps a re-exported namespace whole.** With `export * as s` written by hand, as zod ships it, Bun, Rolldown, Rollup and webpack drop what is not used, but esbuild still bundles all 30 kB. The build cannot fix this: the application picks the bundler.
- **`import * as s from "svg-model"` already works.** A namespace that the application imports itself is tree-shaken by all five bundlers, with the same sizes as named imports, and gives the same `s.` completion. README shows it.

So named exports stay the only API. Adding `s` later is a new export, not a breaking change, so it can come in any later release. It is reconsidered when esbuild drops unused members of a re-exported namespace; the JavaScript build would then emit `export * as s` as written, with `tsc` or a hand-written file, not through tsdown.

- Every exported function has an explicit return type and TSDoc comment.
- Every build is validated with publint and arethetypeswrong (`esm-only` profile, `error` level).

## Parsing and serialization

### Parsing (`parse` module)

- Input is a string; streaming is out of scope.
- **Strict (A10).** Only well-formed XML is accepted. `extractSvgs` reads SVG in HTML.
- **Any root element.** `parse()` checks that the input is well-formed XML, not that it is SVG: the root can be `<svg>`, a prefixed `<svg:svg>`, a fragment such as `<symbol>` or `<g>`, or any other element. Telling whether a document is SVG needs namespace and element data, so it belongs to `spec`.
- **Errors (A12).** `parse()` throws `SvgParseError` with `code`, `line`, `column` and `offset`. `line` and `column` start at 1; columns and offsets count UTF-16 code units, like string indexes. Codes: `MALFORMED_XML`, `MISSING_ROOT`, `UNDECLARED_PREFIX`, `UNDEFINED_ENTITY`, `EXTERNAL_ENTITY`, `UNSUPPORTED_ENTITY` and the limit codes `MAX_INPUT_LENGTH_EXCEEDED`, `MAX_DEPTH_EXCEEDED`, `MAX_ENTITY_EXPANSIONS_EXCEEDED`, `MAX_EXPANDED_LENGTH_EXCEEDED`. Existing codes change only in major releases; new codes may appear in minor ones; message text may change at any time.
- **Resource limits (A11).** External entities are never loaded. Input length (64 Mi chars), nesting depth (1,024), entity expansions (10,000, nested ones included) and expanded text length (1 Mi chars in total) are limited; predefined entities and character references do not count. The limits are fixed for now.
- **Entities.** Text entities declared in the internal DTD subset are expanded (Adobe Illustrator uses them). Entities containing markup throw `UNSUPPORTED_ENTITY`. The DTD is otherwise not interpreted: no parameter entities, no `<!ATTLIST>` defaults.
- **Whitespace** is kept as it is in the source, including whitespace-only text between elements.

### Source positions

`parse(input, { positions: true })` adds a `position` to every node (A31): `{ start, end }`, each a `SvgSourcePoint` `{ line, column, offset }` counted as in `SvgParseError`. Editors and linters use it to map a node back to the source.

- **Ranges.** `start` is the first character of the node and `end` the character after it, so `input.slice(start.offset, end.offset)` is the node as written. An element covers its start tag, content and end tag; text covers the text as written, before references are decoded. Siblings cover the input between them without gaps; the XML declaration is a field, not a node, and has no position.
- **Off by default.** Without the option the tree has no `position` fields, and parsing is as fast as before: points are computed only when asked for, scanning the input once.
- **Only the parsed source.** `stringify()` ignores positions, and no function updates them when the tree changes. `clone()` copies them.
- **`parseLenient` does not take it.** Repaired markup has no source range of its own, such as an element closed by a later end tag. Positions there can come when a use needs them.

### Lenient parsing (`parseLenient`)

`parseLenient(input)` reads markup that `parse` rejects, such as SVG written by hand or by tools that do not produce well-formed XML (A30).

- **Guarantee.** The result is always a tree that `stringify` writes and `parse` reads back unchanged, and `parseLenient` reads that output back unchanged too. Well-formed input gives the same tree as `parse`; the corpus test checks this for every file and icon.
- **A separate function** (A30). Repairing needs code that `parse` does not: as an option of `parse`, it would be in every bundle that parses. `parseLenient` reuses the readers of `parse` for references, the doctype and the XML declaration, and a bundle of `parse` alone is unchanged. Its size is in [Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes).
- **Repairs:**
  - Prefixes used without a declaration are declared on the root element: `xlink` and `svg` with their namespaces, others with `urn:svg-model:undeclared:prefix`. Of two attributes with the same local name in the same namespace, the first is kept.
  - A reference to an unknown entity, such as `&nbsp;`, and a `&` that starts no reference are text. A character reference to a character not allowed in XML gives U+FFFD. There is no table of HTML entities: it has over 2,000 names.
  - Attribute values may be unquoted, up to whitespace or `>`, or left out, as `""`. A quoted value without its closing quote ends at the next `>`. `<` is allowed in values. Of repeated attributes the first is kept, as in HTML. Attribute names and namespace declarations that `parse` rejects are dropped.
  - Unclosed elements are closed. An end tag closes the innermost open element of its name and the elements inside it; an end tag that matches no open element is skipped. A `<` that starts no markup is text.
  - Unterminated comments and processing instructions run to the end of the input. `--` in a comment becomes `- -`, and a trailing `-` gets a space. An unterminated CDATA section becomes text, since written back as CDATA a value ending with `]` would read back shorter. Processing instructions with a target that is not a name without a colon, or `xml`, are dropped.
  - The root is the first element. Text other than whitespace, CDATA and elements outside it are dropped; comments, processing instructions and whitespace are kept. The XML declaration is read after leading whitespace; a malformed or later one is dropped. A doctype is read in any case; a malformed one, or one after the root, is dropped with its entities.
  - Characters not allowed in XML, lone surrogates included, become U+FFFD before parsing, so offsets in errors still point into the input. In a name, U+FFFD is a valid name character and stays in it.
- **Not relaxed.** External entities are never loaded and all resource limits apply (A11). Declared entities are expanded as `parse` expands them, so an entity that contains markup or a malformed reference still throws. Input without any element throws `MISSING_ROOT`.
- **Report of repairs** (A56). The option `onRepair` is called with an `SvgRepair` for each repair: a stable `code`, the `name` of the element, attribute, prefix or entity if there is one, and `line`, `column` and `offset` in the input, as in `SvgParseError`.
  - Input that `parse` accepts has no repairs, and input that it rejects has at least one. Property tests check both on random markup and damaged files, and the corpus test the first.
  - The calls come after parsing, in the order of the input, and not at all when `parseLenient` throws. So the result is complete, and lines are counted in one pass.
  - One problem may have more than one repair: a tag cut off at the end is unterminated and its element unclosed. What is in a dropped element is not reported, only the element. An undeclared prefix is reported once, where it is used first.
  - There is no message: a program shows its own, in the language of its user.
  - The codes are listed at `SvgRepairCode`.

### Extracting from HTML (`extractSvgs`)

`extractSvgs(html)` returns the `<svg>` elements written in an HTML page, each as a document with its `position` in the page (A57).

- **Read as HTML,** not repaired as XML, by the rules a browser has for SVG in a page: names in any case get their SVG spelling, attribute values need no quotes, comments end at `--!>` too, and a `<div>` or the end tag of an element around ends an `<svg>` that is not closed. An `<svg>` in a comment, a `<script>`, `<style>`, `<textarea>`, `<title>`, `<iframe>` or an attribute is none.
- **Guarantee.** `stringify` writes each document and `parse` reads it back unchanged, as for `parseLenient`. For that, `xmlns` and `xmlns:xlink` are declared, HTML in a `<foreignObject>`, `<desc>` or `<title>` gets its own `xmlns`, attributes with a name XML does not allow, such as `@click`, are dropped, and so are such elements with their content.
- **Put back.** A changed `<svg>` can replace the range of its `position`: read as HTML again, what `stringify` writes gives the same tree. This does not hold for one with HTML in it, since XML writes an empty `<div>` as `<div/>`, which HTML takes for a start tag.
- **HTML inside an `<svg>`** is read in a simple way: void elements, end tags that may be left out, and elements that hold only text. Not read as in a browser are formatting that is closed out of order, and content that is misplaced in a table.
- **One difference on purpose.** After `<foreignObject><div></svg>`, a browser takes the rest of the page into the `<svg>`. Here the end tag closes it.
- **Entities.** 32 common names, such as `&nbsp;`, `&copy;` and `&mdash;`, and numbers. All 2,231 would be larger than the rest of the function. Others stay as text and are reported.
- **`onRepair`** reports what a browser repairs, with the codes of `parseLenient`. What HTML allows is not reported, nor anything outside of the `<svg>` elements.
- **Not included:** styles of the page, symbols in another `<svg>`, and SVG in files or `data:` addresses.
- **A separate function,** so that `parse` and `parseLenient` do not grow.
- **Tests.** In the three browsers, 2,000 random pages per run give the trees of `DOMParser`.

### Serialization (`stringify` module)

- Works on any tree that matches the AST types, whether it came from `parse()` or was built by hand. Takes a document or a single node, such as `getRoot(document)`.
- Writes the tree as it is by default: no indentation is added and no whitespace is removed.
- **Pretty printing (A32).** With `pretty: true`, each element, comment and processing instruction of element-only content goes on its own line, indented by `indent` spaces per level (2 by default; a `RangeError` for anything but a non-negative integer), in place of the whitespace-only text there; elements left with no children are written as `<name/>`. Top-level nodes go on lines of their own. Content where whitespace may be drawn or read is written as it is, descendants included, by the rules of `removeFormattingWhitespace` ([Whitespace](OPTIMIZE.md#whitespace)): `<text>` and the other text content elements, `<style>`, `<script>`, `<title>`, `<desc>`, `<metadata>`, `<foreignObject>`, `xml:space="preserve"`, mixed content, CDATA and prefixed elements. So `removeFormattingWhitespace` gives the same tree for a document and for its pretty output read back, in documents it does not leave alone, and pretty output formats to itself; the corpus and property tests check both. `indent` without `pretty` is ignored.
- Attributes are written in double quotes; elements without children are written as `<name/>`.
- Text and attribute values are escaped as needed. Characters that `parse()` would normalize are written as character references: `\r` in text, and tab, `\n` and `\r` in attribute values.
- **Output always reads back.** Every character is checked to be allowed in XML, and anything that cannot be written so that `parse()` returns the same tree throws a `TypeError`: invalid names, `--` in a comment, `]]>` in CDATA, `?>` in a processing instruction, `\r` where it cannot be escaped, non-whitespace text outside the root element, or a document without exactly one root element. Namespace prefixes are not checked.

### Round-trip guarantee (A6)

- For any document from `parse()`, `parse(stringify(doc))` is deeply equal to `doc`.
- Kept: element order, text including whitespace, comments, CDATA, processing instructions, the XML declaration, DOCTYPE, namespaces, attribute order, unknown elements and attributes.
- Normalized: quote style, entity spelling and whitespace inside tags.

### Options

`parse` takes `positions` ([Source positions](#source-positions)) and `stringify` takes `pretty` and `indent` (A32); no other function takes options yet. Every option has this form, for every function alike:

- One `options` object as the optional last argument: `parse(input, options?)`.
- Every field is optional, and `{}` gives the same result as no argument.
- Field names are camelCase, such as `maxDepth`, and mean the same in every function that takes them.

#### Deferred options

Adding an option is not a breaking change (A15). The candidates, and what would bring each back:

- **Trimming whitespace-only text** (`parse`). Removing text changes the tree and can change rendering, so it is an optimization pass of its own (A29), `removeFormattingWhitespace` ([Whitespace](OPTIMIZE.md#whitespace)), run after `parse`. Neither an option nor a separate function such as `parseTrimmed` is added: whether whitespace may go depends on the whole document, a `<script>`, an event handler or `:empty` anywhere in it, so the parser could only collect the text nodes and decide at the end, with a second copy of the parse loop and of the rules; and the pass also works after `parseLenient` and on trees built by hand. Run after `parse`, the pass adds 15–20% to its time on the icon sets and the 1.1 MB sprite, against 5–11% for any walk over the fresh tree that reads the attribute names, as the check for event handlers must, so a function in the parser would save about 10–15 percentage points. Returns when a real use, such as a build of thousands of icons, needs that time.
- **Configurable limits** (`parse`, `parseLenient`). The fixed limits leave a wide margin over real files: measured for svg-serde on 16,904 files (icon sets, KDE Oxygen icons from Inkscape and Illustrator, the W3C SVG 1.1 test suite and large Wikimedia Commons maps), the deepest nesting is 13 levels and Illustrator files expand at most 7 entity references into 242 characters, while 99.9% of files are below 3.2M characters. A lower input limit is a check of `input.length` before parsing; lower depth and entity limits are not needed, since the defaults already stop the attacks they are for. The one case the fixed limits rule out is a trusted file over 64 Mi characters: one Wikimedia map has 90.8M. Returns, as options with the same names in both functions, such as `maxInputLength`, when a real use needs to parse such files.

### Performance rules

- No intermediate token arrays where a single pass works, no repeated parsing within one operation chain.
- Search with native code, not character loops in JavaScript: `indexOf()` and `includes()` find the next delimiter, and one regular expression pass checks that every character of the input or of a value is allowed in XML. Engines run both with vectorized code, several times faster than testing each character. Regular expressions do not parse markup: they only find characters.
- `parse` and `stringify` are benchmarked separately. Benchmarks measure the built `dist/`, the same entry point consumers use. Claims about speed in docs must come from the benchmark suite.

## Attributes module

Because attributes are already a plain object, `attributes` must add behavior that plain access does not give, not wrap `el.attributes[name]` in functions. v0.1 contains helpers for the `style` and `class` attributes (A16). Mutating helpers return `void`, except `toggleClass` (A17).

### `style` attribute

- **Value level** (rule 3 in [Module structure](#module-structure), no `ast` import): `parseStyle(text)` returns a property map, `stringifyStyle(properties)` writes one as `name: value; name: value`. Declarations are split with a small CSS tokenizer, so `;` and `:` inside strings, `url(…)` and comments do not break them. Values are trimmed and kept as written, including `!important` and comments inside them. Invalid declarations (no `:`, an invalid name, an empty value) are skipped, as CSS does.
- **Element level:** `getStyleProperty(el, name)`, `setStyleProperty(el, name, value)`, `removeStyleProperty(el, name)`. Only the affected declaration is rewritten; other declarations, their order, comments and spacing stay as they are.
- **Duplicates** follow CSS: `get` and `parseStyle` return the last declaration, or the last `!important` one if there is one, since it wins over any later declaration that is not. `set` writes into the last one and removes the earlier ones, so the new value is the only one left. `remove` removes all of them.
- **Names** are compared ASCII case-insensitively, except custom properties (`--name`), which are case-sensitive. `parseStyle` returns them lowercased.
- **Written declarations always read back.** `setStyleProperty` and `stringifyStyle` throw a `TypeError` for an empty value or one that does not close its strings, comments and brackets or contains a top-level `;`, so it cannot swallow the declarations after it.
- When the last declaration is removed, the `style` attribute is removed too.

### `class` attribute

- `hasClass(el, name)`, `addClass(el, name)`, `removeClass(el, name)`, `toggleClass(el, name)`.
- Semantics follow DOM `classList`: tokens are separated by ASCII whitespace, `add` appends a missing token at the end, existing tokens keep their order. An unchanged list is not rewritten; a changed one is written with single spaces and without duplicates.
- When the last token is removed, the `class` attribute is removed too.

### Typed reads

Typed reads parse attribute values that are numbers, lengths and similar simple kinds (A21). Each kind has a value-level parser and an element-level reader that parses one attribute with it ([Module structure](#module-structure), rule 3):

| Kind                     | Value level                 | Element level                     | Result                   |
| ------------------------ | --------------------------- | --------------------------------- | ------------------------ |
| `number`                 | `parseNumber`               | `getNumber(el, name)`             | `number`                 |
| `integer`                | `parseInteger`              | `getInteger(el, name)`            | `number`                 |
| `number-list`            | `parseNumberList`           | `getNumberList(el, name)`         | `number[]`               |
| `number-optional-number` | `parseNumberPair`           | `getNumberPair(el, name)`         | `[number, number]`       |
| `number-or-percentage`   | `parseNumberOrPercentage`   | `getNumberOrPercentage(el, name)` | `SvgNumberOrPercentage`  |
| `length`                 | `parseLength`               | `getLength(el, name)`             | `SvgLength`              |
| `length-list`            | `parseLengthList`           | `getLengthList(el, name)`         | `SvgLength[]`            |
| `angle`                  | `parseAngle`                | `getAngle(el, name)`              | `SvgAngle`               |
| `view-box`               | `parseViewBox`              | `getViewBox(el)`                  | `SvgViewBox`             |
| `preserve-aspect-ratio`  | `parsePreserveAspectRatio`  | `getPreserveAspectRatio(el)`      | `SvgPreserveAspectRatio` |
| enumerations             | `parseKeyword(text, words)` | `getKeyword(el, name, words)`     | one of `words`           |

Colors, paint, path data and transforms have their own milestones (v0.3, v0.4).

- **`undefined` for missing and invalid values.** A missing attribute and a value that does not parse both return `undefined`, like `getStyleProperty`, so reading a document from any source never throws, as browsers ignore an invalid attribute. Plain access (`el.attributes[name]`) tells the two apart.
- **By syntax, not by spec (A21).** The readers parse any attribute, including unknown ones and editor attributes such as `inkscape:*`, and do not check that the spec gives the attribute that kind: `getLength(el, "fill")` parses `fill` as a length. So `attributes` does not depend on `spec` and pulls no spec data into a bundle; the spec types ([Spec data](MODULES.md#spec-data)) tell which reader fits an attribute.
- **Grammar.** Numbers follow CSS `<number>`: `1`, `-.5`, `+2`, `1e3`, but not `5.`, `0x10` or `Infinity`, and a number too large to be finite is invalid. An `e` that no digits follow ends the number, so `1em` is a length. SVG whitespace (space, tab, line feed, form feed, carriage return) around a value is ignored. Lists are separated by whitespace, a comma, or both; an empty list, a leading or trailing comma and two commas in a row are invalid.
- **Units are kept, not converted.** `SvgLength` is `{ value, unit }` with `""` for user units, `"%"`, and the CSS length units, which SVG 2 allows; percentages and relative units need a viewport or font size the attribute does not have. Units are ASCII case-insensitive and returned in their canonical spelling (`mm`, `Q`). Angles work the same way with `deg`, `grad`, `rad` and `turn`; a plain number is in degrees.
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): the readers use no spec data, and a bundle of `parse` alone does not change.
- **Spec rules that are part of the syntax** are applied: `number-optional-number` with one number is that number twice, a `viewBox` with a negative width or height is invalid, and `preserveAspectRatio` keywords are case-sensitive and may start with SVG 1.1's `defer`. Keywords in `parseKeyword` are compared case-sensitively, as SVG attributes define them.

### Presentation values

`getPresentationValue(el, name, version?)` returns the value a property has on the element itself: `{ value, source, important }`, where `source` is `"style"` or `"attribute"`, or `undefined` if neither sets it. It lives in `spec`, because telling a presentation attribute from any other is spec data.

- **The cascade on the element.** A declaration in `style` wins over the presentation attribute, and among declarations the last one wins unless an earlier one is `!important`, as in `getStyleProperty`. `!important` is split off the value into `important`.
- **Only real presentation attributes count.** The attribute is used only if it is a presentation attribute on this element in the version, or in any version when it is left out (A20): in the presentation group, or one of the element's own, such as `cx` on `circle` in SVG 2. An attribute on an unknown or prefixed element does not count; a declaration in `style` always does, for any property.
- **Only the element.** `<style>` sheets, inheritance and initial values are not taken into account, and the colors module does not compute them either ([Colors](MODULES.md#colors)). Values are not checked against the property's syntax, and `inherit` and other CSS-wide keywords are returned as written. `source` says where a value is written, so a caller can change it in the same place.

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
