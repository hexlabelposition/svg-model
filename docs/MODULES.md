# Modules

The design of the modules that work on attribute values: spec data, colors, paths, geometry, transforms, shapes, layout and references to ids. The rules every module follows are in [ARCHITECTURE](ARCHITECTURE.md); the optimization passes are in [OPTIMIZE](OPTIMIZE.md).

## Spec data

`src/spec/generated/` is built by `scripts/generate-spec` from pinned sources and committed. The sources are chosen in A18.

### Versions

- **SVG 1.1** is SVG 1.1 Second Edition (2011). It keeps the elements SVG 2 dropped, such as the SVG fonts, `animateColor`, `tref`, `altGlyph`, `cursor` and `color-profile`.
- **SVG 2** is the editor's draft in [w3c/svgwg](https://github.com/w3c/svgwg) at a pinned commit, not the 2018 Candidate Recommendation: the draft is what the working group maintains and what MDN links to. It includes the modules SVG 2 relies on: Filter Effects, CSS Masking and SVG Animations. The animation elements (`animate`, `set`, `animateMotion`, `animateTransform`, `mpath`) are defined only in SVG Animations, not in the main definitions file.

### Sources

| Data                                    | SVG 1.1                                                                            | SVG 2                                                                                                                                                           |
| --------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Elements and their attributes           | Flat DTD `svg11-flat-20110816.dtd`                                                 | svgwg `master/definitions.xml`, `definitions-filters.xml`, `definitions-masking.xml`, `specs/animations/master/definitions.xml`                                 |
| Attribute groups (core, conditional, …) | DTD parameter entities such as `%SVG.Core.attrib;`                                 | `<attributecategory>` entries                                                                                                                                   |
| Presentation attributes                 | `%SVG.Presentation.attrib;`                                                        | `presentationattributes` of the `presentation` category, plus `geometryproperties` per element                                                                  |
| Value types                             | DTD datatype entities such as `%Length.datatype;` and enumerations in `<!ATTLIST>` | `@webref/css` value syntax for presentation attributes, `@webref/idl` reflected types for other attributes, then SVG 1.1 ([Spec data](#spec-data), Value types) |
| Cross-check of element names            | -                                                                                  | `@webref/elements` (`SVG2`, `filter-effects-1`, `css-masking-1`, `svg-animations`)                                                                              |
| Browser support (separate layer)        | -                                                                                  | `@mdn/browser-compat-data`: `svg.elements` and `svg.global_attributes`                                                                                          |

### Rules

- **Validity comes from the specs only.** Whether an element or attribute exists in a version is decided by the W3C sources. Browser support never adds or removes anything: the browsers do not implement all of SVG 2, but a document that uses an unsupported feature is still valid SVG 2.
- **Browser support is separate data.** BCD's status (`deprecated`, `standard_track`) and the first supported version per engine are generated next to the spec data, for functions that ask for them explicitly. It does not narrow the v0.2 types.
- **webref is a check, not a source.** The generator fails when the element names it reads from svgwg differ from `@webref/elements`, which catches a moved or renamed definitions file.
- **Pinning ([Dependency policy](TOOLING.md#dependency-policy)).** svgwg is pinned to a commit SHA, the DTD to its dated URL and a SHA-256 checksum, and the npm packages to exact versions ignored by Dependabot. Updating a source is a separate commit that regenerates the data.
- **Licenses.** The svgwg files are under the W3C Document License, the DTD under its W3C copyright notice, BCD under CC0, and webref and webidl2 under MIT. Only facts such as names, categories and types are generated, no spec text, and each generated file names its sources and their licenses in a header.

### Generator

`bun run spec:generate` downloads the DTD and the svgwg files, checks each against the SHA-256 in `scripts/generate-spec/sources.ts`, reads the npm packages (`@webref/elements`, `@webref/css`, `@webref/idl` with `webidl2`, BCD) from `node_modules` and writes three modules, formatted with Prettier. `bun run spec:check` builds the same output and fails if it differs from the committed files; CI runs it, so the data always matches its pins.

| File         | Exports                                                                        |
| ------------ | ------------------------------------------------------------------------------ |
| `svg11.ts`   | `svg11Elements`, `svg11Groups`, `svg11PresentationAttributes`                  |
| `svg2.ts`    | `svg2Elements`, `svg2Groups`, `svg2PresentationAttributes`                     |
| `support.ts` | `svgElementSupport`, `svgGlobalAttributeSupport` (BCD, separate from validity) |

- **Shape.** Each element has `groups` (attribute groups it takes as a whole), `attributes` (its other attributes, each with its value type) and `presentation` (those of its attributes that are presentation attributes on this element only, such as `cx` on `circle` in SVG 2). Each group maps its attributes to their value types; an attribute's type may differ between groups (`xlink:show` is fixed to `embed` or `other` in SVG 1.1). Groups keep the names their source uses: `Core` and `GraphicalEvents` in the DTD, `core` and `global event` in svgwg. Names are sorted by UTF-16 code units, and every export is `as const`, so the element and attribute types are derived from it. The generated modules themselves are not exported: `spec/index.ts` exports the types and functions built on them (below), so the shape of the data can change without a breaking change.
- **SVG 1.1.** The DTD is read like an external subset: parameter entities are expanded, the first declaration wins, conditional sections are included or ignored, external entities are never loaded. Groups are the collection entities an `<!ATTLIST>` names directly, such as `%SVG.Core.attrib;`.
- **SVG 2.** Elements are resolved as the svgwg build tools do: an element takes its attribute categories, the shared attributes it names, the shared attributes that list it, its own `<attribute>` entries and its geometry properties; module files fall back to the main file. Unlike the build tools, which index one spec at a time, shared attributes apply across files (SVG Animations adds `timelinebegin` to `svg`), and the presentation attributes come only from the main file, because the copy in `definitions-filters.xml` is the SVG 1.1 list. The files refer to a few names they never define, left over from SVG 1.1 (`document element event`, `style`, `externalResourcesRequired`); these are skipped and listed in the generator, and any new unknown name fails it.
- **Support.** BCD entries are limited to elements and attributes that exist in the generated SVG 1.1 or SVG 2 data, so support never adds a name. For each engine (Blink, Gecko, WebKit, read from Chrome, Firefox and Safari) the version is the first one with full, unprefixed support that has not been removed since, or `false`.

### Value types

Every attribute has a value type: a kind from a fixed list, or the keywords of an enumeration such as `["userSpaceOnUse", "objectBoundingBox"]`. The kinds are svg-model's own vocabulary, defined in `scripts/generate-spec/model.ts`, so each maps to a typed read:

`string`, `number`, `integer`, `number-optional-number`, `number-or-percentage`, `number-list`, `length`, `length-list`, `angle`, `color`, `paint`, `url`, `path-data`, `points`, `transform-list`, `view-box`, `preserve-aspect-ratio`, `script`, `style`, `css`.

- **`length` includes percentages** and plain numbers (user units), as SVG lengths do. **`css`** is a CSS property value no other kind describes, such as `font-family` or `stroke-dasharray`; **`string`** is any other text, such as IDs, names, language tags and animation timing.
- **SVG 1.1** takes the kind from the datatype entity of each attribute (a table in `dtd.ts`; an unknown datatype fails the generator) and the keywords from enumerations, including `inherit` where the DTD lists it. Plain `CDATA` is `string`.
- **SVG 2** tries, in order: an override in `values.ts`; for presentation attributes, the CSS value syntax from `@webref/css` (a few syntaxes such as `<paint>` map to a kind, keyword-only syntaxes to an enumeration, anything else to `css`); for other attributes, the IDL attribute that reflects it in `@webref/idl` (`SVGAnimatedLength` is `length`); the same attribute in SVG 1.1; and finally the conventions `on*` (`script`) and `aria-*` (`string`). An attribute none of these covers fails the generator, and so does an override that is no longer used.
- **IDL and SVG 1.1 together.** IDL does not list enumeration keywords, so those come from SVG 1.1; an IDL string or number takes the more specific SVG 1.1 type when there is one (`url`, an enumeration, `number-or-percentage`). Pairs such as `stdDeviationX` and `stdDeviationY` reflect one `number-optional-number` attribute, and HTML-style camel case is matched case-insensitively (`crossOrigin` is `crossorigin`).
- **Overrides** cover what the data cannot give: attributes new in SVG 2 that no IDL attribute reflects (`side` on `textPath`, `playbackorder`), and enumerations whose keywords changed since SVG 1.1 (`mode` on `feBlend` takes every `<blend-mode>`, `operator` on `feComposite` gained `lighter`). Each override names the definition it comes from.

### Types

`spec` exports types derived from the generated data with `typeof`, so they add nothing to a bundle:

| Type                     | Meaning                                                       |
| ------------------------ | ------------------------------------------------------------- |
| `SvgVersion`             | `"1.1" \| "2"`                                                |
| `SvgElementName<V>`      | Element names defined in version `V`                          |
| `SvgAttributeName<E, V>` | Attributes element `E` allows in version `V`, groups included |

```ts
type A = SvgAttributeName<"rect">; // SVG 1.1 or SVG 2: "rx" | "enable-background" | "paint-order" | …
type B = SvgAttributeName<"rect", "2">; // SVG 2 only: no "enable-background"
type C = SvgAttributeName<"altGlyph", "2">; // error: altGlyph is not in SVG 2
```

- **Version last and optional (A20).** Without a version, a name is valid if SVG 1.1 or SVG 2 defines it, which fits real files: editors still write SVG 1.1 attributes such as `enable-background`. Passing `"1.1"` or `"2"` narrows the type to one version. The types distribute over unions, so `SvgAttributeName<"rect" | "circle">` allows the attributes of either element.
- **Only what the specs list.** Names are case-sensitive and written as the specs write them: elements without a prefix (`linearGradient`, not `svg:linearGradient`), attributes with the prefixes the specs use (`xml:space`, `xlink:href`). `data-*` attributes and attributes in editor namespaces such as `inkscape:label` are not included. The AST is not narrowed by these types: attribute values and names in `SvgElement.attributes` stay `Record<string, string>` (A4), because a parsed document may contain anything.
- **Presentation attributes** are included through the presentation group; telling them apart from the same property in `style` is `getPresentationValue` ([Attributes module](ARCHITECTURE.md#attributes-module)).

### Runtime checks

`isSvgElementName(name, version?)` and `isSvgAttributeName(element, attribute, version?)` answer the same questions as the types at run time, with the same rules: the version is optional and means any version (A20), names are compared as the specs write them, and `data-*` or foreign-namespace attributes are not valid. They work on strings, not nodes ([Module structure](ARCHITECTURE.md#module-structure), rule 3): pass `element.name`, or the local name of a prefixed element.

- **Type guards.** `isSvgElementName` narrows its argument to `SvgElementName<V>`. `isSvgAttributeName` narrows `attribute` to `SvgAttributeName<E, V>` only when the element name is a literal known at compile time; an overload for an element name known only at run time returns a plain `boolean`, since a guard there would narrow to `never` or leave nothing for the `false` branch.
- **Lookups** use `Object.hasOwn` on the generated objects, so names such as `constructor` or `__proto__` never match `Object.prototype`. Nothing is computed or cached at import time ([Public API](ARCHITECTURE.md#public-api)).
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): the data is only in a bundle that imports one of these functions: a bundle of `parse` alone does not change. These functions are the largest exports, because the generated objects also carry the value types that the typed reads need. Splitting names from value types is possible later without an API change.

## Colors

The colors module finds, normalizes and replaces colors (v0.3). It works with colors where they are written in the document, not with the color an element is rendered in (A22): computing that needs the whole CSS cascade, which svg-model does not implement ([Non-goals](ARCHITECTURE.md#non-goals)).

### Color values

`parseColor(text)` reads one color and `stringifyColor(color)` writes it. Both work on strings ([Module structure](ARCHITECTURE.md#module-structure), rule 3).

| Notation       | Examples                                                         | `SvgColor`                                           |
| -------------- | ---------------------------------------------------------------- | ---------------------------------------------------- |
| Hex            | `#f00`, `#f008`, `#ff0000`, `#ff000080`                          | `{ type: "hex", red, green, blue, alpha }`           |
| `rgb()`        | `rgb(255, 0, 0)`, `rgba(100%, 0%, 0%, .5)`, `rgb(255 0 0 / 50%)` | `{ type: "rgb", red, green, blue, alpha }`           |
| `hsl()`        | `hsl(120, 100%, 25%)`, `hsl(0.5turn 100 25 / .5)`                | `{ type: "hsl", hue, saturation, lightness, alpha }` |
| `hwb()`        | `hwb(120 20% 0%)`, `hwb(0.5turn 20 0 / .5)`                      | `{ type: "hwb", hue, whiteness, blackness, alpha }`  |
| `lab()`        | `lab(50% 40 -20)`, `lab(50 32% -16% / .5)`                       | `{ type: "lab", lightness, a, b, alpha }`            |
| `lch()`        | `lch(50% 40 120)`, `lch(50 40% 120deg / .5)`                     | `{ type: "lch", lightness, chroma, hue, alpha }`     |
| `oklab()`      | `oklab(70% 0.1 -0.05)`, `oklab(0.7 25% 0 / .5)`                  | `{ type: "oklab", lightness, a, b, alpha }`          |
| `oklch()`      | `oklch(70% 0.1 150)`, `oklch(0.7 25% 150deg / .5)`               | `{ type: "oklch", lightness, chroma, hue, alpha }`   |
| Named          | `red`, `RebeccaPurple`, `transparent`                            | `{ type: "named", name }`                            |
| `currentColor` | `currentColor`, `currentcolor`                                   | `{ type: "currentColor" }`                           |

- **The notation is kept.** A color is parsed into the notation it is written in, so `stringifyColor` writes `#f00` back as hex and `red` as `red`. Converting between notations and comparing colors, so that `#f00` matches `red`, is a separate step, `normalizeColor`.
- **Values are converted only to one scale per field, not clamped.** `rgb()` channels are on the 0-255 scale (`50%` is `127.5`), hues in degrees (`0.5turn` is `180`), the saturation and lightness of `hsl()` and the whiteness and blackness of `hwb()` in percent, alpha from 0 to 1 (`50%` is `0.5`, the hex `80` is `128 / 255`). Values outside the range, such as `rgb(300, 0, 0)`, are kept: CSS clamps them only when it renders the color. `lab()` and `lch()` have a lightness from 0 to 100, `oklab()` and `oklch()` from 0 to 1; `100%` of `a` or `b` is `125` in `lab()`, of the chroma `150` in `lch()`, and of any of them `0.4` in `oklab()` and `oklch()`, as CSS Color 4 defines them.
- **Grammar.** The syntax of CSS Color 4: the comma-separated syntax, where `rgb()` takes three numbers or three percentages, not a mix, and `hsl()` takes percentages; and the space-separated syntax with an optional `/` alpha, where numbers and percentages mix. `rgba()` and `hsla()` are the same functions. `hwb()`, `lab()`, `lch()`, `oklab()` and `oklch()` have only the space-separated syntax. Numbers follow CSS `<number>` ([Attributes module](ARCHITECTURE.md#attributes-module)). Keywords and function names are ASCII case-insensitive; SVG whitespace around the color is ignored.
- **`none` is read as `0`** in the space-separated syntax, the alpha included, as CSS Color 4 renders it and Chromium and Firefox draw it. WebKit draws an `lch()` or `oklch()` color whose hue is `none` as a gray, whatever its chroma. `none` differs from `0` only where CSS mixes two colors, as in an animation, so `stringifyColor` writes `0` for it. A color that no function rewrites keeps its `none` in the document.
- **Not read:** other color functions (`color()`, `color-mix()`), system colors such as `Canvas`, `calc()` and SVG 1.1 `icc-color(…)`. They return `undefined`, so `replaceColor` leaves them as they are. They can be added later without an API change.
- **Writing.** Hex is lowercase and as short as possible (`#f00`, alpha digits only when the alpha is not `1`), with the alpha rounded to one of its 256 steps. `rgb()` and `hsl()` use the comma-separated syntax, which SVG 1.1 renderers read too, as `rgba()` and `hsla()` when the alpha is not `1`; the others are space-separated, `lab(50% 40 -20 / 0.5)`. `stringifyColor` throws a `TypeError` for a value that would not read back: a non-finite number, a hex channel that is not an integer from 0 to 255, a hex alpha outside 0-1, or an unknown name.
- **Named colors** are a literal table in `named.ts` from name to hex digits (`transparent` is `00000000`). A test checks the names against `@webref/css` `<named-color>`, and a browser test checks the values against what a canvas makes of each name in Chromium, Firefox and WebKit.

### Normalization

`normalizeColor(color)` converts a color to one form, so that colors which look the same compare equal: a hex color with integer channels from 0 to 255 and an alpha rounded to one of 256 steps, or `currentColor`. `stringifyColor` then writes it as a string, so `stringifyColor(normalizeColor(parseColor(text)))` is `#f00` for `red`, `#FF0000`, `rgb(100% 0% 0%)` and `hsl(0 100% 50%)` alike.

- **sRGB only.** `rgb()`, `hsl()`, `hwb()`, hex and named colors are sRGB, so the result loses nothing a browser keeps: browsers store these colors with 8-bit channels too, and serialize `rgb(127.5, 0, 0)` as `rgb(128, 0, 0)`.
- **Colors outside of sRGB (A51).** `lab()`, `lch()`, `oklab()` and `oklch()` can write colors that only a wide-gamut screen shows. Each channel is clamped to sRGB, as for `rgb(300, 0, 0)`, so `oklch(0.7 0.4 150)` is a green without red. CSS Color 4 describes a mapping that lowers the chroma instead, but browsers clamp, and the result is the color they draw on an sRGB canvas. The color is then no longer the one a wider screen shows: keep the `SvgColor` to write it back. `replaceColor` compares these results, and `minifyColor` gives no spelling for these four notations.
- **As CSS renders it.** Named colors take their CSS value, `hsl()` is converted with the algorithm in CSS Color 4, the hue wraps around, and values outside the range are clamped: `rgb(300, 0, 0)` is `#f00`, `hsl(0, 200%, 150%)` is `#fff`. Browser tests compare the conversions of `hsl()` and the newer functions with the browsers, colors outside of sRGB included, allowing one step where engines round half-way channels differently.
- **`currentColor` stays.** Its value is the inherited `color` property, which the color alone does not tell (see "What is not resolved"). It equals only itself.
- **Idempotent.** A normalized color normalizes to itself and reads back from `stringifyColor` unchanged. `normalizeColor` returns a new object and throws a `TypeError` for a value that is not finite or an unknown name, as `stringifyColor` does.
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): most of `parseColor` and `normalizeColor` is the named color table, which `stringifyColor` also uses to check names. A bundle of `parse` alone does not change.

### Where colors are read

| Source                    | Example                                     | Read and replaced                                       |
| ------------------------- | ------------------------------------------- | ------------------------------------------------------- |
| Presentation attribute    | `fill="#f00"`                               | Yes                                                     |
| `style` attribute         | `style="fill: #f00"`                        | Yes, every declaration, including overridden duplicates |
| `<style>` element         | `.st0 { fill: #f00; }`                      | Yes, in declaration values only, never in selectors     |
| Paint server reference    | `fill="url(#g)"`                            | The reference is reported, not followed                 |
| Fallback after `url(…)`   | `fill="url(#g) #f00"`                       | Yes, the fallback color                                 |
| Gradient stops            | `<stop stop-color="#f00"/>`                 | Yes, as an attribute of the `stop` element              |
| Animation values          | `<animate attributeName="fill" to="#f00"/>` | Yes, in `from`, `to` and `values`                       |
| Other attributes and text | `<text>#f00</text>`, `data-*`               | No                                                      |

- **Color properties are a fixed list:** `color`, `fill`, `stroke`, `stop-color`, `flood-color` and `lighting-color`, the presentation attributes with the `color` or `paint` value type ([Spec data](#spec-data)) in both versions. A test checks the list against the spec data, so `colors` depends on `attributes` only and pulls no spec data into a bundle ([Module structure](ARCHITECTURE.md#module-structure), rule 2).
- **By syntax (A21).** A color property is read on any element, and a value that does not parse as a color or paint is skipped, not reported as an error: `fill="freeze"` on `<animate>` is an animation attribute, not a paint, and is left alone.
- **`style` attributes** are scanned with the same tokenizer as `parseStyle` ([Attributes module](ARCHITECTURE.md#attributes-module)). Replacing a color rewrites only the value of that declaration; `!important`, other declarations, comments and spacing stay as they are.
- **Animations (A52).** On `<animate>`, `<animateColor>` and `<set>` whose `attributeName` is a color property, `from`, `to` and each of the `values` are read, so a replaced color does not come back when the animation runs. A use has the source `"animation"`, the animation as its element and the animated property. `by`, and every value with `additive="sum"`, is left alone: it is added to another color and is not one that shows.
- **`<style>` elements** are common in editor exports: Illustrator writes `.st0{fill:#D1DAE5;}` and applies it with `class`. Their text is split into rules with the same tokenizer, and colors are read and replaced in declaration values only, inside at-rules such as `@media` too. A selector like `#fff` is an ID, not a color, and is never touched. CDATA sections and text nodes are rewritten in place, so a round trip keeps them (A6). A `<style>` element whose `type` is set and is not `text/css` is skipped.

### What is not resolved

- **No selector matching.** Which elements a rule in `<style>` applies to is not computed: `extractColors` reports the color once, at the `<style>` element, not at every element it matches. `replaceColor` therefore recolors a document whichever way it is styled.
- **No inheritance or initial values.** `<g fill="red">` is one color on the `g`, not a color on each child. An element with no `fill` is not reported as black, the initial value.
- **`url(#…)` is not followed.** A paint server is a separate element whose stop colors are found where they are written. Replacing a stop color changes every shape that uses the gradient, as it would in an editor; recoloring one shape only means copying the gradient first.
- **`currentColor` is a value of its own.** It is parsed and reported as `currentColor`, not as the `color` it inherits, and is replaced only when it is the color being replaced. `normalizeColor` keeps it as it is.
- **CSS-wide keywords** (`inherit`, `initial`, `unset`, `revert`) and `none` are not colors; `none` is reported as a paint but never replaced by a color.

These rules keep `extractColors` and `replaceColor` consistent: every color `extractColors` reports is one `replaceColor` can change, in the place it reports it.

### Finding and replacing

`extractColors(parent)` lists the colors and paints written in a document or element, and `replaceColor(parent, from, to)` replaces one color everywhere it is written. Both take a document or an element, and an element is scanned itself, not only its descendants, so `extractColors(getRoot(document))` includes `<svg fill="…">`.

```ts
// <svg><style>.a { fill: #F00 }</style><path fill="url(#g) red" stroke="none"/></svg>
extractColors(document);
// [
//   { element: style, property: "fill", source: "stylesheet", value: "#F00", color: { type: "hex", … } },
//   { element: path, property: "fill", source: "attribute", value: "url(#g) red", color: { type: "named", name: "red" }, url: "#g" },
//   { element: path, property: "stroke", source: "attribute", value: "none" },
// ]
replaceColor(document, "red", "#00f"); // 2
```

- **Uses, not distinct colors.** `extractColors` returns one `SvgColorUse` per place, in document order: `element`, `property`, `source` (`"attribute"`, `"style"`, `"stylesheet"` or `"animation"`), `value` as written without `!important`, and `color` and `url` when the value has them. Distinct colors are `normalizeColor` and `stringifyColor` over the result; a helper for that would only wrap one line.
- **Paints without a color are reported.** `none`, `context-fill`, `context-stroke` and `url(…)` without a fallback color are uses without `color`, so the result also tells which shapes are unpainted or use a paint server. `color`, `stop-color`, `flood-color` and `lighting-color` take a color only, so `none` there is skipped as invalid.
- **Matching is by normalized color.** `replaceColor` compares `stringifyColor(normalizeColor(…))`, so `#f00`, `red`, `rgb(100% 0% 0%)` and `hsl(0 100% 50%)` match each other, but not `#f008`, which has another alpha. `from` and `to` are `SvgColor` values or strings; a string that does not parse as a color throws a `TypeError`, so `none` or a value with `;` can never be written. A string `to` is written as given, trimmed, an `SvgColor` with `stringifyColor`.
- **Only the color is rewritten.** In an attribute, the whitespace around it stays; in a declaration, `!important`, other declarations, comments and spacing stay; after `url(…)`, only the fallback changes; in the `values` of an animation, the other values and the spacing stay. A declaration value with a comment inside, such as `fill: red /* x */`, is not a color and is left alone.
- **The count is returned.** `replaceColor` returns how many colors it replaced, which the caller cannot see otherwise (A17).
- **`<style>` elements** are recognized by the unprefixed name `style`, as `getPresentationValue` ignores prefixed elements; color attributes are read on any element (A21). The text is split into rules by `scanStylesheet` in `shared`: at-rules that hold rules (`@media`, `@supports`, `@container`, `@layer`, `@scope`, `@starting-style`, `@document`, `@keyframes`, with or without a vendor prefix) are read recursively, the block of any other at-rule is read as declarations, and nested CSS rules inside a declaration block are skipped. Each text and CDATA child is read on its own, so a rule split by an XML comment is not read.
- **Corpus.** For every fixture and icon, replacing each color the document has with one it does not have changes exactly the uses `extractColors` reports for it, nothing else moves, and the result still round-trips ([Tools](TOOLING.md#tools)).
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): most of `extractColors` and `replaceColor` is `parseColor` with the named color table. A bundle of `parse` alone does not change.

## Paths

The paths module reads, writes and normalizes path data, the value of `d` (v0.4). `parsePath(text)` and `stringifyPath(path)` work on strings ([Module structure](ARCHITECTURE.md#module-structure), rule 3); normalization converts relative commands to absolute and shorthand commands to full ones. This section records the data model and parsing, how numbers are kept and how path data is written (A23), and normalization.

### Data model

`parsePath(text)` returns an array of `SvgPathSegment`, one plain object per command, discriminated by `type`, the command letter as written:

```ts
parsePath("M10,20l5-5 10 0a5 5 0 015 5Z");
// [
//   { type: "M", x: 10, y: 20 },
//   { type: "l", x: 5, y: -5 },
//   { type: "l", x: 10, y: 0 },
//   { type: "a", rx: 5, ry: 5, rotation: 0, largeArc: false, sweep: true, x: 5, y: 5 },
//   { type: "Z" },
// ]
```

- **Named fields, not value arrays.** The SVG 2 `getPathData()` draft uses `{ type, values: [...] }`; named fields (`x1`, `y1`, `x2`, `y2`, `x`, `y`, `rx`, `ry`, `rotation`) let TypeScript check each command and read like the colors ([Colors](#colors)). Each command has its own type, such as `SvgCubicCurveTo` or `SvgArcTo`, with both letters: `"C" | "c"`.
- **Arc flags are booleans**, `largeArc` and `sweep`, written as `0` and `1`. Arc radii are kept as written, including a negative sign, which renderers ignore.
- **One segment per set of arguments.** A letter followed by several sets is the command repeated, and the sets after `M` or `m` are `L` or `l` (see Output format). `Z` and `z` mean the same and keep their case.
- **The path is a plain array.** No wrapper object, so it can be edited, mapped and stored as JSON like the AST ([Data model](ARCHITECTURE.md#data-model)).

### Parsing

- **Grammar.** SVG 1.1 and SVG 2 path data: the first command is `M` or `m`; arguments are separated by SVG whitespace, a comma, or both, or by nothing when the next number starts with a sign or `.` (`M0-1`, `l.5.5`); a comma may stand between sets of arguments but not before the first one or after the last one; `Z` takes no arguments; an arc flag is one `0` or `1`, so `a5 5 0 015 5` reads. Numbers follow CSS `<number>` with the scanner of the typed reads ([Attributes module](ARCHITECTURE.md#attributes-module)): `.5` and `1e3`, but not `5.`, which SVG 1.1 allowed and browsers reject; a number too large to be finite is invalid. The SVG 2 draft's bearing command `B` is not read, as no browser implements it.
- **Empty is valid.** Empty text or whitespace only is an empty path, `[]`, which SVG defines as rendering nothing.
- **Invalid is `undefined`, as a whole.** Browsers draw the commands before an error, but a path cut at the error would lose the rest when written back, so `parsePath` returns `undefined`, as the typed reads do (A21). A function that reads the valid prefix can be added for geometry if it needs one.
- **Corpus.** Every one of the 35,737 `d` attributes in the fixtures and icon sets parses, reads back from `stringifyPath` unchanged, and is written the same way again ([Tools](TOOLING.md#tools)). Property-based tests check the same for random paths, and that any valid spelling of a random path, with or without repeated letters, separators and exponents, reads as that path.
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): a bundle of `parse` alone does not change.

### Numbers

- **Read exactly.** Each number is parsed into the JavaScript number nearest to the text, as `Number()` does, and nothing is rounded: `0.1` is read as the double nearest 0.1. Browsers keep path coordinates as 32-bit floats, so a double keeps more than any renderer uses.
- **Written in the shortest form that reads back.** `stringifyPath` writes each number as ECMAScript `Number.prototype.toString` does: the shortest decimal that parses to the same double, such as `0.1`, `-3.5`, `1e-7` or `1e+21`. The exponent forms are valid in the SVG 1.1 and SVG 2 path grammars. `-0` is written as `0`, and `NaN` or an infinity throws a `TypeError`, as in `stringifyColor` ([Colors](#colors)). So writing never changes a value, and a path that is read and written again has exactly the numbers it had. Of about 1.55 million numbers in the `d` attributes of the icon corpus, every one is written back with the same value; only the spelling of 3 numbers changes, from `10e-4` to `0.001` and similar.
- **No implicit rounding.** Rounding loses data, and how much is acceptable depends on the use: 2-3 decimal places are enough for a 24×24 icon, not for a map. A precision is therefore never applied by default. Rounding is an explicit step, done with optimization or as an option of `stringifyPath` when one is needed (A15).
- **Exact sums.** Converting a relative command to an absolute one adds coordinates, and reflecting a control point for a shorthand command computes `2 × current − control`. In doubles this shows binary noise, such as `0.1 + 0.2 = 0.30000000000000004`, for about one sum in five of random decimals. Normalization removes the noise without rounding away data: a result is rounded to the larger number of decimal places of its operands, counted from their shortest form, which is exactly the decimal result. `M0.1 0 l0.2 0` becomes `M0.1 0 L0.3 0`. Doubling does not add decimal places. The tests check the sums against integer arithmetic.

### Output format

`stringifyPath` writes one readable form, whichever way the path was written:

```text
M10,20l5-5 10 0h10 .5Z   →   M10 20 l5 -5 l10 0 h10 h0.5 Z
```

- **Commands are kept as written.** Absolute and relative letters, shorthand commands (`H`, `V`, `S`, `T`) and the case of `Z` stay as they are; converting them is normalization, as converting color notations is ([Colors](#colors)).
- **Every segment has its letter.** A command letter followed by several sets of arguments is the same command repeated, and numbers after `M` or `m` are an implicit `L` or `l`. Each set is written with its own letter, which is what it means: `M0 0 10 10` is written `M0 0 L10 10`. Repeated letters are a lexical detail, like quote style in XML, so the tree-level round trip (A6) holds: `parsePath(stringifyPath(path))` equals `path` for any path from `parsePath`, and writing it again gives the same text.
- **One separator.** The letter is followed directly by its first number, numbers are separated by one space, segments by one space, and there is no space at the start or the end: `M10 20 L30 40 A5 5 0 0 1 50 60 Z`. A negative number or one that starts with `.` is still separated by a space, leading zeros are written (`0.5`), and arc flags are written as `0` and `1`. An empty path is `""`.
- **Compact output is optimization.** The shortest form, without spaces before `-` or `.`, without repeated letters, with joined arc flags (`a5 5 0 0150 60`), and choosing relative or absolute per segment, saves bytes but is harder to read and to compare in a diff. `minifyPath` writes it, and `roundPath` rounds, with the optimization passes ([OPTIMIZE](OPTIMIZE.md)).

Most paths in the icon corpus are already close to this form: Tabler Icons writes `M6 8l5 8`, which becomes `M6 8 l5 8`. Over the whole corpus the output is about 25% longer than the input, mostly from the separators and repeated letters that minified icons such as Simple Icons leave out.

### Normalization

`normalizePath(path)` converts segments to one form, so that paths drawn the same way are written the same way, as `normalizeColor` does for colors ([Colors](#colors)):

```ts
stringifyPath(normalizePath(parsePath("M10 20 h5 v5 s5 5 10 0 t10 0 z")!));
// "M10 20 L15 20 L15 25 C15 25 20 30 25 25 Q25 25 35 25 Z"
```

- **Absolute full commands only.** The result has `M`, `L`, `C`, `Q`, `A` and `Z`, typed as `SvgNormalizedPathSegment`. Relative commands are made absolute from the current point; a first `m` starts at the origin, and after `Z` the current point is the start of the subpath. `H` and `V` become `L`; `S` and `T` become `C` and `Q` with the control point reflected from the previous `C` or `S`, or `Q` or `T`, and the current point after any other command, as SVG defines it. `z` is written `Z`.
- **Arcs are kept as arcs.** Radii, rotation and flags stay as written, including a negative radius or a zero one, which draws a line. Converting arcs to curves changes the geometry and is not normalization.
- **Numbers.** Absolute numbers are copied as they are, and computed ones are exact decimal sums (see Numbers): over the 35,317 paths of a corpus without Payment Icons, plain double sums show noise in 8,954, and the exact sums differ from them by at most 5 × 10⁻¹⁴ of the value. Numbers are not checked; `stringifyPath` throws for one that is not finite.
- **Idempotent and new.** A normalized path normalizes to itself, and the result is a new array of new segments. The first segment must be `M` or `m` and every type known, or a `TypeError` is thrown, as in `stringifyPath`. Every path in the corpus normalizes, and the result reads back from `stringifyPath` unchanged.
- **Values only, for now.** `normalizePath` works on segments ([Module structure](ARCHITECTURE.md#module-structure), rule 3). Normalizing every `d` in a document is `parsePath`, `normalizePath` and `stringifyPath` over the elements; a helper for that can come with the optimization passes.

### Splitting into subpaths

`splitPath(path)` returns the subpaths of a path (A48), each a normalized path of its own, so an editor can select, move or animate them one by one:

```ts
splitPath(parsePath("M0 0 h4 v4 z m1 1 h2")!).map(stringifyPath);
// ["M0 0 L4 0 L4 4 Z", "M1 1 L3 1"]
```

- **Independent.** Each subpath starts with an absolute `M`, and shorthand commands are written in full, so it means the same without the ones before it.
- **After `Z`.** A command other than a moveto after `Z` starts a new subpath where the closed one started, so it gets an `M` there: `M1 2 h4 v4 z h-3` gives `M1 2 L5 2 L5 6 Z` and `M1 2 L-2 2`.
- **Nothing is left out.** A moveto that draws nothing is a subpath of its own, so `splitPath(path).flat()` draws the same as the path. To drop these, keep the subpaths with more than one segment. An empty path gives `[]`.
- **Holes.** Fill rules apply to a whole path: in an element of its own, a subpath that was a hole is filled in. `splitPath` does not group outlines with their holes.
- **Tests.** Property tests check on random paths that each subpath has one `M`, first, and at most one `Z`, last, and that joined they are the normalized path with only the movetos after `Z` added.

### Reversing

`reversePath(path)` returns a normalized path that draws the same line from its end to its start (A49), for the direction of a dash animation, of text on a path or of a hole:

```ts
stringifyPath(reversePath(parsePath("M0 0 h4 q2 0 2 2")!)); // "M6 2 Q6 0 4 0 L0 0"
stringifyPath(reversePath(parsePath("M0 0 h4 v4 z")!)); // "M0 0 L4 4 L4 0 Z"
```

- **The whole path.** Subpaths come in the opposite order, so the point at a distance from the start is the one that was at that distance from the end. `splitPath(path).flatMap(reversePath)` reverses each subpath and keeps their order.
- **Closed subpaths** keep `Z` and the point they start at. The line that `Z` drew comes first, and the new `Z` draws the first line. When the first segment is a curve, it is written before a `Z` that draws nothing. A line to the start written before `Z` stays one.
- **Exact.** Points are swapped, not computed. An arc keeps its radii, rotation and `largeArc`, and changes `sweep`.
- **Fill.** Reversing a whole path does not change its fill. Reversing some of its subpaths can under `fill-rule="nonzero"`, where the direction of a subpath decides whether it is a hole.
- **Markers.** `marker-start` and `marker-end` change places on an open path, and markers with `orient="auto"` turn around.
- **Tests.** Property tests check on random paths that a path reversed twice is the path again, with the movetos of `splitPath`, and that points at the same distance from opposite ends are the same. In the corpus, every reversed path has the same length and bounds.

## Geometry

The geometry module measures path data (v0.5). It works on path segments, not on elements ([Module structure](ARCHITECTURE.md#module-structure), rule 3): `getPathBounds(parsePath(d)!)`. This section records how bounds are measured (A24) and how length is measured (A25).

### Bounds

`getPathBounds(path)` returns an `SvgBounds`, `{ x, y, width, height }` like `SvgViewBox` ([Attributes module](ARCHITECTURE.md#attributes-module)), or `undefined` for an empty path:

```ts
getPathBounds(parsePath("M0 0 C0 -10 10 -10 10 0")!);
// { x: 0, y: -7.5, width: 10, height: 7.5 }
```

- **Exact, not the control points.** A curve counts up to the points where it turns on each axis, the roots of its derivative, and an arc up to the extremes of its ellipse that lie on it. This is what `getBBox()` returns in browsers, and what layout needs; the box of the control points is larger for most curves.
- **Arcs as SVG draws them.** An arc is converted to its center form as SVG 2 appendix B.2.4 defines it: negative radii are used as positive, radii too small to reach the end point are scaled up, and an arc with a zero radius is a straight line. An extreme counts only strictly inside the arc, since an end point is already known exactly.
- **Only what is drawn.** A moveto that no command follows draws nothing and is left out; a path that draws nothing, such as `M10 20`, has zero-size bounds at its last point, as in browsers. Segments of zero length count: the path passes through their point.
- **Browsers differ on degenerate paths.** In Chromium and Firefox, `getBBox()` leaves a moveto at the end of a path out of a path of lines but counts it in a path with curves, and counts segments of zero length in Chromium for lines only and in Firefox not at all. svg-model follows the geometry rather than these engine details, and the browser tests leave such paths out.
- **Not included:** the stroke, markers and `transform`. A stroke depends on width, joins, caps and the miter limit. Bounds of a transformed path are the bounds of `transformPath`'s result ([Transforms](#transforms)), not the transformed box.
- **The center is the middle of the bounds.** `{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }`; a function for it would only wrap one line, as for distinct colors ([Colors](#colors)).
- **Numbers are not rounded.** End points come from `normalizePath` and are exact decimals ([Paths](#paths)); extremes are computed in doubles and keep their rounding error, about 10⁻¹⁵ of the value. Rounding is left to the caller, as everywhere (A23).
- **Tests.** Unit tests cover each command and the cases above; property tests compare 500 random paths per run with `getBBox()` in Chromium, Firefox and WebKit to within 0.5% of the path's size, which allows for 32-bit floats and for browsers drawing arcs as cubic curves: Chromium is off by up to about 0.1% on thin ellipses, where svg-model matches 10⁶ points sampled along the arc, while a missed extreme is off by far more. Arcs in these paths have radii within a factor of 10. Every path in the corpus has finite bounds that contain the end point of each segment.
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): `getPathBounds` includes `normalizePath`.

### Length

`getPathLength(path)` returns the length of path data, the sum of the lengths of the segments it draws, as `getTotalLength()` measures it:

```ts
getPathLength(parsePath("M0 0 L3 4 Z")!); // 10
```

- **The true curves.** Lines and circular arcs are measured exactly. Curves and elliptical arcs have no closed form, so their speed, the length of the derivative, is integrated with an adaptive 8-point Gauss-Legendre rule to a relative error below 10⁻¹⁰; on the cases with a known length, a parabola and an ellipse, the result is within 10⁻¹⁵. Arcs follow SVG as for bounds: radii scaled up when too small, a zero radius as a line, an arc to its start as nothing.
- **Narrow dips.** Where a curve nearly stops and turns back, its speed dips to almost zero over a tiny parameter range, and the halving quadrature can agree with itself while missing the dip; property tests found such a curve off by 4 × 10⁻⁹. The parameter of the smallest speed is found in closed form for a quadratic curve and as a root of a cubic for a cubic one, and the interval is split around it on a grid that grows by a factor of 4 from the width of the dip. Every interval is then far from the dip on its own scale, and the quadrature converges.
- **What counts.** A moveto adds nothing, `Z` adds the line back to the start of the subpath, and an empty path or one of movetos only has length 0, as in browsers. The `pathLength` attribute scales dash offsets and does not change the length, as it does not change `getTotalLength()`.
- **Browsers are less exact.** Chromium and Firefox draw arcs as cubic curves and measure them about 0.014% longer for a circle and up to about 0.04% for a thin ellipse, and measure small curves with a fixed tolerance, such as 2.5 × 10⁻⁵ relative for a curve of length 1.5 in Firefox. Lines are exact in both. Firefox measures a curve whose control points lie on the line through its end points as that line, so `M0 0 C0 10 0 0 0 1` has length 1 and `M0 0 Q0 10 0 0` length 0, and a curve whose control points are off that line by less than about 0.03, whatever its size, up to a third too short: `M0 0 Q-1000 0.001 1000 0` has length 1130 instead of 1667. svg-model follows the geometry.
- **No precision option and no rounding.** The tolerance is fixed: a length is cheap at this precision, so a lower one would not save enough to need an option (A15), and the result is not rounded (A23).
- **Tests.** Unit tests compare with known lengths and with polylines of 2 × 10⁷ pieces near cusps; property tests compare random paths with polylines of 20,000 pieces per segment, which are shorter than the curve, and 500 random paths per run with `getTotalLength()` in Chromium, Firefox and WebKit to within 0.1%, leaving out paths with a curve whose control points are within 0.5 of a line. 30,000 random paths found no further error. In the corpus, every length lies between the polyline through the end points and, for paths without arcs, the control polygons.
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): `getPathLength` includes `normalizePath`.

### Point at a length

`getPointAtLength(path, distance)` returns an `SvgPathPoint`, `{ x, y, angle }`: the point at a distance along the path and the direction of the path there (A34), or `undefined` for an empty path:

```ts
getPointAtLength(parsePath("M0 0 H10 V10")!, 15); // { x: 10, y: 5, angle: 90 }
```

- **The angle is in degrees**, as `rotate()` and `SvgRotateFunction` take it, from -180 to 180, so `translate(x y) rotate(angle)` places an object along the path. It comes with the point, since finding the parameter is the costly part and both need it.
- **Outside the path.** A distance below 0 gives the start and one beyond the length the end, as in browsers. `NaN` throws a `TypeError`.
- **Where segments meet**, the point and the angle are those of the segment that ends there, also across a moveto; at distance 0, those of the first segment that draws something. Lengths are summed as in `getPathLength`, so its result is exactly the end of the path.
- **Finding the parameter.** Lines and circular arcs are drawn at a constant speed. On other curves the distance is inverted with Newton's method inside a bracket, on the same intervals around dips that the length is integrated on (Length, above), to the same tolerance.
- **Where a curve stops**, as at an end with its control point on it, the first derivative is zero, and the direction comes from the next one that is not. At a cusp it is the direction in which the curve arrives.
- **Nothing drawn.** A path without length, such as `M10 20`, gives its last point with the angle 0. Segments of zero length and a moveto at the end are skipped.
- **Many points.** Each call measures the path from its start up to the distance. To find many points on one path, measure it once ([Measuring once](#measuring-once)).
- **Tests.** Property tests cut random curves at a parameter by de Casteljau's algorithm and find that point from the length of the first part, to within 10⁻⁸ of the length; compare the angle with a short step along the path; and compare 500 random paths per run with `getPointAtLength()` in browsers to within 0.2% of the length.

### Measuring once

`measurePath(path)` measures a path once and returns an `SvgPathMeasure`, its length and a function that finds points on it (A35):

```ts
const { length, getPointAtLength } = measurePath(parsePath("M0 0 H10 V10")!);
length; // 20
getPointAtLength(15); // { x: 10, y: 5, angle: 90 }
```

- **Same results.** The length and the points are exactly those of `getPathLength` and `getPointAtLength`, which share the code; a property test compares them for equality.
- **Cost.** `measurePath` measures every segment. A call then finds its segment by binary search and searches only that segment for the parameter: 500 points on a path of 292 segments take 0.14 ms instead of 32 ms. For one point, `getPointAtLength(path, distance)` is enough: it stops at the segment that holds the distance.
- **A snapshot.** The measure keeps its own copy of the segments and does not follow later changes of the path; measure a changed path again. There is no hidden cache by path object, which would go stale when the path is changed in place.
- **An empty path** has the length 0, and its points are `undefined`.

### Converting to cubic curves

`pathToCubics(path)` returns `SvgCubicPathSegment[]`, only absolute `M` and `C`, and `Z` (A50), for morphing one path into another, or for a canvas or a font:

```ts
stringifyPath(pathToCubics(parsePath("M0 0 h3 q3 0 3 3 z")!));
// "M0 0 C1 0 2 0 3 0 C5 0 6 1 6 3 Z"
```

- **Lines** become curves with control points at thirds, so the curve moves along the line at a constant speed.
- **Quadratic curves** are raised to cubic ones, which draw the same points at the same parameters, up to the rounding of doubles.
- **Arcs are approximated.** A cubic curve cannot draw an ellipse. An arc is divided into equal parts of a quarter turn or less, and the curve of each touches it at both ends and in the middle. The largest distance is 0.027% of the radius, for a full quarter: 0.003 units for a radius of 10. There is no option for it (A15). An arc with a zero radius is a line, and one that ends where it starts is left out, as SVG does not draw it.
- **`Z` stays.** The path stays closed, with a join there, and the line that `Z` draws has no curve of its own.
- **Morphing** also needs the same number of curves in both paths and matching starting points. `pathToCubics` does not add curves for that.
- **Numbers** are not rounded (A23); call `roundPath` on the result. The end points of the segments stay as `normalizePath` gives them.
- **Tests.** Property tests compare quadratic curves at the same parameter, and check on random arcs that every curve stays within 0.03% of the radius and has its middle on the arc. In the corpus, the length and bounds of every converted path are within 0.1% of its own.

## Transforms

The transforms module reads, writes and composes the values of `transform`, `gradientTransform` and `patternTransform` (v0.6). Like the paths module, it works on strings and plain objects, not on elements ([Module structure](ARCHITECTURE.md#module-structure), rule 3): `parseTransform(el.attributes.transform)`. This section records the matrix model and the grammar (A26), and how path data, arcs included, is transformed (A27).

### Matrix model

`SvgMatrix` is a plain object `{ a, b, c, d, e, f }`, the six values of `matrix(a b c d e f)` under the names `DOMMatrix` and `SVGMatrix` use. It maps a point `(x, y)` to `(a·x + c·y + e, b·x + d·y + f)`:

```ts
getTransformMatrix(parseTransform("translate(10 20) scale(2)")!);
// { a: 2, b: 0, c: 0, d: 2, e: 10, f: 20 }
```

- **2D only.** SVG transforms are 2D affine maps, and six numbers are all such a map needs. `DOMMatrix` is not a plain object (A4) and does not exist in Node.js (A5).
- **Written left to right, applied right to left.** A list is the product of its functions in the order written, so the last one applies to a point first, as SVG defines it: `translate(10 20) scale(2)` scales, then translates. `multiplyMatrix(m, n)` returns `m × n`, which applies `n` first, as `DOMMatrix.multiply` does.
- **Functions.** `getTransformMatrix(list)`, `multiplyMatrix(m, n)`, `invertMatrix(m)`, which returns `undefined` when the determinant is 0 or not finite, and `transformPoint(m, point)` with an `SvgPoint`, `{ x, y }`. There is no exported identity: an exported object can be mutated by any caller, which is shared state ([Public API](ARCHITECTURE.md#public-api)), and `getTransformMatrix([])` returns a new one. Writing a matrix is `stringifyTransform([{ type: "matrix", ...m }])`; a function for it would only wrap one line, as for the center of bounds ([Geometry](#geometry)).
- **Exact right angles.** Angles are reduced to one turn in degrees, where `%` is exact, before they are converted to radians, and multiples of 90° give exact sines and cosines, 0 and ±1; for skews, multiples of 45° give exact tangents. Otherwise `rotate(90)` would leave noise, since `Math.cos(Math.PI / 2)` is 6 × 10⁻¹⁷. A skew by 90° keeps the tangent of the double nearest π/2, about 1.6 × 10¹⁶, as browsers compute it, rather than an infinity. Other values are computed in doubles and not rounded (A23), and `-0` is written as `0`.
- **Only the list.** `transform-origin`, `transform-box`, the transforms of ancestors, `viewBox` and nested `svg` elements move an element too, but they are not part of the value, so they are not applied, as the colors module does not resolve inheritance ([Colors](#colors)). The matrix from an element to the root is that of `getElementMatrix` ([Layout](#layout)).

### Grammar

`parseTransform(text)` returns an array of `SvgTransformFunction`, one plain object per function, discriminated by `type`, the function name, or `undefined` if the text is not a transform list:

```ts
parseTransform("translate(10,20) rotate(45 5 5)");
// [
//   { type: "translate", x: 10, y: 20 },
//   { type: "rotate", angle: 45, cx: 5, cy: 5 },
// ]
```

- **SVG 1.1, as browsers apply it.** SVG 2 gives the `transform` attribute the syntax of the CSS `transform` property, extended by the SVG 1.1 one, but Chromium, Firefox and WebKit apply only the SVG 1.1 syntax in the attributes: `rotate(45deg)`, `translate(10px)`, `translateX(10)`, `skew(10)`, `none` and `ROTATE(45)` are ignored there as a whole, and work only in `style`. `parseTransform` reads what browsers draw, so a list it reads is never a transform browsers leave out, and baking one into path data never changes the picture.
- **Functions.** `matrix(a b c d e f)`, `translate(x [y])`, `scale(x [y])`, `rotate(angle [cx cy])`, `skewX(angle)` and `skewY(angle)`, each its own type (`SvgTranslateFunction`, …). Names are case-sensitive. Every argument is a plain number: lengths in user units, angles in degrees.
- **Separators.** Arguments are separated by whitespace, a comma, or both, or by nothing when the next number starts with a sign or `.` (`translate(-10-20)`, `translate(1.5.5)`); functions by whitespace, one comma, or nothing (`translate(10)scale(2)`). Whitespace may stand before `(` and inside the parentheses. A comma must stand between two arguments or two functions, not at the start or the end. The SVG 1.1 grammar allows several commas between functions, which only Firefox reads; Chromium and WebKit do not, and neither does svg-model.
- **Numbers** follow CSS `<number>`, with the scanner of the typed reads and of path data ([Attributes module](ARCHITECTURE.md#attributes-module), [Paths](#paths)): `.5` and `1e3`, but not `5.`, which browsers reject too; a number too large to be finite is invalid.
- **Optional arguments are kept as written.** `translate(10)` has no `y` and `rotate(45)` no center, so a list writes back as it was read. The defaults, a `y` of 0 for `translate`, `y = x` for `scale` and the origin for `rotate`, are applied when composing.
- **Empty and invalid.** Empty text or whitespace only is an empty list, the identity, as SVG 1.1 defines it. An invalid list is `undefined` as a whole, as for path data (A21); browsers ignore an invalid `transform` as a whole too.
- **The CSS property is not read.** `transform` in `style` uses the CSS syntax, with units, more functions and `none`, and percentages that need the reference box of `transform-box`. Reading it is a separate function with its own types, added when it is needed.

### Output format

`stringifyTransform(list)` writes functions separated by one space and their arguments separated by one space:

```text
translate(10,20)rotate(45,5,5)   →   translate(10 20) rotate(45 5 5)
```

- **One separator.** As in path data ([Paths](#paths)), one space separates arguments and functions, with no space at the start, the end or around the parentheses. Optional arguments are written when they are given; `rotate` with only one of `cx` and `cy` throws a `TypeError`.
- **Numbers** are written in their shortest form, `-0` as `0`, and `NaN` or an infinity throws a `TypeError`, as in `stringifyPath` ([Paths](#paths)). An unknown `type` or a missing argument throws too.
- **Round trip.** `parseTransform(stringifyTransform(list))` equals `list` for any list from `parseTransform`, and writing it again gives the same text. An empty list is `""`.
- **No decomposition.** Writing a matrix as shorter functions, such as `translate(10)` for `matrix(1 0 0 1 10 0)`, is optimization: `minifyTransform` does it ([OPTIMIZE](OPTIMIZE.md)).

### Tests and size

- **Browsers.** The tests check in Chromium, Firefox and WebKit that browsers ignore every list `parseTransform` rejects, that 300 random lists per run, written with random separators and spacing, have as many functions in `transform.baseVal` as `parseTransform` reads, and that `getCTM()` gives the matrix of `getTransformMatrix` for 500 random lists per run, to within 10⁻⁴ of the largest value of the matrix or the arguments, angles included, as browsers compute in 32-bit floats in places, plus four times the change that rounding the arguments to 32-bit floats makes to the matrix: WebKit keeps them so, and the error of an angle grows with the center of the rotation and the matrices before it, to 0.21 in `e` for `matrix(-0.15 782.27 772.49 999.97 -337.67 -999.89) rotate(-719.9 -627.48 0.16)`; and plus four times 2⁻²⁴ of the product of the absolute matrices, with a rotation about a center as three matrices, which bounds the rounding of a product in 32-bit floats: Firefox is off by 0.2 in `e` for `translate(-999.86 999.97) matrix(-381.07 248.08 -977.23 746.64 -72.72 476.44) skewY(44.6) rotate(-0.4 999.84 986.53)`. The tolerance is as tight as without these two terms for nearly all lists. Lists with a function without an inverse are left out of that comparison: Firefox gives the identity for them, since an element with such a transform is not rendered.
- **Properties.** Any valid spelling of a random list reads as that list; the matrix of a list maps a point as its functions do one by one; a matrix times its inverse is the identity.
- **Corpus.** Every transform list in the fixtures and icon sets parses, reads back from `stringifyTransform` unchanged and has a finite matrix. The corpus has only 93 of them, with `matrix`, `translate`, `scale` and `rotate`, so the browser tests carry the grammar.

### Transforming path data

`transformPath(path, matrix)` returns the path data drawn through the matrix, as if the path had it as its `transform`:

```ts
stringifyPath(
  transformPath(parsePath("M0 0 h10 a5 5 0 0 1 0 10")!, {
    a: 0,
    b: 1,
    c: -1,
    d: 0,
    e: 0,
    f: 0,
  }),
);
// "M0 0 L0 10 A5 5 0 0 1 -10 10"
```

- **Normalized.** Relative commands and `H` and `V` cannot keep their form under a rotation, so the path is normalized first ([Paths](#paths)) and the result is `SvgNormalizedPathSegment[]`. Lines and Bézier curves map exactly by mapping their end and control points.
- **Arcs stay arcs (A27).** An affine map turns an ellipse into an ellipse, so an arc maps to an arc exactly; converting it to curves would change the geometry ([Paths](#paths)). The new radii and rotation are the singular values and the direction of the matrix's linear part applied to the axes of the ellipse. `largeArc` is kept, since the map keeps the share of the ellipse an arc covers, and `sweep` flips when the determinant is negative, since a reflection reverses the direction.
- **Exact for similarities.** When the linear part is a rotation with a uniform scale (`a = d, b = −c`), the radii are multiplied by the scale and its angle is added to the rotation; mirrored (`a = −d, b = c`), the axes are reflected, so the rotation becomes the angle minus the rotation. The angle is that of `(a, b)`, exact for right angles, and the rotation is reduced to one turn. A translation keeps radii, rotation and flags as written, a zero or negative radius too.
- **Other matrices.** When the images of the two semi-axes are still perpendicular, as for a scale of an ellipse aligned with the axes, they are the new semi-axes: each radius stays with its axis, and the rotation is the direction of the image of the x axis, so `scale(3 1)` turns `A10 5 90` into `A10 15 90`. Otherwise a closed-form 2×2 singular value decomposition in doubles gives the larger radius as `rx`, the smaller one as `|det| / rx`, which keeps its precision on thin ellipses, and the rotation in degrees in [0, 180). Equal radii get a rotation of 0, whatever the matrix.
- **Radii are not corrected.** SVG scales radii too small to reach the end point up uniformly until the ellipse passes through both ends (SVG 2 appendix B.2.5). An affine map keeps midpoints and ratios along a line, so a renderer scales the transformed radii up to the image of the corrected ellipse, and the radii are transformed as written, made positive. An arc with a zero radius is a line and becomes `L`.
- **Singular matrices.** With a determinant of 0, the path collapses onto a line or a point. Lines and curves map as above, and an arc becomes `L` segments to its extremes along that line and to its end point, which is its exact image. Browsers do not render an element whose transform is singular, so the result drawn without the transform is a different picture; baking transforms into paths (v0.7) has to skip such matrices.
- **Numbers.** Points are mapped in doubles and not rounded (A23). A translation alone adds coordinates with the exact decimal sums of normalization ([Paths](#paths)), so `translate(0.1)` moves `M0.2 0` to `M0.3 0`.
- **Measuring.** Bounds and length of a transformed path are those of the result ([Geometry](#geometry)).
- **Tests.** Unit tests cover each command, similarities, scales, the general case and singular matrices. Property tests draw random paths through random matrices that squeeze shapes by at most a factor of 10: points sampled along the path and mapped lie on the result, on the curve at the same parameter or on the arc's ellipse between its ends; the result has the bounds of the mapped points; a similarity scales the length by its scale; and the inverse matrix gives the path back. In Chromium, Firefox and WebKit, `isPointInStroke()` finds the mapped points on the result drawn with a stroke of 2% of its largest coordinate, for 300 random paths per run: Firefox and WebKit test a point against a curve drawn as a few lines, off by 0.23% of that coordinate on a path the tests found, while a wrongly mapped point is off by far more. Every path in the corpus, drawn through a matrix that skews, has the mapped end points and finite bounds that contain them, and the inverse gives them back.
- **Bundle size** ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)): `transformPath` includes `normalizePath` and `getTransformMatrix`.

### Module

The `transforms` folder holds `parseTransform`, `stringifyTransform`, the transform types and the matrix functions, and uses only `shared`, for the number scanner. `transformPath` lives in `geometry`, next to the center form of arcs it needs, so `geometry` uses `transforms` too ([Module structure](ARCHITECTURE.md#module-structure)).

## Shapes

`shapeToPath(element)` converts a shape to the path that draws it (A33), so the functions on path data work for shapes too:

```ts
// <circle cx="5" cy="5" r="3"/>
getPathBounds(shapeToPath(circle)!); // { x: 2, y: 2, width: 6, height: 6 }
```

| Element               | Path                                                                         |
| --------------------- | ---------------------------------------------------------------------------- |
| `rect`                | Clockwise from `(x, y)`, or from `(x + rx, y)` with rounded corners, and `Z` |
| `circle`, `ellipse`   | Clockwise from the rightmost point, four arcs and `Z`                        |
| `line`                | `M` and `L`                                                                  |
| `polyline`, `polygon` | `M`, then `L` for each point, and `Z` for `polygon`                          |
| `path`                | `d` as `normalizePath` gives it, so one call takes any of these elements     |

- **The start and direction of SVG 2.** Dashes, and positions along the outline, count from the start, so they are part of what the shape draws.
- **Three results.** Segments; `[]` when the values are known and the shape draws nothing: a missing, zero or negative size or radius, no points, no `d`; and `undefined` for any other element, a prefixed one such as `svg:rect` included, an invalid value, or one the element alone does not tell. As in `parsePath`, an invalid value makes the whole result `undefined`, although browsers fall back to another value or draw the points before the error.
- **Lengths.** Absolute units are converted to user units, 96 to an inch. Percentages, units relative to the font, viewport or container, `calc()` and `var()` give `undefined`.
- **Radii.** An `auto` or missing `rx` or `ry` is the other one, on `ellipse` as on `rect`, and so is a negative one on `rect`. On `rect` they are then limited to half the width and half the height, and a zero one makes the corners square.
- **`points`.** As in path data, a number that starts with a sign or `.` needs no separator before it (`10-5`), which `parseNumberList` does not read. An odd count of numbers is invalid.
- **`style` wins over attributes** for the geometry properties, such as `style="r: 5px"`, where CSS requires a unit for any number but 0. `x1`, `y1`, `x2`, `y2` and `points` are not properties and are read from attributes only. A `d` in `style` is a CSS `path()`, which is not read, and gives `undefined`.
- **Not included:** `<style>` sheets, `transform`, `pathLength`, the stroke and markers. The element is not changed.
- **Numbers.** Sums are exact decimals, as in normalization ([Paths](#paths)).
- **Tests.** Property tests compare 300 random shapes per run with their paths in browsers: `getBBox()`, `getTotalLength()` and points along the outline. The shapes are at least 60 units in size, because Chromium measures small ellipses and rounded corners as polygons, 10% shorter than 2πr at a radius of 1. Every shape in the corpus converts, except those with relative lengths.

## Layout

The layout module tells where elements are in a document. It works on elements, not on values, and changes nothing.

### Element matrices

`getElementMatrix(root, element)` returns the matrix from the coordinates of an element to those of a root that contains it (A37), and `getElementMatrices(root)` those of all elements under it, in one pass:

```ts
// <svg><g transform="translate(5 6)"><rect transform="scale(2)"/></g></svg>
getElementMatrix(root, rect); // { a: 2, b: 0, c: 0, d: 2, e: 5, f: 6 }
getElementMatrices(root).get(rect); // the same
```

- **In the units of the root.** The root is the root `<svg>` or any ancestor. Its own `transform` and `viewBox` are not part of the result, so it does not depend on the size on a page, which a file may not tell. `getCTM()` gives pixels.
- **On the way:** the `transform` of each ancestor and of the element, as an attribute or [in `style`](#css-transforms), around its `transform-origin`, and the `x`, `y`, `viewBox` and `preserveAspectRatio` of nested `<svg>` elements. For a nested `<svg>` itself, the matrix is that of its content. The `x` and `y` of `<use>` are not part of its matrix, and a part of a text, such as `<tspan>`, has the matrix of the text.
- **`undefined` when the place cannot be told**, and then the element is not in the map, nor is anything inside it:
  - a `transform` that does not parse, although browsers draw the element as if it had none;
  - `transform`, `translate`, `rotate`, `scale`, `zoom` or `offset-*` anywhere in a `<style>` under the root, whose selectors are not matched, or a sheet it imports;
  - a `style` that moves the element in a way that is not read ([CSS transforms](#css-transforms));
  - an origin in percent or keywords, with one value, or with a `transform-box`, when there is a transform to apply around it, other than with a [fill box](#fill-boxes);
  - a nested `<svg>` with a relative `x` or `y`, or with a `viewBox` and a missing, relative or zero size, or one a `<style>` may size;
  - an element in `<defs>`, `<symbol>`, `<clipPath>`, `<mask>`, `<pattern>`, `<marker>`, a gradient or a `<filter>`, and these elements themselves: they are drawn where something refers to them. Pass the `<symbol>` as the root for the coordinates in it;
  - an element in `<foreignObject>`, which CSS lays out, and one with a prefixed name.
- **Not taken into account:** animations and scripts. A `<style>` outside of the root is not seen.
- **One or many.** Nodes do not link to their parents, so `getElementMatrix` searches the root on each call. The map is a snapshot, like that of `measurePath` ([Measuring once](#measuring-once)).
- **WebKit** ignores a `transform` on a nested `<svg>`, and applies the attribute in spite of `transform: none` in `style`; Chromium, Firefox and this module do as SVG 2 and CSS define.
- **Tests.** In browsers, 500 random nestings per run of transforms, origins and nested `<svg>` elements land within 0.1% of `getScreenCTM()`. In the corpus, both functions agree on every element.

### CSS transforms

The matrices, and with them the bounds, include what a `style` attribute sets (A54):

```ts
// <rect style="transform: translate(10px, 5px) rotate(90deg)"/>
getElementMatrix(root, rect); // { a: 0, b: 1, c: -1, d: 0, e: 10, f: 5 }
```

- **`transform`** with `matrix()`, `translate()`, `scale()`, `rotate()` and `skew()`, and `translateX()`, `scaleY()` and the like. It wins over the attribute, `none` too. The syntax is that of CSS, not of the attribute: lengths and angles need a unit, other than 0, and arguments a comma.
- **`translate`, `rotate` and `scale`** as properties of their own. They are applied in this order, however they are written, and before `transform`, also when that is an attribute.
- **Units:** `px`, `in`, `cm`, `mm`, `Q`, `pt` and `pc`; `deg`, `grad`, `rad` and `turn`.
- **`undefined`** for anything else: percentages without a [fill box](#fill-boxes), `em` and other relative units, `calc()`, `var()`, `inherit`, 3D functions and values, `zoom`, `offset-*` and `-webkit-transform`, other than `none`. A value that is not valid gives `undefined` too, although browsers fall back to the attribute, as for an attribute that does not parse.
- **Tests.** In browsers, the random nestings of [element matrices](#element-matrices) include these properties.

### Fill boxes

`transform-box: fill-box` in `style` makes the transform relative to the element itself, which is how CSS turns a shape around its center (A55):

```ts
// <rect x="10" y="20" width="40" height="10"
//   style="transform-box: fill-box; transform-origin: center; rotate: 90deg"/>
getElementMatrix(root, rect); // { a: 0, b: 1, c: -1, d: 0, e: 55, f: -5 }
```

- **The box** is that of the geometry, without the stroke, in the coordinates of the element, as [`getElementBounds`](#element-bounds) measures it with the element as the root.
- **`transform-origin`** counts from its top left corner, which is also the default, and takes keywords, percentages and one value. As an attribute, it works too.
- **Percentages** in `translate()`, `translateX()`, `translateY()` and `translate` are of its width and height.
- **`undefined`** when the box is not known or the element draws nothing, for a nested `<svg>`, for `stroke-box`, `content-box` and `border-box`, and beyond about 300 fill boxes one inside another. The box of a text is known only to the bounds, with [`measureText`](#text-measured-by-the-page); the matrix functions have no such option.
- **A group with rotated elements** has the tight box around them, as in Firefox. Chromium and WebKit take the box around the rotated boxes, so the center of such a group may differ there.
- **Size.** The matrix functions include what measures the geometry, which makes their bundles about twice as large ([Bundle sizes](../website/src/content/docs/benchmarks.md#bundle-sizes)).
- **Tests.** In browsers, 500 random rectangles per run, alone and in a group with other shapes, are drawn where the matrix puts them. `getScreenCTM()` is not compared here: Firefox leaves the corner of the box out of it, although it draws the element in the right place.

### Element bounds

`getElementBounds(root, element)` returns the `SvgBounds` of what an element draws, in the coordinates of a root that contains it (A38), and `getElementBoundsMap(root)` those of all elements under it, in one pass:

```ts
// <svg><g transform="scale(2)"><rect x="5" width="10" height="10"/></g></svg>
getElementBounds(root, group); // { x: 10, y: 0, width: 20, height: 20 }
getElementBounds(rect, rect); // { x: 5, y: 0, width: 10, height: 10 }
```

- **In the units of the root**, so the bounds of different elements compare. With the element as its own root, they are in its own coordinates, as `getBBox()` gives them.
- **Geometry only** by default, as in `getBBox()`: no stroke, markers or filters. What a `clip-path`, a mask or the edge of a nested `<svg>` hides counts, so the bounds may be larger than what is seen. So does what is transparent or has `visibility="hidden"`.
- **Tight.** Each shape is measured as its path drawn through the whole matrix, so a rotated circle is not larger, as in Firefox. Chromium and WebKit measure the box around the rotated box.
- **What draws nothing** does not count: `display="none"`, `<defs>` and the like, shapes without a size, movetos alone, an empty `<text>`, a false `requiredExtensions`, and all but the first child of a `<switch>` whose conditions hold. An element that draws nothing has no bounds, `undefined`, as `getPathBounds([])`; `getBBox()` gives a box of zeros at the origin, like a point there.
- **`<use>`** draws the element it links to, with the `viewBox` of a `<symbol>` or `<svg>` and its own `width` and `height` for them. A missing element and one that contains the `<use>` draw nothing. One call measures up to 500,000 elements in `<use>` elements and 1,500 one inside another; beyond that the result is `undefined`. When the root is not an `<svg>`, a missing element may be elsewhere in the document, and the result is `undefined`; a nested `<svg>` as the root is taken for the whole document.
- **`undefined` when the bounds cannot be told**, also for a group with such an element:
  - its matrix is unknown ([Element matrices](#element-matrices));
  - a `<text>` that is not empty, without [`measureText`](#text-measured-by-the-page): its size depends on the font, and browsers differ by up to 20% for the same text;
  - a relative or invalid size, or an `<image>` without one;
  - a `<style>` under the root that sets `display` or a geometry property such as `width` or `d`, whatever it selects;
  - a `<use>` of another file, or of a `<symbol>` with a position, `refX`, `refY` or `transform`, which browsers support differently;
  - `systemLanguage`, or a `<switch>` where browsers choose different children, such as one that starts with `<title>`.
- **Tests.** In browsers, 500 random documents per run, with nested groups, `<svg>`, `<switch>` and `<use>`, have the box of `getBBox()` to within 0.1%. In the corpus, both functions agree on every element.

### Painted bounds

With `{ painted: true }`, both functions measure what is painted instead of the geometry (A39):

```ts
// <line x1="2" y1="5" x2="8" y2="5" stroke="red" stroke-width="2"/>
getElementBounds(root, line); // { x: 2, y: 5, width: 6, height: 0 }
getElementBounds(root, line, { painted: true }); // { x: 2, y: 4, width: 6, height: 2 }
```

- **The stroke** counts with its joins, caps and miter limit, drawn through the whole matrix. It is the union of the lines across the path, half a width to each side, with the joins and caps, so it reaches farthest where the path turns, at a join or cap, or where the inner edge of a tight bend turns back. A round cap counts as the half of a disc that faces outward, and a round corner as a sector, which matters where a line is shorter than half the width. Where a curve turns back on itself, browsers round the end with any join, so it counts as a round cap. A path of no length is a point with a round or square cap. Dashes count as a solid line, with room for their caps at every corner.
- **What is invisible** does not count: a shape with `fill="none"` and no stroke, such as the empty square behind many icons, `visibility="hidden"`, the fill of a line, and what a matrix flattens. Any other paint counts, also a transparent color, `opacity="0"`, which animations often show, and a gradient that does not exist.
- **Inherited values** come from the ancestors up to the root passed in, and from a `<use>`. What the parents of that root set is not known: with a shape as its own root, only its own attributes count.
- **`undefined`** also when a stroked shape has a relative width, `vector-effect="non-scaling-stroke"`, `var()` or an invalid value, and when a `<style>` sets `visibility` or the stroke. A `<style>` that sets `fill` may fill any shape, so all count as filled: the bounds may be too large, never too small.
- **Not included:** markers and filters, and what clip paths and masks hide still counts.
- **Tests.** In browsers, 300 random strokes per run, with curves, arcs, every join and cap, and transforms, are compared with the pixels: nothing is painted outside of the bounds, and something is near each edge. Two differences come from how browsers draw: they simplify a bend much tighter than the stroke, so the bounds may be larger there, and for a few cubic curves that lie on a line and turn back, such as `M2 -3L2 1C2 -1 2 -3 2 -2`, a rounding error rounds the corner before the curve, which the bounds leave out.

### Text measured by the page

The size of a text depends on the fonts of the page, so the library cannot tell it, but a page can. The option `measureText` of both functions gives the box of a `<text>` (A53):

```ts
// `nodes` is a Map from the elements to their nodes on the page.
getElementBounds(root, group, {
  measureText: (text) => nodes.get(text)?.getBBox(),
});
```

- **In the coordinates of the text**, as `getBBox()` gives them, without its own `transform`. The library applies the matrices.
- **Called** for each `<text>` that is not empty and may be drawn. With `painted`, not for one that paints nothing.
- **Not tight.** The letters are not known, only their box, so the bounds of a rotated text are those of the rotated box. The box itself is that of the lines, with room above and below the letters, and a letter of some fonts reaches out of it.
- **With `painted`**, half the width of the widest stroke in the text is added on each side, for the whole box. This is an estimate, not exact as for shapes: a sharp corner of a stroke may reach farther. A text with nothing painted, by `fill`, `stroke` or `visibility`, also of each `<tspan>`, does not count.
- **Still `undefined`** when the function returns `undefined`, a size that is not positive, as `getBBox()` does for a node that is not rendered, or a number that is not finite; and for a text drawn by a `<use>`, which may inherit another font there than where it was measured.
- **`fitViewBox` does not take it** and leaves a document with a text alone: it promises to cut nothing, and letters may reach out of their box.
- **Tests.** In browsers, a group with transformed texts and a shape has the box of `getBBox()`.

### Fit the viewBox

`fitViewBox(document, options?)` sets the `viewBox` to what is painted, so that no empty space is left around the drawing (A40):

```ts
// <svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12"/></svg>
fitViewBox(document); // true: viewBox="4 6 16 12"
fitViewBox(document, { padding: 1 }); // true: viewBox="3 5 18 14"
```

- **`width` and `height` stay**, so an icon keeps its size on the page, and its drawing is larger and in the middle.
- **It only trims.** What was cut at the edge of the old `viewBox` stays out of sight. A page shows free space beside a `viewBox` of other proportions, where such a part would appear, so on an axis where the drawing is cut, the `viewBox` keeps the old proportions or wider ones and may leave some empty space. This holds when the drawing is shown in the proportions of the old `viewBox`. A part of less than a thousandth of the size is ignored. A document without a `viewBox` gets one around the whole drawing.
- **`padding`** is in the units of the `viewBox`, and may take it past its old edge.
- **Rounded outwards**, to 10⁻⁴ of the larger side or finer, so nothing is cut.
- **`true` when it fits**, also when it did before. **`false` when it changed nothing** because that might spoil the drawing:
  - the painted bounds are unknown, as with a text, or nothing is painted or visible;
  - markers, filters, animations or a `<script>`, which may draw outside of the bounds;
  - a percentage of the `viewBox`, also a default one, such as `x2` of a gradient in `userSpaceOnUse` or the size of a nested `<svg>`;
  - `preserveAspectRatio` of `none`, which would stretch the drawing, or `slice`, which would cut it.
- **Tests.** Drawn in the three browsers, fitted icons of Bootstrap, Simple Icons and Tabler lose nothing and show nothing that was cut.

## References

`findReferences(parent, id)` lists what refers to an id (A46): the shapes a gradient fills, the `<use>` of a symbol, the content a mask covers. An editor needs it to know what a change of an element affects and whether the element can go:

```ts
// <linearGradient id="a"/><path fill="url(#a)"/>
findReferences(document, "a");
// { references: [{ element: path, attribute: "fill" }], complete: true }
```

- **One entry for an attribute**, also when it refers to the id twice, in document order. For a `<style>` that refers to it, `attribute` is left out. What is a reference is described for `prefixIds` below; both use the same code.
- **`complete`** is `false` in the cases in which `prefixIds` changes nothing, such as a `<script>`: the list has what can be read, but an empty one does not mean that nothing uses the id. The result is an object, so that this is not missed.
- **The id does not have to exist**, so broken references are found as well.
- **Only direct references.** When a path uses a gradient `b` that links to `a`, only `b` refers to `a`; call it again for `b`. References from inside the element itself are listed like others.
- **One call reads the whole tree.** To count the references of every id in a large document, that is one pass for each.

`prefixIds(parent, prefix)` puts a prefix before every `id` in a document or element and before every reference to one of them (A36), so several SVGs can stand in one HTML page, where ids are shared and `url(#a)` finds the first `a`:

```ts
prefixIds(document, "icon1_"); // true
// <linearGradient id="icon1_a"/><path fill="url(#icon1_a)"/>
```

- **What is a reference.** `href` and `xlink:href`, also as the values of an animation of that attribute; `url(#…)` in any attribute and in `<style>`; `#a` in a selector; the id before the dot in `begin` and `end`; ARIA relations, and HTML attributes such as `for` inside `<foreignObject>`. `removeUnusedIds` finds references with the same code ([Context passes](OPTIMIZE.md#context-passes)).
- **Only known ids.** A reference changes only when an element of the tree passed in has the id. `sprite.svg#a`, a reference to nothing and, when an element is passed, one to an id outside it stay as they are. In a `<style>`, `#abc` is a selector before a `{` and a color before a `;` or `}`, so a color never changes.
- **Escaped references** such as `#a\.b` in CSS and `#a%20b` in a URL are decoded to compare them, and the prefix is inserted before what is written. Nothing else in a value changes.
- **All or nothing.** The result is `false`, and nothing has changed, when something may refer to ids in a way that cannot be read: a `<script>`, an event handler attribute, a `javascript:` link, `@import`, `<?xml-stylesheet?>`, or an attribute selector that matches ids or references, such as `[id^="a"]`. A partly renamed document would be broken, and without a result the caller would not know that its ids still clash.
- **The prefix** is an ASCII letter or `_`, then letters, digits, `_` and `-`, or a `TypeError` is thrown. It needs no escapes in CSS or URLs. No separator is added.
- **`_` is a better separator than `-`.** In `begin="a-b.click"` SMIL reads `-` as a minus. Tested in the three browsers: Firefox needs `a\-b.click`, and Chromium and WebKit do not find the id either way. So a prefix with `-` gives `false` when an animation waits for an id that would change.
- **Every call adds the prefix**, also to an id that starts with it. Skipping those would give `a` and `x_a` the same id, `x_a`.
- **Not changed:** classes and `@keyframes` names, which `prefixClasses` changes. Links from outside, `file.svg#a`, and scripts of the page that look for an old id no longer find it.
- **Tests.** In the corpus, every reference that found an element finds the prefixed one. The browser tests draw the corpus after prefixing and match 500 random ids per run, escaped with `CSS.escape()`, against the changed selector.

`prefixClasses(parent, prefix)` does the same for the names in style sheets (A45). Illustrator calls the classes of every file `.cls-1`, `.cls-2` and so on, and a `<style>` applies to the whole page, so the second SVG restyles the first:

```ts
prefixClasses(document, "icon1_"); // true
// <style>.icon1_cls-1{fill:red}</style><path class="icon1_cls-1 icon"/>
```

- **Only classes that a `<style>` of the tree selects** change, in selectors, in `class` and in the values of an animation of `class`. `icon` above stays, since the page may style it. A selector changes also when no element has its class, or it would match elements of the page.
- **`@keyframes` names** change too, with `animation` and `animation-name` in style sheets and `style` attributes. A name without `@keyframes` in the tree stays.
- **All or nothing**, as with `prefixIds`: `false` with a `<script>`, an event handler attribute, a `javascript:` link, `@import`, `<?xml-stylesheet?>`, or an attribute selector that compares `class` or `style`, such as `[class^="a"]`. When there are `@keyframes`, also with a `var()` or another function that may give an animation its name, and with a name that is a keyword of `animation`, such as `ease`.
- **Selectors without a class**, such as `path` or `*`, still match in the whole page. Limiting them to the SVG would take a class or an id more in each selector, which changes which rule wins. Names of fonts, layers and custom properties do not change either.
- **The prefix** follows the same rules, and every call adds it.
- **Tests.** In the browsers, elements with 300 random classes per run, escaped with `CSS.escape()`, keep their style and animation, and the corpus draws the same after prefixing.

## Sprites

`createSprite(icons)` puts icons into one document, each as a `<symbol>` (A47), so a page loads them once and draws one with `<use>`:

```ts
const sprite = createSprite([
  { id: "home", document: home },
  { id: "logo", document: logo },
]);
// <svg xmlns="…"><symbol id="home" viewBox="0 0 24 24" fill="none">…</symbol>…</svg>
```

```html
<svg width="24" height="24"><use href="sprite.svg#home" /></svg>
```

- **The root becomes the symbol** with its attributes, so a `fill`, a `stroke` or a class there still applies to the content. `id`, `x`, `y`, `width`, `height` and `version` do not move, and neither do `width` and `height` in its `style`: the page sets the size. Without a `viewBox`, the symbol gets one from a size in absolute units. When something in the icon refers to the id of its root, a `<g>` around the content keeps it.
- **Names get a prefix** with `prefixIds` and `prefixClasses` ([References](#references)): `home_` for `home`. `-` becomes `_`, a digit gets a `_` before it, and a number is added where the ids or prefixes of two icons could meet, as with the icons `a` and `a_b`. Do not rely on the prefixed names.
- **Ids of icons** are ASCII letters, digits, `_` and `-`, which need no escape in a link, or a `TypeError` is thrown, as for a repeated id. An array keeps the order of the icons, which an object does not for keys such as `"123"`.
- **Icons that cannot be isolated throw** an `Error` with the id of the icon and the reason, rather than change others: those that `prefixIds` or `prefixClasses` cannot change, and those with a `<style>` that has a selector without a class or an id outside of functions, such as `path`, `*` or `:not(.a)`, or that selects the root, as `svg` and `:root` do. Rules in `@media` are read as well. A `transform`, `clip-path`, `mask` or `filter` on the root throws too: there it works on the box of the root in pixels of the page, and tests in the three browsers show another picture on a symbol. One that a class of the root sets is not found.
- **In an HTML page**, hide the sprite with `width="0" height="0" style="position:absolute"` on its root. With `display:none`, gradients in it may not be drawn. `createSprite` does not add this, since a file does not need it.
- **Not optimized.** Call `optimizeDocument` for each icon before.
- **Tests.** In the browsers, the icons of the corpus, in groups of ten, and icons with the same ids and classes are drawn from a sprite and compared with the files.
