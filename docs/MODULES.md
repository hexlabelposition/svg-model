# Modules

Why the modules that work on attribute values are the way they are: what was decided, what was rejected, and where browsers differ. What the functions do is in the [guides](../website/src/content/docs/guides/), and how they do it is in the comments of the code. The rules every module follows are in [ARCHITECTURE](ARCHITECTURE.md); the optimization passes are in [OPTIMIZE](OPTIMIZE.md).

## Spec data

`src/spec/generated/` is built by `scripts/generate-spec` from pinned W3C sources and committed. `bun run spec:generate` writes it, and `bun run spec:check`, which CI runs, fails when it differs from its pins.

### Sources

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

### Rules

- **Validity comes from the specs only.** Browsers do not implement all of SVG 2, but a document that uses an unsupported feature is still valid. Browser support is generated as separate data, for functions that ask for it, and never adds or removes a name.
- **webref is a check, not a source.** The generator fails when the element names it reads from svgwg differ from `@webref/elements`, which catches a moved or renamed definitions file.
- **Nothing unknown passes.** An unknown datatype, an undefined name or an attribute without a value type fails the generator, and so does an override that is no longer used.
- **Pinning ([Dependency policy](TOOLING.md#dependency-policy)).** svgwg is pinned to a commit SHA, every downloaded file to a SHA-256 checksum, and the npm packages to exact versions ignored by Dependabot. Updating a source is a separate commit that regenerates the data.
- **Licenses.** The svgwg files are under the W3C Document License, the DTD under its W3C copyright notice, BCD under CC0, and webref and webidl2 under MIT. Only facts such as names, categories and types are generated, no spec text, and each generated file names its sources and their licenses in a header.
- **The data is not exported,** only the types and functions built on it, so its shape can change without a breaking change.

### Value types

Every attribute has a value type: the keywords of an enumeration, or a kind from svg-model's own vocabulary in `scripts/generate-spec/model.ts`, so that each maps to a typed read. SVG 1.1 takes them from the DTD. SVG 2 has no single source for them, so `values.ts` tries several in order and has overrides for what none of them gives.

### Types and runtime checks

- **The version is last and optional.** Without one, a name is valid if SVG 1.1 or SVG 2 defines it, which fits real files: editors still write SVG 1.1 attributes such as `enable-background`.
- **The AST is not narrowed** by these types, because a parsed document may contain anything.
- **`isSvgAttributeName` is a type guard only for an element name known at compile time.** For one known at run time, a guard would narrow to `never` or leave nothing for the `false` branch, so an overload returns a plain `boolean`.
- **Bundle size.** These functions are the largest exports, because the generated objects also carry the value types that the typed reads need. Splitting names from value types is possible later without an API change.

## Colors

The module works with colors where they are written, not with the color an element is rendered in: that needs the whole CSS cascade ([Non-goals](ARCHITECTURE.md#non-goals)). So selectors, inheritance and `url(#…)` are not resolved. Every color `extractColors` reports is one that `replaceColor` can change, in the place it reports it.

### Color values

- **The notation is kept,** so a color is written back as it was. Comparing colors is a separate step, `normalizeColor`.
- **Values are not clamped** when they are read, as CSS clamps them only when it renders the color.
- **`none` in a color is read as `0`,** as CSS Color 4 renders it and Chromium and Firefox draw it. WebKit draws an `lch()` or `oklch()` color whose hue is `none` as a gray. It differs from `0` only where CSS mixes two colors.
- **Not read** are other color functions, system colors, `calc()` and SVG 1.1 `icc-color(…)`. They can be added later without an API change.
- **Commas in `rgb()` and `hsl()`** are written because SVG 1.1 renderers read them too.

### Normalization

- **sRGB with 8 bits for each channel** loses nothing a browser keeps for `rgb()`, `hsl()`, `hwb()`, hex and named colors: browsers store these the same way.
- **Colors outside of sRGB are clamped** in each channel. CSS Color 4 describes a mapping that lowers the chroma instead, but browsers clamp, and the result is the color they draw on an sRGB canvas.
- **`currentColor` equals only itself,** as the color alone does not tell its value.

### Where colors are read

- **The color properties are a fixed list,** which a test checks against the spec data, so that `colors` pulls no spec data into a bundle ([Module structure](ARCHITECTURE.md#module-structure), rule 2).
- **By syntax, on any element.** A value that is not a color or paint is skipped, not reported: `fill="freeze"` on `<animate>` is not a paint.
- **Animations** count, so that a replaced color does not come back when they run. Values that are added to another color do not, since they are not colors that show.
- **`<style>` sheets** count, because editors use them: Illustrator writes `.st0{fill:#D1DAE5;}`. Each text and CDATA child is read on its own, so a rule split by an XML comment is not read, and nested CSS rules are skipped.
- **Paints without a color,** such as `none`, are reported, so that the result also tells which shapes are unpainted.
- **No helper for distinct colors:** it would only wrap one line.

## Paths

### Data model

- **Named fields, not value arrays.** The SVG 2 `getPathData()` draft uses `{ type, values: [...] }`; named fields let TypeScript check each command and read like the colors.
- **A plain array,** without a wrapper object, so a path can be edited, mapped and stored as JSON like the AST ([Data model](ARCHITECTURE.md#data-model)).
- **Commands are kept as written.** Only the letters that a path may leave out are added, a lexical detail like the quote style in XML.

### Parsing

- **Invalid is `undefined`, as a whole.** Browsers draw the commands before an error, but a path cut at the error would lose the rest when written back. A function that reads the valid prefix can be added if something needs one.
- **What browsers read.** `5.` is valid in SVG 1.1, but browsers reject it, and no browser implements the bearing command `B` of the SVG 2 draft. Neither is read.

### Numbers

- **No implicit rounding.** Rounding loses data, and how much is acceptable depends on the use: 2-3 decimal places are enough for a 24×24 icon, not for a map. Numbers are read exactly, as doubles, which keep more than the 32-bit floats of browsers, and written in the shortest form that reads back.
- **Exact sums.** Making a relative command absolute adds coordinates, and in doubles about one sum in five of random decimals shows noise, such as `0.1 + 0.2 = 0.30000000000000004`. The result is rounded to the larger number of decimal places of its operands, which is exactly the decimal sum, so nothing is lost.

### Output

- **`stringifyPath` writes one readable form,** with every letter and one space between numbers, which is easy to read and to compare in a diff. It is about 25% longer than the paths of icon sets. The shortest form is optimization, and `minifyPath` writes it ([OPTIMIZE](OPTIMIZE.md)).
- **Normalizing keeps arcs,** since curves in their place would change the geometry.

### Splitting into subpaths

`splitPath` leaves nothing out, not even a moveto that draws nothing, so that `splitPath(path).flat()` draws the same as the path. To drop these, keep the subpaths with more than one segment.

### Reversing

`reversePath` is for the direction of a dash animation, of text on a path or of a hole. It reverses the order of the subpaths too, so that the point at a distance from the start is the one that was at that distance from the end; `splitPath(path).flatMap(reversePath)` keeps the order. Points are swapped, not computed, so the result is exact.

## Geometry

### Bounds

- **Exact, not those of the control points,** which are larger for most curves. This is what `getBBox()` returns, and what layout needs.
- **Browsers differ on degenerate paths.** In Chromium and Firefox, `getBBox()` leaves a moveto at the end of a path out of a path of lines but counts it in a path with curves; Chromium counts segments of zero length for lines only, and Firefox not at all. svg-model follows the geometry: such a moveto does not count, and such a segment does.
- **No function for the center:** it would only wrap one line.

### Length

- **To a relative error below 10⁻¹⁰,** without an option: a length is cheap at this precision, so a lower one would not save enough.
- **Narrow dips.** Where a curve nearly stops and turns back, a quadrature that halves its interval can agree with itself and still miss the dip; property tests found such a curve off by 4 × 10⁻⁹. So the intervals are split around each dip first.
- **Browsers are less exact.** They draw arcs as cubic curves and measure them up to about 0.04% longer, and Firefox measures a curve that lies along a line up to a third too short.

### Point at a length

- **The angle comes with the point,** since finding the parameter is the costly part and both need it. It is in degrees, as `rotate()` takes it.
- **Where segments meet,** the point and the angle are those of the segment that ends there.

### Measuring once

`measurePath` returns a snapshot rather than relying on a hidden cache by path object, which would go stale when the path is changed in place. 500 points on a path of 292 segments take 0.14 ms instead of 32 ms. For one point, `getPointAtLength` is enough: it stops at the segment that holds the distance.

### Converting to cubic curves

A cubic curve cannot draw an ellipse, so arcs are approximated by a curve for each quarter turn or less. The largest distance is 0.027% of the radius, 0.003 units for a radius of 10, so there is no option for it.

## Transforms

### Matrices

- **Plain objects of six numbers.** SVG transforms are 2D affine maps, and `DOMMatrix` is not a plain object and does not exist in Node.js.
- **No exported identity:** any caller could change it ([Public API](ARCHITECTURE.md#public-api)). `getTransformMatrix([])` returns a new one.
- **Exact right angles.** Angles are reduced in degrees, before they are converted to radians. Otherwise `rotate(90)` would leave noise, since `Math.cos(Math.PI / 2)` is 6 × 10⁻¹⁷.

### Grammar

- **SVG 1.1, as browsers apply it.** SVG 2 gives the attribute the syntax of the CSS property, but Chromium, Firefox and WebKit ignore `rotate(45deg)`, `translateX(10)` or `none` there. `parseTransform` reads what browsers draw, so baking a list into path data never changes the picture. The CSS syntax is read only for the matrices of elements ([CSS transforms](#css-transforms)).
- **One comma between functions.** The SVG 1.1 grammar allows several, but only Firefox reads them.
- **Optional arguments are kept as written,** so a list writes back as it was read.

### Transforming path data

- **Arcs stay arcs,** since an affine map turns an ellipse into an ellipse. Similarities and scales along the axes are handled apart, as they are exact without a singular value decomposition.
- **A singular matrix** collapses the path onto a line or a point. Browsers do not render an element with such a transform, so a pass that bakes transforms into paths has to skip it.
- **`transformPath` is in `geometry`,** next to the center form of arcs it needs, so `transforms` depends only on `shared`.

## Shapes

- **The start and direction of SVG 2.** Dashes, and positions along the outline, count from the start, so they are part of what the shape draws.
- **Three results.** `[]` when the shape draws nothing, and `undefined` when the element alone does not tell. An invalid value makes the whole result `undefined`, as in `parsePath`, although browsers fall back to another value or draw the points before the error.

## Layout

The module works on elements, not on values, and changes nothing. When a document does not tell the answer, the result is `undefined` rather than a guess.

### Element matrices

- **In the units of the root,** without its own `transform` and `viewBox`, so the result does not depend on the size on a page, which a file may not tell. `getCTM()` gives pixels.
- **A `<style>` counts for every element,** as selectors are not matched: a `transform` or the like anywhere in one under the root gives `undefined`. So does a sheet it imports.
- **A `transform` that does not parse** gives `undefined`, although browsers draw the element as if it had none.
- **One or many.** Nodes do not link to their parents, so `getElementMatrix` searches the root on each call. `getElementMatrices` does all in one pass and is a snapshot, like `measurePath`.
- **WebKit** ignores a `transform` on a nested `<svg>`, and applies the attribute in spite of `transform: none` in `style`. Chromium, Firefox and this module do as SVG 2 and CSS define.

### CSS transforms

- **The property wins over the attribute,** `none` too. `translate`, `rotate` and `scale` are applied in this order, however they are written, and before `transform`.
- **`undefined` for a value that is not valid,** although browsers fall back to the attribute.

### Fill boxes

- **`transform-box: fill-box`** is read because it is how CSS turns a shape around its center. The matrix functions have to include what measures the geometry for it, which makes their bundles about twice as large.
- **A group with rotated elements** has the tight box around them, as in Firefox. Chromium and WebKit take the box around the rotated boxes, so the center of such a group may differ there.
- **Not read** are `stroke-box`, `content-box` and `border-box`, and the box of a nested `<svg>`, in which browsers differ. The box of a text is known only to the bounds, with [`measureText`](#text-measured-by-the-page).

### Element bounds

- **Tight.** Each shape is measured as its path drawn through the whole matrix, as in Firefox. Chromium and WebKit measure the box around the rotated box.
- **An element that draws nothing** has no bounds. `getBBox()` gives a box of zeros at the origin, like a point there.
- **Limits.** One call measures up to 500,000 elements in `<use>` elements and 1,500 one inside another, since a few `<use>` elements can draw billions. Beyond that the result is `undefined`.
- **`undefined` where browsers differ:** for a text, whose size differs by up to 20%; for a `<use>` of a `<symbol>` with a position, `refX`, `refY` or `transform`; and for a `<switch>` that starts with `<title>` or the like.

### Painted bounds

- **The stroke is exact,** with its joins, caps and miter limit, drawn through the whole matrix; how it is measured is in `src/geometry/stroke.ts`. Dashes count as a solid line, with room for their caps at every corner.
- **Too large rather than too small.** Where a curve turns back on itself, the end counts as round with any join, although browsers leave some such ends flat. A `<style>` that sets `fill` may fill any shape, so all count as filled.
- **Any paint other than `none` counts,** also a transparent color and `opacity="0"`, which animations often show. The empty square behind many icons, with `fill="none"`, does not.

### Text measured by the page

- **`measureText`** exists because the size of a text depends on the fonts of the page, which a page can measure and the library cannot.
- **Not tight.** Only the box of the letters is known, so the bounds of a rotated text are those of the rotated box, and a letter of some fonts reaches out of it. With `painted`, half the width of the widest stroke is added on each side, an estimate.
- **`undefined` for a text drawn by a `<use>`,** which may inherit another font there than where it was measured.
- **`fitViewBox` does not take it:** it promises to cut nothing, and letters may reach out of their box.

### Fit the viewBox

- **It only trims.** What was cut at the edge of the old `viewBox` stays out of sight. A page shows free space beside a `viewBox` of other proportions, where such a part would appear, so on an axis where the drawing is cut, the `viewBox` keeps the old proportions or wider ones and may leave some empty space. This holds when the drawing is shown in the proportions of the old `viewBox`.
- **`true` when it fits**, also when it did before, so `false` always means that it could not tell.

## References

- **Finding and changing references share their code** with `removeUnusedIds` ([Context passes](OPTIMIZE.md#context-passes)), so they agree on what a reference is.
- **All or nothing.** `prefixIds` and `prefixClasses` return `false` and change nothing when something may use a name in a way that cannot be read, such as a `<script>` or `[id^="a"]`. A partly renamed document would be broken, and without a result the caller would not know that its names still clash.
- **`complete` in `findReferences`** is `false` in the same cases. The result is an object, so that this is not missed.
- **`_` is a better end of a prefix than `-`.** In `begin="a-b.click"` SMIL reads `-` as a minus: Firefox needs `a\-b.click`, and Chromium and WebKit do not find the id either way. So a prefix with `-` gives `false` when an animation waits for an id that would change.
- **Every call adds the prefix,** also to a name that starts with it. Skipping those would give `a` and `x_a` the same id, `x_a`.
- **Only classes that a `<style>` of the tree selects** change, as the page may style others. A selector changes also when no element has its class, or it would match elements of the page.
- **Selectors without a class,** such as `path`, are not limited to the SVG: that would take a class or an id more in each selector, which changes which rule wins.

## Sprites

- **Icons that cannot be isolated throw** rather than change others.
- **A `transform`, `clip-path`, `mask` or `filter` on the root throws,** as it works on the box of the root in pixels of the page, and browsers show another picture on a symbol. One that a class of the root sets is not found.
- **An array, not an object,** keeps the order of icons with keys such as `"123"`.
- **When something in the icon refers to the id of its root,** a `<g>` around the content keeps it, since the symbol has the id of the icon.
- **The attributes that hide a sprite in an HTML page** are not added, since a file does not need them.
