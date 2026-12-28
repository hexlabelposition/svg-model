// Measures the bundle size of every export of the built package
// (docs/TOOLING.md#tools, A28): `bun build --minify` of an entry that
// re-exports one name from `dist/index.js`, and that bundle gzipped at level 6.
//
// With `--compare <version>`, also measures that version from npm and prints
// the change for each export, so release notes can give the sizes of new
// exports and say whether a bundle of `parse` alone changes.
//
// With `--update`, writes the sizes to the table in
// website/src/content/docs/benchmarks.md instead of printing them, and fails when
// the table lacks an export or has one that is gone: its rows are grouped by
// hand, so they are added and removed by hand.
//
// With `--check`, measures only the exports in `limits` and fails when one is
// over its limit, as CI does.

import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("../../", import.meta.url));
const packageName = "svg-model";
const benchmarks = "website/src/content/docs/benchmarks.md";

/**
 * The largest minified size of a bundle, in bytes, checked with `--check`.
 *
 * `isText` is one comparison, so its bundle has room for nothing else: code
 * that bundlers keep in every bundle, such as a call at the top level of a
 * module, puts it over the limit. `parse` is what most users import; raise
 * its limit when it grows for a reason.
 */
const limits: Readonly<Record<string, number>> = {
  isText: 80,
  parse: 15_600,
};

/**
 * The minified and gzipped size of a bundle, in bytes.
 */
interface Size {
  minified: number;
  gzipped: number;
}

/**
 * Formats a size in bytes as kB of 1000 bytes with one decimal, rounded half
 * up (docs/TOOLING.md#tools).
 *
 * @example
 * ```ts
 * kB(550); // "0.6"
 * kB(14_390); // "14.4"
 * ```
 */
function kB(bytes: number): string {
  return (Math.round(bytes / 100) / 10).toFixed(1);
}

/**
 * Formats a change in bytes with its sign, or `=` for none.
 *
 * @example
 * ```ts
 * change(0); // "="
 * change(-12); // "-12 B"
 * change(340); // "+340 B"
 * ```
 */
function change(bytes: number): string {
  if (bytes === 0) return "=";
  return `${bytes > 0 ? "+" : ""}${String(bytes)} B`;
}

/**
 * Lists the runtime exports of a built entry file, in alphabetical order.
 */
async function listExports(entry: string): Promise<string[]> {
  const module = (await import(pathToFileURL(entry).href)) as object;
  return Object.keys(module).sort();
}

/**
 * Measures the bundles of exports of a built entry file.
 *
 * @param entry - The absolute path of the package's `dist/index.js`.
 * @param work - A directory for the generated entries and bundles.
 * @param names - The exports to measure, all of them by default.
 * @returns The size of each export, by name, in the order of `names`.
 */
