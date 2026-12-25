// Compares the size of svg-model's optimization passes with SVGO's default preset
// on the corpus (docs/OPTIMIZE.md): the files as they are, after the
// passes that draw the same, after all passes including the context ones,
// and after SVGO, in bytes and gzipped at level 6, as `bun run size` does.
//
// The package is imported by name, so it measures the built `dist/`.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import {
  applyTransforms,
  minifyColors,
  minifyPaths,
  minifyTransforms,
  parse,
  removeComments,
  removeFormattingWhitespace,
  removeInvisibleElements,
  removeEditorData,
  removeMetadata,
  removeRedundantAttributes,
  removeUnusedIds,
  removeUnusedNamespaces,
  roundPaths,
  simplifyPaths,
  stringify,
  type SvgDocument,
} from "svg-model";
import { optimize } from "svgo";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** The corpora of the corpus test, by name, and their directories. */
const corpora: [string, string[]][] = [
  [
    "Fixtures",
    ["figma", "illustrator", "inkscape", "svgo"].map((name) =>
      join("test/fixtures", name),
    ),
  ],
  ["Simple Icons", ["node_modules/simple-icons/icons"]],
  ["Bootstrap Icons", ["node_modules/bootstrap-icons/icons"]],
  [
    "Tabler Icons",
    [
      "node_modules/@tabler/icons/icons/outline",
      "node_modules/@tabler/icons/icons/filled",
    ],
  ],
  // As exported from the editors, without the minified copies in `min/`.
  [
    "Payment Icons",
    ["flat", "mono", "outline", "single"].map((name) =>
      join("node_modules/payment-icons/svg", name),
    ),
  ],
];

/** The passes that draw the same picture. */
function optimizeSafe(document: SvgDocument): void {
  removeComments(document);
  removeInvisibleElements(document);
  removeRedundantAttributes(document);
  minifyColors(document);
  applyTransforms(document);
  roundPaths(document);
  simplifyPaths(document);
  minifyPaths(document);
  minifyTransforms(document);
  removeUnusedNamespaces(document);
  removeFormattingWhitespace(document);
}

/** The safe passes and the context passes. */
function optimizeAll(document: SvgDocument): void {
  removeMetadata(document);
  removeEditorData(document);
  removeUnusedIds(document);
  optimizeSafe(document);
}

/** Sizes of one way to write the corpus, in bytes. */
interface Total {
  bytes: number;
  gzipped: number;
}

const add = (total: Total, text: string): void => {
  total.bytes += Buffer.byteLength(text);
  total.gzipped += gzipSync(text, { level: 6 }).length;
};

const kB = (bytes: number): string => (bytes / 1000).toFixed(1);

const percent = (size: number, input: number): string =>
  `${(((size - input) / input) * 100).toFixed(1)}%`;

const rows: string[][] = [];
for (const [name, directories] of corpora) {
  const totals = {
    input: { bytes: 0, gzipped: 0 },
    safe: { bytes: 0, gzipped: 0 },
    all: { bytes: 0, gzipped: 0 },
    svgo: { bytes: 0, gzipped: 0 },
  };
  let files = 0;
  for (const directory of directories) {
    for (const file of readdirSync(join(root, directory)).sort()) {
      if (!file.endsWith(".svg")) continue;
      files++;
      const input = readFileSync(join(root, directory, file), "utf8");
      add(totals.input, input);
      const safe = parse(input);
      optimizeSafe(safe);
      add(totals.safe, stringify(safe));
      const all = parse(input);
      optimizeAll(all);
      add(totals.all, stringify(all));
      add(totals.svgo, optimize(input).data);
    }
  }
  const { input } = totals;
  for (const [label, total] of [
    ["svg-model, safe passes", totals.safe],
    ["svg-model, all passes", totals.all],
    ["SVGO 4, default preset", totals.svgo],
  ] as const) {
    rows.push([
      `${name} (${String(files)})`,
      label,
      `${kB(total.bytes)} (${percent(total.bytes, input.bytes)})`,
      `${kB(total.gzipped)} (${percent(total.gzipped, input.gzipped)})`,
    ]);
  }
  rows.splice(rows.length - 3, 0, [
    `${name} (${String(files)})`,
    "as written",
    kB(input.bytes),
    kB(input.gzipped),
  ]);
}

const header = ["Corpus (files)", "Output", "kB", "kB gzipped"];
const widths = header.map((title, column) =>
  Math.max(title.length, ...rows.map((row) => row[column]?.length ?? 0)),
);
const line = (cells: string[]): string =>
  `| ${cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join(" | ")} |`;
console.log(line(header));
console.log(line(widths.map((width) => "-".repeat(width))));
for (const row of rows) console.log(line(row));
