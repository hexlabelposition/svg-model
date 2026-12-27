import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  parse,
  parseLenient,
  stringify,
  SvgParseError,
  type SvgParseErrorCode,
  type SvgRepair,
} from "../src";

// The deepest nesting parse() allows
// (docs/ARCHITECTURE.md#parsing-and-serialization).
const MAX_DEPTH = 1024;

/** Parses leniently and writes the result back. */
function repair(input: string): string {
  return stringify(parseLenient(input));
}

function expectError(input: string, code: SvgParseErrorCode): void {
  let error: unknown;
  try {
    parseLenient(input);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(SvgParseError);
  expect((error as SvgParseError).code).toBe(code);
}

/** Returns what parseLenient() repairs. */
function repairsOf(input: string): SvgRepair[] {
  const repairs: SvgRepair[] = [];
  parseLenient(input, { onRepair: (repair) => repairs.push(repair) });
  return repairs;
}

/**
 * Checks that repairs are reported exactly for what parse() rejects, in order.
 */
function expectReported(input: string): void {
  let isWellFormed = true;
  try {
    parse(input);
  } catch {
    isWellFormed = false;
  }
  const repairs = repairsOf(input);
  expect(repairs.length === 0, JSON.stringify(repairs)).toBe(isWellFormed);
  const offsets = repairs.map(({ offset }) => offset);
  expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
  for (const { line, column, offset } of repairs) {
    const before = input.slice(0, offset).split(/\r\n|\r|\n/);
    expect(offset).toBeLessThan(input.length);
    // An offset between "\r" and "\n" belongs to the line before the break.
    if (input[offset] === "\n" && input[offset - 1] === "\r") continue;
    expect([line, column]).toEqual([
      before.length,
      (before.at(-1)?.length ?? 0) + 1,
    ]);
  }
}

/**
 * Checks the guarantee of parseLenient(): the tree is written by stringify()
 * and read back unchanged by the strict parse().
 */
function expectRepaired(input: string): void {
  let document;
  try {
    document = parseLenient(input);
  } catch (error) {
    // Only these errors are left, and none of them is a syntax error.
    expect(error).toBeInstanceOf(SvgParseError);
    expect([
      "MISSING_ROOT",
      "MAX_DEPTH_EXCEEDED",
      "UNDEFINED_ENTITY",
      "EXTERNAL_ENTITY",
      "UNSUPPORTED_ENTITY",
    ]).toContain((error as SvgParseError).code);
    return;
  }
  const output = stringify(document);
  expectReported(input);
  expect(parse(output)).toEqual(document);
  // Repairing the output changes nothing.
  expect(parseLenient(output)).toEqual(document);
}

describe("parseLenient", () => {
  test("gives the same tree as parse() for well-formed input", () => {
    const input =
      '<?xml version="1.0"?>\n<!DOCTYPE svg [<!ENTITY e "x">]>\n' +
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><!--c-->' +
      '<use xlink:href="#a"/><text>&e;&amp;<![CDATA[<b>]]></text><?pi v?></svg>\n';
    expect(parseLenient(input)).toEqual(parse(input));
  });

  test("declares undeclared prefixes on the root", () => {
    expect(repair('<svg><use xlink:href="#a"/></svg>')).toBe(
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"/></svg>',
    );
    expect(repair("<svg:svg><svg:g/></svg:svg>")).toBe(
      '<svg:svg xmlns:svg="http://www.w3.org/2000/svg"><svg:g/></svg:svg>',
    );
    expect(repair('<svg><g sodipodi:x="1"/></svg>')).toBe(
      '<svg xmlns:sodipodi="urn:svg-model:undeclared:sodipodi"><g sodipodi:x="1"/></svg>',
    );
  });

  test("keeps a prefix declared further down", () => {
    const input = '<svg><g xmlns:a="urn:a" a:x="1"/></svg>';
    expect(repair(input)).toBe(input);
  });

  test("keeps unknown entities and bare ampersands as text", () => {
    expect(repair("<t>&nbsp;Tom & Jerry &copy &#65;</t>")).toBe(
      "<t>&amp;nbsp;Tom &amp; Jerry &amp;copy A</t>",
    );
    expect(repair('<t a="&nbsp;&"/>')).toBe('<t a="&amp;nbsp;&amp;"/>');
  });

  test("replaces references to characters not allowed in XML", () => {
    expect(repair("<t>&#0;&#xFFFE;</t>")).toBe("<t>\uFFFD\uFFFD</t>");
  });

  test("replaces characters not allowed in XML", () => {
    expect(repair("<t>a\u0000b\uD800c</t>")).toBe("<t>a\uFFFDb\uFFFDc</t>");
  });

  test("reads unquoted and missing attribute values", () => {
    expect(repair("<svg width=10 hidden fill = red></svg>")).toBe(
      '<svg width="10" hidden="" fill="red"/>',
    );
  });

  test("keeps the first of repeated attributes", () => {
    expect(repair('<svg fill="red" fill="blue"/>')).toBe('<svg fill="red"/>');
  });

  test("keeps the first of attributes in the same namespace", () => {
    expect(
      repair('<svg xmlns:a="urn:x" xmlns:b="urn:x" a:href="1" b:href="2"/>'),
    ).toBe('<svg xmlns:a="urn:x" xmlns:b="urn:x" a:href="1"/>');
  });

  test("drops attributes and declarations that parse() rejects", () => {
    expect(
      repair('<svg a:b:c="1" :d="2" xmlns:e="" xmlns:xmlns="urn:x" f="3"/>'),
    ).toBe('<svg f="3"/>');
  });

  test("allows '<' in attribute values", () => {
    expect(repair('<svg a="1 < 2"/>')).toBe('<svg a="1 &lt; 2"/>');
  });

  test("ends an unterminated attribute value at the next '>'", () => {
    expect(repair('<svg a="1><g/></svg>')).toBe('<svg a="1"><g/></svg>');
  });

  test("skips characters that start no attribute", () => {
    expect(repair('<svg "" = / a="1"/>')).toBe('<svg a="1"/>');
  });

  test("closes unclosed elements", () => {
    expect(repair("<svg><g><rect>")).toBe("<svg><g><rect/></g></svg>");
    expect(repair("<svg><g><rect></g></svg>")).toBe(
      "<svg><g><rect/></g></svg>",
    );
  });

  test("skips end tags that match no open element", () => {
    expect(repair("<svg></g></ ></svg>")).toBe("<svg/>");
  });

  test("keeps '<' that starts no markup as text", () => {
    expect(repair("<t>a < b <1</t>")).toBe("<t>a &lt; b &lt;1</t>");
  });

  test("repairs comments", () => {
    expect(repair("<svg><!-- a -- b ---></svg>")).toBe(
      "<svg><!-- a - - b - --></svg>",
    );
    expect(repair("<svg><!--><!---></svg>")).toBe("<svg><!----><!----></svg>");
    expect(repair("<svg><!-- open")).toBe("<svg><!-- open--></svg>");
  });

  test("turns an unterminated CDATA section into text", () => {
    expect(repair("<svg><![CDATA[a<b]")).toBe("<svg>a&lt;b]</svg>");
  });

  test("repairs processing instructions", () => {
    expect(repair('<svg><?pi"x"?><?a:b c?><?xml x?></svg>')).toBe(
      '<svg><?pi "x"?></svg>',
    );
    expect(repair("<svg><?pi v")).toBe("<svg><?pi v?></svg>");
  });

  test("drops other markup that starts with '<!'", () => {
    expect(repair("<svg><!ELEMENT x><g/></svg>")).toBe("<svg><g/></svg>");
  });

  test("drops text, CDATA and elements outside the root", () => {
    expect(repair("x <![CDATA[y]]> <svg/> z <g><h/></g> <!--c--> <?p?>")).toBe(
      " <svg/> <!--c--> <?p?>",
    );
  });

  test("reads the XML declaration after whitespace", () => {
    const document = parseLenient('\n<?xml version="1.0"?><svg/>');
    expect(document.declaration).toEqual({ version: "1.0" });
    expect(parse(stringify(document))).toEqual(document);
  });

  test("drops a malformed or misplaced XML declaration", () => {
    expect(repair('<?xml version="2"?><svg/><?xml version="1.0"?>')).toBe(
      "<svg/>",
    );
  });

  test("reads a doctype in any case", () => {
    expect(repair("<!doctype svg><svg/>")).toBe("<!DOCTYPE svg><svg/>");
  });

  test("drops a malformed or misplaced doctype with its entities", () => {
    expect(repair("<!DOCTYPE svg [%p;]><svg>&e;</svg>")).toBe(
      "<svg>&amp;e;</svg>",
    );
    expect(repair("<svg/><!DOCTYPE svg>")).toBe("<svg/>");
  });

  test("expands declared entities as parse() does", () => {
    expect(
      repair('<!DOCTYPE s [<!ENTITY e "a&#10;b">]><s t="&e;">&e;</s>'),
    ).toBe('<!DOCTYPE s [<!ENTITY e "a&#10;b">]><s t="a b">a\nb</s>');
  });

  test("keeps the security checks of parse()", () => {
    expectError(
      '<!DOCTYPE s [<!ENTITY e SYSTEM "x">]><s>&e;</s>',
      "EXTERNAL_ENTITY",
    );
    expectError(
      '<!DOCTYPE s [<!ENTITY e "<a/>">]><s>&e;</s>',
      "UNSUPPORTED_ENTITY",
    );
    expectError("<a>".repeat(MAX_DEPTH + 1), "MAX_DEPTH_EXCEEDED");
  });

  test("throws without an element", () => {
    expectError("", "MISSING_ROOT");
    expectError("text <!--c--> < 1", "MISSING_ROOT");
  });

  test("rejects input that is not a string", () => {
    expect(() => parseLenient(1 as unknown as string)).toThrow(TypeError);
  });
});

describe("onRepair", () => {
  const xlink = 'xmlns:x="urn:x"';

  // Each repair as its code, offset and name.
  test.each<[string, string[]]>([
    ["<svg><g></svg>", ["UNCLOSED_ELEMENT 5 g"]],
    [
      "<a><b><c>",
      ["UNCLOSED_ELEMENT 0 a", "UNCLOSED_ELEMENT 3 b", "UNCLOSED_ELEMENT 6 c"],
    ],
    ["<a></b></ ></a>", ["UNMATCHED_END_TAG 3 b", "UNMATCHED_END_TAG 7"]],
    ['<a><b x:c="" x:d=""/><x:e/></a>', ["UNDECLARED_PREFIX 6 x"]],
    ["<x:a/>", ["UNDECLARED_PREFIX 1 x"]],
    ["<a>&nbsp;</a>", ["UNDEFINED_ENTITY 3 nbsp"]],
    ['<a b="&nbsp;"/>', ["UNDEFINED_ENTITY 6 nbsp"]],
    [
      "<a>a & b &copy &#0; &#x;</a>",
      [5, 9, 15, 20].map((at) => `INVALID_REFERENCE ${String(at)}`),
    ],
    ["<a>\u0000\uD800</a>", ["INVALID_CHARACTER 3", "INVALID_CHARACTER 4"]],
    [
      '<a b=1 c d="<" e="1"f="2"/>',
      [
        "INVALID_ATTRIBUTE 3 b",
        "INVALID_ATTRIBUTE 7 c",
        "INVALID_ATTRIBUTE 9 d",
        "INVALID_ATTRIBUTE 20 f",
      ],
    ],
    ['<a b="1><c/></a>', ["INVALID_ATTRIBUTE 3 b"]],
    ['<a "" b="1" / />', ["INVALID_ATTRIBUTE 3", "INVALID_ATTRIBUTE 12"]],
    [
      '<a b="1" b="2" :c="3" xmlns:d=""/>',
      [
        "DROPPED_ATTRIBUTE 9 b",
        "DROPPED_ATTRIBUTE 15 :c",
        "DROPPED_ATTRIBUTE 22 xmlns:d",
      ],
    ],
    [
      `<a ${xlink} xmlns:y="urn:x" x:b="" y:b=""/>`,
      ["DROPPED_ATTRIBUTE 42 y:b"],
    ],
    ["<a/><!-- b", ["UNTERMINATED_MARKUP 4"]],
    ["<a/><?b c", ["UNTERMINATED_MARKUP 4"]],
    ["<a><![CDATA[b", ["UNCLOSED_ELEMENT 0 a", "UNTERMINATED_MARKUP 3"]],
    [
      "<a><b c='1'",
      [
        "UNCLOSED_ELEMENT 0 a",
        "UNTERMINATED_MARKUP 3 b",
        "UNCLOSED_ELEMENT 3 b",
      ],
    ],
    ["<a></a", ["UNTERMINATED_MARKUP 3 a"]],
    [
      "<a><!-- b -- c --><!--> --></a>",
      ["INVALID_COMMENT 3", "INVALID_COMMENT 18"],
    ],
    ["<a>1 < 2 ]]> 3</a>", ["INVALID_TEXT 5", "INVALID_TEXT 9"]],
    ["<!doctype a><a/>", ["INVALID_MARKUP 0"]],
    [' <?xml version="1.0"?><a/>', ["INVALID_MARKUP 1"]],
    ["<a><?b'c'?></a d>", ["INVALID_MARKUP 3", "INVALID_MARKUP 11 a"]],
    [
      "<!DOCTYPE><a><?b:c?><!d></a>",
      ["DROPPED_MARKUP 0", "DROPPED_MARKUP 13", "DROPPED_MARKUP 20"],
    ],
    ['<?xml version="2"?><a/>', ["DROPPED_MARKUP 0"]],
    ["b<a/><![CDATA[c]]>", ["DROPPED_CONTENT 0", "DROPPED_CONTENT 5"]],
    // Nothing more about what is in a dropped element.
    [
      "<a/><b c=1 x:d><e>&f;</g></b><h/>",
      ["DROPPED_CONTENT 4 b", "DROPPED_CONTENT 29 h"],
    ],
  ])("reports the repairs of %j", (input, expected) => {
    expect(
      repairsOf(input).map(({ code, offset, name }) =>
        [code, offset, ...(name === undefined ? [] : [name])].join(" "),
      ),
    ).toEqual(expected);
    expectReported(input);
  });

  test("gives lines and columns as SvgParseError", () => {
    const input = "\uFEFF<svg>\r\n  <g>\n</svg>";
    expect(repairsOf(input)).toEqual([
      { code: "UNCLOSED_ELEMENT", name: "g", line: 2, column: 3, offset: 10 },
    ]);
  });

  test("is not called when parsing throws", () => {
    const input = '<!DOCTYPE s [<!ENTITY e SYSTEM "x">]><s><g>&f;&e;</s>';
    expect(() =>
      parseLenient(input, {
        onRepair: () => {
          throw new Error("called");
        },
      }),
    ).toThrow(SvgParseError);
  });
});

describe("parseLenient on any input", () => {
  // Markup pieces, so random strings form tags, references and comments often.
  const piece = fc.constantFrom(
    "<",
    ">",
    "</",
    "/>",
    "<!--",
    "-->",
    "--",
    "<![CDATA[",
    "]]>",
    "<?",
    "?>",
    "<!DOCTYPE ",
    "<?xml ",
    "&",
    ";",
    "&amp;",
    "&#",
    "&#x",
    "=",
    '"',
    "'",
    " ",
    "\n",
    "\r",
    "\t",
    ":",
    "xmlns",
    "xmlns:",
    "xlink:",
    "svg",
    "g",
    "a",
    "1",
    "[",
    "]",
    "\u0000",
    "\uD800",
    "é",
  );
  const markup = fc
    .array(piece, { maxLength: 40 })
    .map((pieces) => pieces.join(""));

  test("repairs random markup", async () => {
    await fc.assert(fc.property(markup, expectRepaired), { numRuns: 2000 });
  });

  test("repairs random strings", async () => {
    await fc.assert(fc.property(fc.string({ unit: "binary" }), expectRepaired));
  });
});

// parseLenient() on editor exports with parts cut out and random text put in:
// the result is written by stringify() and read back unchanged by parse().

const fixtures = fileURLToPath(new URL("fixtures/", import.meta.url));
const files = ["figma", "illustrator", "inkscape"].flatMap((corpus) =>
  readdirSync(join(fixtures, corpus))
    .filter((file) => file.endsWith(".svg"))
    .sort()
    .map((file) => readFileSync(join(fixtures, corpus, file), "utf8")),
);

const damaged = fc
  .tuple(
    fc.constantFrom(...files),
    fc.array(fc.tuple(fc.nat(), fc.nat({ max: 20 }), fc.string()), {
      minLength: 1,
      maxLength: 5,
    }),
  )
  .map(([file, edits]) => {
    let text = file;
    for (const [at, length, insert] of edits) {
      const index = at % (text.length + 1);
      text = text.slice(0, index) + insert + text.slice(index + length);
    }
    return text;
  });

test("repairs damaged editor files", async () => {
  expect(files.length).toBeGreaterThan(0);
  await fc.assert(
    fc.property(damaged, (input) => {
      let document;
      try {
        document = parseLenient(input);
      } catch (error) {
        expect(error).toBeInstanceOf(SvgParseError);
        expect(["MISSING_ROOT", "UNDEFINED_ENTITY"]).toContain(
          (error as SvgParseError).code,
        );
        return;
      }
      expect(parse(stringify(document))).toEqual(document);
      expectReported(input);
    }),
    { numRuns: 300 },
  );
});
