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
    }),
    { numRuns: 300 },
  );
});