async function measure(
  entry: string,
  work: string,
  names?: readonly string[],
): Promise<Map<string, Size>> {
  const sizes = new Map<string, Size>();
  for (const name of names ?? (await listExports(entry))) {
    const input = join(work, `${name}.js`);
    const output = join(work, `${name}.min.js`);
    await writeFile(
      input,
      `export { ${name} } from ${JSON.stringify(entry)};\n`,
    );
    execFileSync("bun", ["build", input, "--minify", "--outfile", output], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    const code = await readFile(output);
    sizes.set(name, {
      minified: code.length,
      gzipped: gzipSync(code, { level: 6 }).length,
    });
  }
  return sizes;
}

/**
 * Downloads a published version of the package with `npm pack` and unpacks
 * it into a directory of its own.
 *
 * @param version - The version to download, such as `0.8.0`.
 * @param work - An empty directory to unpack the package into.
 * @returns The absolute path of that version's `dist/index.js`.
 */
function download(version: string, work: string): string {
  const tarball = execFileSync(
    "npm",
    ["pack", `${packageName}@${version}`, "--silent", "--ignore-scripts"],
    { cwd: work, encoding: "utf8" },
  ).trim();
  execFileSync("tar", ["-xzf", tarball], { cwd: work });
  return join(work, "package/dist/index.js");
}

/**
 * Prints the measured exports with their limits.
 *
 * @returns Whether every size is within its limit.
 */
function checkLimits(sizes: ReadonlyMap<string, Size>): boolean {
  let within = true;
  for (const [name, { minified }] of sizes) {
    const limit = limits[name] ?? 0;
    const over = minified > limit;
    if (over) within = false;
    console.log(
      `${over ? "OVER" : "ok"}  ${name}: ${String(minified)} of ${String(limit)} B minified`,
    );
  }
  if (!within) {
    console.log(
      "\nCode that has no use in the bundle is usually a call at the top level of a module (docs/TOOLING.md#tools).",
    );
  }
  return within;
}

/**
 * Writes sizes to the rows of the table under "Bundle sizes" in
 * website/src/content/docs/benchmarks.md, and prints what changed.
 *
 * @returns Whether the table has a row for every export and no others.
 */
async function updateTable(sizes: ReadonlyMap<string, Size>): Promise<boolean> {
  const path = join(root, benchmarks);
  const text = await readFile(path, "utf8");
  const start = text.indexOf("\n## Bundle sizes\n");
  if (start === -1) {
    throw new Error(`${benchmarks} has no "Bundle sizes" section`);
  }
  const next = text.indexOf("\n## ", start + 1);
  const end = next === -1 ? text.length : next;

  const listed = new Set<string>();
  const gone: string[] = [];
  let changed = 0;
  const section = text
    .slice(start, end)
    .replace(
      /^\| `(\w+)`( *) \| ([\d.]+)( *) \| ([\d.]+)( *) \|$/gm,
      (
        row: string,
        name: string,
        space: string,
        minified: string,
        minifiedSpace: string,
        gzipped: string,
        gzippedSpace: string,
      ) => {
        listed.add(name);
        const size = sizes.get(name);
        if (size === undefined) {
          gone.push(name);
          return row;
        }
        const after = [kB(size.minified), kB(size.gzipped)] as const;
        if (after[0] === minified && after[1] === gzipped) return row;
        changed++;
        console.log(
          `${name}: ${minified} → ${after[0]} kB, gzipped ${gzipped} → ${after[1]} kB`,
        );
        // The cells keep their width, so the table stays formatted.
        const cells = [
          after[0].padEnd(minified.length + minifiedSpace.length),
          after[1].padEnd(gzipped.length + gzippedSpace.length),
        ];
        return `| \`${name}\`${space} | ${cells.join(" | ")} |`;
      },
    );
  if (changed > 0) {
    await writeFile(path, text.slice(0, start) + section + text.slice(end));
  }
  console.log(`${benchmarks}: ${String(changed)} rows updated`);

  const missing = [...sizes].filter(([name]) => !listed.has(name));
  if (missing.length > 0) {
    console.log("\nNot in the table, add to a group:");
    for (const [name, size] of missing) {
      console.log(
        `| \`${name}\` | ${kB(size.minified)} | ${kB(size.gzipped)} |`,
      );
    }
  }
  if (gone.length > 0) {
    console.log(`\nNo longer exported, remove: ${gone.join(", ")}`);
  }
  return missing.length === 0 && gone.length === 0;
}

/**
 * Prints rows as a table with aligned columns, numbers right-aligned.
 */
function printTable(rows: string[][]): void {
  const widths = rows[0]?.map((_, column) =>
    Math.max(...rows.map((row) => row[column]?.length ?? 0)),
  );
  for (const row of rows) {
    const cells = row.map((cell, column) => {
      const width = widths?.[column] ?? 0;
      return column === 0 ? cell.padEnd(width) : cell.padStart(width);
    });
    console.log(cells.join("  ").trimEnd());
  }
}

const compareIndex = process.argv.indexOf("--compare");
const compareVersion =
  compareIndex === -1 ? undefined : process.argv[compareIndex + 1];
if (compareIndex !== -1 && compareVersion === undefined) {
  console.error(
    "Usage: bun run size [--check | --update | --compare <version>]",
  );
  process.exit(1);
}

const check = process.argv.includes("--check");
const update = process.argv.includes("--update");

const work = await mkdtemp(join(tmpdir(), "svg-model-size-"));
try {
  const current = await measure(
    join(root, "dist/index.js"),
    await mkdtemp(join(work, "current-")),
    check ? Object.keys(limits) : undefined,
  );

  if (check) {
    if (!checkLimits(current)) process.exitCode = 1;
  } else if (update) {
    if (!(await updateTable(current))) process.exitCode = 1;
  } else if (compareVersion === undefined) {
    printTable([
      ["export", "min kB", "gzip kB"],
      ...[...current].map(([name, size]) => [
        name,
        kB(size.minified),
        kB(size.gzipped),
      ]),
    ]);
  } else {
    const published = await mkdtemp(join(work, "published-"));
    const previous = await measure(
      download(compareVersion, published),
      await mkdtemp(join(work, "previous-")),
    );
    printTable([
      ["export", "min kB", "gzip kB", `gzip vs ${compareVersion}`],
      ...[...current].map(([name, size]) => {
        const before = previous.get(name);
        return [
          name,
          kB(size.minified),
          kB(size.gzipped),
          before === undefined ? "new" : change(size.gzipped - before.gzipped),
        ];
      }),
    ]);
    const removed = [...previous.keys()].filter((name) => !current.has(name));
    if (removed.length > 0) {
      console.log(`\nRemoved since ${compareVersion}: ${removed.join(", ")}`);
    }
    const parse = current.get("parse");
    const parseBefore = previous.get("parse");
    if (parse !== undefined && parseBefore !== undefined) {
      const delta = parse.minified - parseBefore.minified;
      console.log(
        delta === 0
          ? `\nA bundle of parse alone does not change since ${compareVersion}.`
          : `\nA bundle of parse alone changes by ${change(delta)} minified since ${compareVersion}.`,
      );
    }
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
