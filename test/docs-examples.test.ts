import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInThisContext } from "node:vm";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import * as som from "../src/index";

// The TypeScript examples in the README and on the documentation site compile,
// run, and give the values in their comments.
//
// The examples of a page are read as one module, since later ones use the
// variables of earlier ones. An example that needs something from outside of
// the page, such as the DOM, is marked as ```ts no-run and left out.
//
// A comment after an expression, on its line or right below it, is its value:
//
//   getNumber(rect, "opacity"); // 0.5
//   stringify(document);
//   // <svg/>
//   getNumber(rect, "width"); // undefined: "50%" is not a number

const root = fileURLToPath(new URL("..", import.meta.url));
const docs = "website/src/content/docs/";
const paths = [
  "README.md",
  ...readdirSync(root + docs, { encoding: "utf8", recursive: true })
    .filter((name) => /\.mdx?$/.test(name))
    .map((name) => docs + name.replaceAll("\\", "/"))
    .sort(),
];

/**
 * The examples of a page as a module, in which every line keeps its number.
 * The other lines are empty, and so are imports that repeat an earlier one.
 */
function readExamples(page: string): string {
  const imports = new Set<string>();
  let inExample = false;
  return page
    .split("\n")
    .map((line) => {
      if (line.startsWith("```")) {
        inExample =
          !inExample && /^```ts\b/.test(line) && !line.includes("no-run");
        return "";
      }
      if (!inExample) return "";
      if (line.startsWith("import ")) {
        if (imports.has(line)) return "";
        imports.add(line);
      }
      return line;
    })
    .join("\n");
}

const sources = new Map<string, string>();
for (const path of paths) {
  const source = readExamples(readFileSync(root + path, "utf8"));
  if (source.trim() !== "") sources.set(path, source);
}

/**
 * Compiles the examples against the sources of the library, with the options
 * of its own code, and lists the errors as `file:line: message`.
 */
function findTypeErrors(): string[] {
  const options: ts.CompilerOptions = {
    strict: true,
    exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true,
    target: ts.ScriptTarget.ES2022,
    lib: ["lib.es2022.d.ts"],
    module: ts.ModuleKind.Preserve,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: ["node"],
    paths: { "svg-model": [`${root}src/index.ts`] },
    skipLibCheck: true,
    noEmit: true,
  };
  const files = new Map(
    [...sources].map(([path, source]) => [`${root}${path}.ts`, source]),
  );
  const disk = ts.createCompilerHost(options);
  const host: ts.CompilerHost = {
    ...disk,
    fileExists: (name) => files.has(name) || disk.fileExists(name),
    readFile: (name) => files.get(name) ?? disk.readFile(name),
    getSourceFile: (name, languageVersion, ...rest) => {
      const source = files.get(name);
      return source === undefined
        ? disk.getSourceFile(name, languageVersion, ...rest)
        : ts.createSourceFile(name, source, languageVersion);
    },
  };

  const program = ts.createProgram([...files.keys()], options, host);
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    const { file, start = 0 } = diagnostic;
    const message = ts.flattenDiagnosticMessageText(
      diagnostic.messageText,
      "\n",
    );
    if (file === undefined) return message;
    const { line } = file.getLineAndCharacterOfPosition(start);
    const path = file.fileName.slice(root.length).replace(/\.ts$/, "");
    return `${path}:${String(line + 1)}: ${message}`;
  });
}

/**
 * The comment that tells the value of a statement: the one on its last line,
 * or else the lines of comments right below it.
 */
function findComment(
  file: ts.SourceFile,
  statement: ts.Statement,
): string | undefined {
  const { text } = file;
  const lineOf = (position: number): number =>
    file.getLineAndCharacterOfPosition(position).line;
  const read = ({ pos, end }: ts.CommentRange): string =>
    text.slice(pos, end).replace(/^\/\/ ?/, "");

  const [trailing] = ts.getTrailingCommentRanges(text, statement.end) ?? [];
  if (trailing !== undefined) return read(trailing);

  const lines: string[] = [];
  let line = lineOf(statement.end);
  for (const range of ts.getLeadingCommentRanges(text, statement.end) ?? []) {
    if (lineOf(range.pos) !== ++line) break;
    lines.push(read(range));
  }
  return lines.length === 0 ? undefined : lines.join("\n");
}

/** Reads a comment such as `{ x: 1 }` or `false: only an attribute`. */
function readValue(comment: string): unknown {
  const [, simple] = /^(\w+|-?[\d.]+|"(?:[^"\\]|\\.)*"): /.exec(comment) ?? [];
  try {
    return runInThisContext(`(${simple ?? comment})`);
  } catch {
    // Not a literal, so a string without quotes, such as the SVG written.
    return comment;
  }
}

interface Result {
  line: number;
  value: unknown;
}

/** Runs the examples of a page: the values they give, and those they tell. */
function run(source: string): { actual: Result[]; expected: Result[] } {
  const file = ts.createSourceFile("page.ts", source, ts.ScriptTarget.ES2022);
  const actual: Result[] = [];
  const expected: Result[] = [];

  let code = "";
  for (const statement of file.statements) {
    const text = statement.getText(file);
    if (ts.isImportDeclaration(statement)) {
      // `import * as som` is the parameter, and names are taken from it.
      const names = statement.importClause?.namedBindings;
      if (names !== undefined && ts.isNamedImports(names)) {
        code += `const ${names.getText(file)} = som;\n`;
      }
      continue;
    }
    const comment = ts.isExpressionStatement(statement)
      ? findComment(file, statement)
      : undefined;
    if (comment === undefined || !ts.isExpressionStatement(statement)) {
      code += `${text}\n`;
      continue;
    }
    const line =
      file.getLineAndCharacterOfPosition(statement.getStart(file)).line + 1;
    expected.push({ line, value: readValue(comment) });
    code += `tell(${String(line)}, ${statement.expression.getText(file)});\n`;
  }

  const { outputText } = ts.transpileModule(
    `(som, tell, console) => {\n${code}}`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  );
  const examples = runInThisContext(outputText) as (
    library: typeof som,
    tell: (line: number, value: unknown) => void,
    console: { log: () => void },
  ) => void;
  examples(
    som,
    // Copied, as later examples may change the value.
    (line, value) => actual.push({ line, value: structuredClone(value) }),
    { log: () => undefined },
  );
  return { actual, expected };
}

const typeErrors = findTypeErrors();

test("the examples in the documentation compile", () => {
  expect(typeErrors).toEqual([]);
});

describe("the examples give the values in their comments", () => {
  test.each([...sources])("%s", (_, source) => {
    const { actual, expected } = run(source);
    expect(actual).toStrictEqual(expected);
  });
});
