---
title: Benchmarks
description: Speed, bundle sizes and what the optimization passes save, compared with svgson, svg-parser and SVGO.
---

How each of these is measured is in [Tools](https://github.com/hexlabelposition/svg-model/blob/main/CONTRIBUTING.md#tools). The numbers are updated when a release changes them.

## Speed

From the benchmark suite in [`scripts/benchmarks/`](https://github.com/hexlabelposition/svg-model/tree/main/scripts/benchmarks) (`bun run bench`), compared with svgson 5.3.1 and svg-parser 2.1.0 on Node.js 26.13.1, Linux, Intel Core i5-11400H. Each cell shows how many times more operations per second svg-model runs; below 1× means svg-model is slower.

| Input                          | `parse` vs svg-parser | `parse` vs svgson | `stringify` vs svgson |
| ------------------------------ | --------------------- | ----------------- | --------------------- |
| Bootstrap Icons, 2,078 files   | 5.4×                  | 18.7×             | 2.5×                  |
| Inkscape export, 4 KB          | 3.5×                  | 7.0×              | 2.9×                  |
| Bootstrap Icons sprite, 1.1 MB | 5.5×                  | 22.0×             | 3.2×                  |

svg-parser has no serializer, and svgson's tree leaves out comments, DOCTYPE and whitespace-only text, so it has less to write. Numbers depend on the machine and the runtime: run the benchmarks to compare on yours.

## Bundle sizes

The size of each export in a bundle that imports nothing else, from `bun run size`. No export adds to a bundle of `parse` alone: every module is tree-shaken.

- **Spec data** is the largest part: `isSvgElementName`, `isSvgAttributeName` and `getPresentationValue` carry the generated element and attribute objects, with the value types that the typed reads need.
- **Colors** are mostly the named color table, which `parseColor` reads and `stringifyColor` checks names against.
- **Path functions** that measure or rewrite path data, `getPathBounds`, `getPathLength`, `getPathPointAtLength`, `measurePath`, `measurePathSegments`, `minifyPath`, `pathToCubics`, `reversePath`, `splitPathIntoSubpaths` and `transformPath`, include `normalizePath`, and `transformPath` also `getTransformMatrix`. `roundAllPaths` adds the path and transform functions, `parseStyle` and the reads of `viewBox` and lengths it uses, and `applyTransformsToPaths` mostly `transformPath` and `minifyPath`.

| Export                       | Minified, kB | Gzipped, kB |
| ---------------------------- | ------------ | ----------- |
| **Parse and stringify**      |              |             |
| `parse`                      | 15.5         | 5.5         |
| `parseLenient`               | 18.6         | 6.7         |
| `extractSvgs`                | 18.5         | 8.0         |
| `stringify`                  | 5.6          | 2.3         |
| `SvgParseError`              | 0.3          | 0.2         |
| **Tree**                     |              |             |
| `getRoot`                    | 0.2          | 0.2         |
| `clone`                      | 0.5          | 0.2         |
| `createElement`              | 0.3          | 0.3         |
| `removeElement`              | 0.3          | 0.2         |
| `removeElements`             | 0.5          | 0.3         |
| `walk`                       | 0.2          | 0.2         |
| `find`                       | 0.3          | 0.2         |
| `findAll`                    | 0.3          | 0.2         |
| `findElement`                | 0.4          | 0.2         |
| `findAllElements`            | 0.4          | 0.2         |
| `isElement`                  | 0.1          | 0.1         |
| `isText`                     | 0.1          | 0.1         |
| `isCData`                    | 0.1          | 0.1         |
| `isComment`                  | 0.1          | 0.1         |
| `isInstruction`              | 0.1          | 0.1         |
| `isDoctype`                  | 0.1          | 0.1         |
| **`class` and `style`**      |              |             |
| `hasClass`                   | 0.2          | 0.2         |
| `addClass`                   | 0.4          | 0.3         |
| `removeClass`                | 0.4          | 0.3         |
| `toggleClass`                | 0.7          | 0.4         |
| `parseStyle`                 | 2.0          | 0.9         |
| `stringifyStyle`             | 2.1          | 1.0         |
| `getStyleProperty`           | 2.1          | 1.0         |
| `hasStyleProperty`           | 2.1          | 1.0         |
| `setStyleProperty`           | 2.6          | 1.2         |
| `removeStyleProperty`        | 1.8          | 0.9         |
| **Typed reads**              |              |             |
| `parseNumber`                | 0.8          | 0.4         |
| `parseInteger`               | 0.5          | 0.3         |
| `parseNumberList`            | 0.9          | 0.5         |
| `parseNumberPair`            | 1.0          | 0.5         |
| `parseNumberOrPercentage`    | 0.9          | 0.5         |
| `parseLength`                | 1.5          | 0.8         |
| `parseLengthList`            | 1.6          | 0.8         |
| `parseAngle`                 | 1.0          | 0.5         |
| `parseKeyword`               | 0.2          | 0.2         |
| `parseViewBox`               | 1.0          | 0.5         |
| `parsePreserveAspectRatio`   | 0.6          | 0.4         |
| `getNumber`                  | 0.9          | 0.4         |
| `getInteger`                 | 0.6          | 0.4         |
| `getNumberList`              | 1.0          | 0.5         |
| `getNumberPair`              | 1.1          | 0.5         |
| `getNumberOrPercentage`      | 1.0          | 0.5         |
| `getLength`                  | 1.6          | 0.8         |
| `getLengthList`              | 1.7          | 0.9         |
| `getAngle`                   | 1.1          | 0.6         |
| `getKeyword`                 | 0.4          | 0.2         |
| `getViewBox`                 | 1.1          | 0.5         |
| `getPreserveAspectRatio`     | 0.8          | 0.4         |
| **Spec data**                |              |             |
| `isSvgElementName`           | 38.1         | 6.0         |
| `isSvgAttributeName`         | 38.3         | 6.1         |
| `getPresentationValue`       | 31.5         | 5.0         |
| **Colors**                   |              |             |
| `parseColor`                 | 6.9          | 2.9         |
| `stringifyColor`             | 4.4          | 2.0         |
| `normalizeColor`             | 5.6          | 2.6         |
| `isSameColor`                | 11.0         | 4.5         |
| `extractColors`              | 12.6         | 5.0         |
| `getUniqueColors`            | 16.7         | 6.6         |
| `replaceColor`               | 16.9         | 6.6         |
| `replaceAllColors`           | 21.8         | 8.6         |
| `minifyColor`                | 7.5          | 3.3         |
| `minifyAllColors`            | 17.1         | 6.7         |
| **Paths and geometry**       |              |             |
| `parsePath`                  | 1.5          | 0.7         |
| `stringifyPath`              | 1.0          | 0.5         |
| `normalizePath`              | 1.9          | 0.9         |
| `splitPathIntoSubpaths`      | 2.1          | 0.9         |
| `reversePath`                | 2.8          | 1.2         |
| `isClosedPath`               | 0.2          | 0.1         |
| `roundPath`                  | 2.4          | 1.2         |
| `minifyPath`                 | 4.9          | 2.0         |
| `getPathBounds`              | 4.3          | 2.0         |
| `getPathLength`              | 5.5          | 2.6         |
| `getPathPointAtLength`       | 7.2          | 3.4         |
| `measurePath`                | 7.4          | 3.5         |
| `measurePathSegments`        | 5.6          | 2.6         |
| `pathToCubics`               | 3.6          | 1.6         |
| `simplifyPath`               | 8.1          | 3.5         |
| `shapeToPath`                | 9.4          | 3.6         |
| `replaceShapeWithPath`       | 11.2         | 4.2         |
| `canReplaceShapeWithPath`    | 10.6         | 4.1         |
| `isShape`                    | 0.2          | 0.1         |
| **Layout**                   |              |             |
| `getElementMatrix`           | 28.3         | 10.8        |
| `getAllElementMatrices`      | 28.2         | 10.8        |
| `getElementBounds`           | 35.5         | 13.6        |
| `getAllElementBounds`        | 35.1         | 13.5        |
| `fitViewBox`                 | 38.7         | 14.8        |
| `removeRootDimensions`       | 6.9          | 2.9         |
| `transformElement`           | 7.0          | 3.0         |
| `hasAnimations`              | 3.9          | 1.5         |
| **References**               |              |             |
| `findReferences`             | 4.2          | 2.0         |
| `hasScripts`                 | 1.0          | 0.5         |
| `indexReferences`            | 4.4          | 2.1         |
| `prefixClasses`              | 5.8          | 2.6         |
| `prefixIds`                  | 4.7          | 2.2         |
| **Sprites**                  |              |             |
| `createSprite`               | 17.6         | 7.0         |
| `canAddToSprite`             | 13.4         | 5.4         |
| **Transforms**               |              |             |
| `parseTransform`             | 1.4          | 0.7         |
| `stringifyTransform`         | 1.0          | 0.5         |
| `minifyTransform`            | 3.5          | 1.5         |
| `getTransformMatrix`         | 1.0          | 0.6         |
| `multiplyMatrices`           | 0.2          | 0.2         |
| `invertMatrix`               | 0.4          | 0.3         |
| `canInvertMatrix`            | 0.4          | 0.3         |
| `isIdentityMatrix`           | 0.1          | 0.1         |
| `transformPoint`             | 0.1          | 0.1         |
| `transformPath`              | 5.9          | 2.6         |
| **Optimization passes**      |              |             |
| `removeComments`             | 0.6          | 0.3         |
| `minifyAllPaths`             | 6.9          | 2.7         |
| `minifyAllTransforms`        | 5.2          | 2.2         |
| `getPathDecimalPlaces`       | 0.4          | 0.3         |
| `roundAllPaths`              | 19.9         | 7.9         |
| `simplifyAllPaths`           | 20.9         | 8.4         |
| `applyTransformsToPaths`     | 18.6         | 7.4         |
| `removeMetadata`             | 0.6          | 0.3         |
| `removeEditorData`           | 2.2          | 1.0         |
| `removeUnusedIds`            | 4.2          | 2.0         |
| `removeUnusedNamespaces`     | 0.7          | 0.4         |
| `removeInvisibleElements`    | 30.0         | 12.0        |
| `removeRedundantAttributes`  | 13.9         | 5.4         |
| `optimizeDocument`           | 70.2         | 26.1        |
| `optimizeSvgString`          | 90.0         | 32.5        |
| `removeFormattingWhitespace` | 1.5          | 0.7         |

## Optimization

What the passes in [Optimization](../guides/optimization/) save on four icon sets and on the fixtures: 17 files from the tests, such as exports of Figma, Illustrator and Inkscape.

### Path data

Over the 35,737 `d` attributes of the fixtures and icon sets, 7.47 million characters as written, `stringifyPath` writes 9.17 million and `minifyPath` 7.02 million, 6.0% less than as written, since most icons were already minified by SVGO. After `roundPath` to 3 places they are 6.74 million, and to 2 places 5.75 million, 23% less.

### Documents

Sizes are measured against the files as written, in bytes, as `bun run optimize:compare` measures them.

- Parsing and writing back alone makes the fixtures 13.2% shorter and Tabler Icons 4.1%, whose start tags put each attribute on its own line: `stringify` writes whitespace inside tags as single spaces. The numbers below include this.
- `roundAllPaths`, which writes each rounded path with `minifyPath`, makes Payment Icons 47.6% shorter, the fixtures 17.0%, Tabler Icons 9.1%, Simple Icons 4.4% and Bootstrap Icons 3.4%. Payment Icons are drawings some 780 units wide with up to 15 places. Rounding itself counts only there, on the fixtures and on Simple Icons, written with 4 places in a 24×24 `viewBox`; Bootstrap Icons and Tabler Icons already have the places it keeps.
- `simplifyAllPaths`, after `roundAllPaths` and with the other safe passes, adds 8.8 percentage points on Simple Icons, whose curves were exported as cubic ones, 8.1 on Payment Icons, 0.3 on the fixtures, 0.9 on Bootstrap Icons and 0.3 on Tabler Icons, most of which are strokes.
- `removeInvisibleElements` adds 8.7 percentage points on Tabler Icons, whose files each have an empty square of 24×24, 0.2 on the fixtures and 0.1 on Payment Icons. The other two sets have nothing invisible.
- `removeRedundantAttributes` adds 11.4 percentage points on the fixtures, most of which are Inkscape files with every initial value written in `style`, and 0.5 on Payment Icons. The other icon sets have nothing redundant.
- The other passes that draw the same, without these four and `removeFormattingWhitespace`, make Payment Icons 23.7% shorter, the fixtures 17.8%, Tabler Icons 9.1%, Bootstrap Icons 3.4% and Simple Icons 1.5%, mostly in path data, since the other icon sets are already minified.
- `removeFormattingWhitespace` adds 2.2 percentage points on the fixtures, 1.6 on Payment Icons, 2.5 on Tabler Icons and 0.9 on Bootstrap Icons, whose files are indented; Simple Icons are written on one line.
- The context passes save 2.4 percentage points on Payment Icons and nothing on the other icon sets, which have no metadata, editor data or unused ids. The fixtures are 59.7% shorter after all passes, against 33.5% after the safe ones, mostly from the metadata and editor data of the Inkscape files.

### Compared with SVGO

`bun run optimize:compare` writes every corpus file as it is, after `optimizeDocument`, after the three context passes and `optimizeDocument`, and after SVGO 4.1.0 with its default preset:

| Corpus (files)         | As written | `optimizeDocument` | with context passes | SVGO 4, default preset |
| ---------------------- | ---------- | ------------------ | ------------------- | ---------------------- |
| Fixtures (17)          | 59.6 kB    | −33.5%             | −59.7%              | −59.3%                 |
| Simple Icons (3466)    | 4993 kB    | −13.2%             | −13.2%              | −10.3%                 |
| Bootstrap Icons (2078) | 1245 kB    | −5.2%              | −5.2%               | −0.9%                  |
| Tabler Icons (6238)    | 3649 kB    | −20.6%             | −20.6%              | −17.6%                 |
| Payment Icons (66)     | 684 kB     | −59.3%             | −61.7%              | −53.6%                 |

Gzipped, svg-model saves 16.2%, 11.2%, 2.8%, 11.3% and 56.5%, all passes 48.3% of the fixtures and 58.9% of Payment Icons, and SVGO 54.2%, 9.7%, 1.3%, 5.9% and 50.3%. On the icon sets, svg-model is ahead, through path data and, on Tabler Icons, by removing the empty square, which SVGO keeps. On the fixtures, all passes write as few bytes as SVGO, and SVGO is ahead gzipped, partly through what svg-model defers ([Deferred](https://github.com/hexlabelposition/svg-model/blob/main/ARCHITECTURE.md#deferred-passes)): it removes the XML declaration, shortens ids, converts shapes to paths and merges paths. Some of its default passes are context passes that its preset runs anyway: it removes `role="img"` from every Simple Icons file. On Bootstrap Icons, whose numbers already have few places, `minifyPath` writes fewer bytes than SVGO, and the result is now smaller gzipped too.
