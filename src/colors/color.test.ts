import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { parseColor, stringifyColor, type SvgColor } from "./color";
import { namedColors, type SvgColorName } from "./named";

const rgb = (
  red: number,
  green: number,
  blue: number,
  alpha = 1,
): SvgColor => ({
  type: "rgb",
  red,
  green,
  blue,
  alpha,
});

const hsl = (
  hue: number,
  saturation: number,
  lightness: number,
  alpha = 1,
): SvgColor => ({ type: "hsl", hue, saturation, lightness, alpha });

describe("parseColor", () => {
  test("reads hex colors of 3, 4, 6 and 8 digits", () => {
    const red = { type: "hex", red: 255, green: 0, blue: 0 };
    expect(parseColor("#f00")).toEqual({ ...red, alpha: 1 });
    expect(parseColor("#FF0000")).toEqual({ ...red, alpha: 1 });
    expect(parseColor("#f008")).toEqual({ ...red, alpha: 0x88 / 255 });
    expect(parseColor("#ff000080")).toEqual({ ...red, alpha: 0x80 / 255 });
    expect(parseColor("#12345678")).toEqual({
      type: "hex",
      red: 0x12,
      green: 0x34,
      blue: 0x56,
      alpha: 0x78 / 255,
    });
  });

  test("rejects other hex lengths and digits", () => {
    for (const text of ["#", "#f", "#ff", "#fffff", "#fffffff", "#fffffffff"]) {
      expect(parseColor(text), text).toBeUndefined();
    }
    expect(parseColor("#ggg")).toBeUndefined();
    expect(parseColor("#f 00")).toBeUndefined();
    expect(parseColor("# f00")).toBeUndefined();
  });

  test("reads rgb() in the comma-separated syntax", () => {
    expect(parseColor("rgb(255, 0, 0)")).toEqual(rgb(255, 0, 0));
    expect(parseColor("rgb(255,0,0)")).toEqual(rgb(255, 0, 0));
    expect(parseColor("rgb( 100% , 50% , 0% )")).toEqual(rgb(255, 127.5, 0));
    expect(parseColor("rgba(255, 0, 0, 0.5)")).toEqual(rgb(255, 0, 0, 0.5));
    expect(parseColor("rgb(255, 0, 0, 50%)")).toEqual(rgb(255, 0, 0, 0.5));
    expect(parseColor("rgba(255, 0, 0)")).toEqual(rgb(255, 0, 0));
  });

  test("reads rgb() in the space-separated syntax", () => {
    expect(parseColor("rgb(255 0 0)")).toEqual(rgb(255, 0, 0));
    expect(parseColor("rgb(255 0 0 / 0.5)")).toEqual(rgb(255, 0, 0, 0.5));
    expect(parseColor("rgb(255 0 0/50%)")).toEqual(rgb(255, 0, 0, 0.5));
    expect(parseColor("rgb(100% 0 0)")).toEqual(rgb(255, 0, 0));
    expect(parseColor("rgba( 1.5 2e1 3 )")).toEqual(rgb(1.5, 20, 3));
  });

  test("keeps rgb() values outside the range", () => {
    expect(parseColor("rgb(300, -10, 0, 2)")).toEqual(rgb(300, -10, 0, 2));
  });

  test("reads hsl() with the hue in degrees", () => {
    expect(parseColor("hsl(120, 100%, 25%)")).toEqual(hsl(120, 100, 25));
    expect(parseColor("hsla(120, 100%, 25%, 0.5)")).toEqual(
      hsl(120, 100, 25, 0.5),
    );
    expect(parseColor("hsl(120 100% 25%)")).toEqual(hsl(120, 100, 25));
    expect(parseColor("hsl(120 100 25 / 50%)")).toEqual(hsl(120, 100, 25, 0.5));
    expect(parseColor("hsl(120deg, 100%, 25%)")).toEqual(hsl(120, 100, 25));
    expect(parseColor("hsl(0.5turn 100% 25%)")).toEqual(hsl(180, 100, 25));
    expect(parseColor("hsl(200grad 100% 25%)")).toEqual(hsl(180, 100, 25));
    expect(parseColor("hsl(400 50% 50%)")).toEqual(hsl(400, 50, 50));

    const radians = parseColor("hsl(3.141592653589793rad 100% 25%)");
    expect(radians).toMatchObject({ type: "hsl", saturation: 100 });
    expect(radians?.type === "hsl" && radians.hue).toBeCloseTo(180);
  });

  test("reads hwb()", () => {
    const color = {
      type: "hwb",
      hue: 180,
      whiteness: 20,
      blackness: 30.5,
      alpha: 1,
    };
    expect(parseColor("hwb(180 20% 30.5%)")).toEqual(color);
    expect(parseColor("hwb(0.5turn 20 30.5 / 50%)")).toEqual({
      ...color,
      alpha: 0.5,
    });
  });

  test("reads lab() with percentages as numbers", () => {
    const color = { type: "lab", lightness: 50, a: 62.5, b: -125, alpha: 1 };
    expect(parseColor("lab(50 62.5 -125)")).toEqual(color);
    expect(parseColor("lab(50% 50% -100%)")).toEqual(color);
    expect(parseColor("LAB( 50% 62.5 -125/0.5 )")).toEqual({
      ...color,
      alpha: 0.5,
    });
    expect(parseColor("lab(150 200 0)")).toEqual({
      type: "lab",
      lightness: 150,
      a: 200,
      b: 0,
      alpha: 1,
    });
  });

  test("reads oklch() with percentages as numbers", () => {
    const color = {
      type: "oklch",
      lightness: 0.5,
      chroma: 0.2,
      hue: 90,
      alpha: 1,
    };
    expect(parseColor("oklch(0.5 0.2 90)")).toEqual(color);
    expect(parseColor("oklch(50% 50% 0.25turn)")).toEqual(color);
    expect(parseColor("oklch(50% 0.2 90deg / 50%)")).toEqual({
      ...color,
      alpha: 0.5,
    });
  });

  test("reads lch() and oklab() with percentages as numbers", () => {
    const lch = { type: "lch", lightness: 50, chroma: 75, hue: 90, alpha: 1 };
    expect(parseColor("lch(50 75 90)")).toEqual(lch);
    expect(parseColor("lch(50% 50% 0.25turn)")).toEqual(lch);
    const oklab = {
      type: "oklab",
      lightness: 0.5,
      a: 0.2,
      b: -0.4,
      alpha: 0.5,
    };
    expect(parseColor("oklab(0.5 0.2 -0.4 / 0.5)")).toEqual(oklab);
    expect(parseColor("oklab(50% 50% -100% / 50%)")).toEqual(oklab);
  });

  test("reads none as 0 in the space-separated syntax", () => {
    expect(parseColor("rgb(none 10 None)")).toEqual(rgb(0, 10, 0));
    expect(parseColor("hsl(none 50% none / none)")).toEqual(hsl(0, 50, 0, 0));
    for (const [text, zero] of [
      ["hwb(none none 10%)", "hwb(0 0% 10%)"],
      ["lab(50% none none)", "lab(50% 0 0)"],
      ["lch(50% none none)", "lch(50% 0 0)"],
      ["oklab(none 0.1 none)", "oklab(0 0.1 0)"],
      ["oklch(0.5 0 none / none)", "oklch(0.5 0 0 / 0)"],
    ] as const) {
      expect(parseColor(text), text).toEqual(parseColor(zero));
      expect(parseColor(text), text).toBeDefined();
    }
  });

  test("reads function names case-insensitively", () => {
    expect(parseColor("RGB(255, 0, 0)")).toEqual(rgb(255, 0, 0));
    expect(parseColor("HsLa(120DEG, 100%, 25%)")).toEqual(hsl(120, 100, 25));
  });

  test("rejects malformed color functions", () => {
    for (const text of [
      "rgb()",
      "rgb(255)",
      "rgb(255, 0)",
      "rgb(255, 0, 0, 0, 0)",
      "rgb(255 0 0 0)",
      "rgb(255 0)",
      "rgb(255, 0%, 0)",
      "rgb(255 0, 0)",
      "rgb(255, 0, 0 / 0.5)",
      "rgb(255 0 0 /)",
      "rgb(255 0 0 / 0.5 / 1)",
      "rgb(255 0 0 / 0.5 1)",
      "rgb(255,, 0)",
      "rgb(255, 0, 0,)",
      "rgb (255, 0, 0)",
      "rgb(255, 0, 0",
      "rgb(255px, 0, 0)",
      "rgb(calc(255) 0 0)",
      "hsl(120, 100, 25)",
      "hsl(120%, 100%, 25%)",
      "hsl(120px 100% 25%)",
      "hsl(120 100% 25)extra",
      "hwb(120, 0%, 0%)",
      "hwb(120% 0% 0%)",
      "hwb(120 0% 0% 0.5)",
      "hwb(120 0deg 0%)",
      "hwba(120 0% 0%)",
      "lab(50, 40, 59)",
      "lab(50 40)",
      "lab(50deg 40 59)",
      "lab(none, 0, 0)",
      "rgb(none, 0, 0)",
      "rgb(255, 0, 0, none)",
      "lch(50 40 59%)",
      "lch(50, 40, 59)",
      "oklab(0.5 0.1 20deg)",
      "oklch(0.5, 0.1, 120)",
      "oklch(0.5 0.1 50%)",
      "oklch(0.5 0.1 120 / )",
      "oklch(from red l c h)",
      "color(srgb 1 0 0)",
    ]) {
      expect(parseColor(text), text).toBeUndefined();
    }
  });

  test("reads every named color case-insensitively", () => {
    for (const name of Object.keys(namedColors)) {
      expect(parseColor(name)).toEqual({ type: "named", name });
      expect(parseColor(name.toUpperCase())).toEqual({ type: "named", name });
    }
    expect(parseColor("transparent")).toEqual({
      type: "named",
      name: "transparent",
    });
  });

  test("reads currentColor case-insensitively", () => {
    expect(parseColor("currentColor")).toEqual({ type: "currentColor" });
    expect(parseColor("currentcolor")).toEqual({ type: "currentColor" });
    expect(parseColor("CURRENTCOLOR")).toEqual({ type: "currentColor" });
  });

  test("compares keywords by ASCII case only", () => {
    // U+212A KELVIN SIGN lowercases to "k" in JavaScript, not in CSS.
    expect(parseColor("blacK")).toBeUndefined();
  });

  test("ignores SVG whitespace around the color", () => {
    expect(parseColor(" \t\n\f\r#f00 \r\n")).toMatchObject({ type: "hex" });
    expect(parseColor(" red ")).toEqual({ type: "named", name: "red" });
  });

  test("rejects paint values and other text", () => {
    for (const text of [
      "",
      " ",
      "none",
      "url(#g)",
      "url(#g) red",
      "red blue",
      "inherit",
      "Canvas",
      "#f00 icc-color(x, 1)",
      "constructor",
      "__proto__",
    ]) {
      expect(parseColor(text), text).toBeUndefined();
    }
  });
});

describe("stringifyColor", () => {
  test("writes hex colors lowercase and as short as possible", () => {
    const hex = (red: number, green: number, blue: number, alpha = 1) =>
      stringifyColor({ type: "hex", red, green, blue, alpha });
    expect(hex(255, 0, 0)).toBe("#f00");
    expect(hex(0x12, 0x34, 0x56)).toBe("#123456");
    expect(hex(255, 0, 0, 0x88 / 255)).toBe("#f008");
    expect(hex(255, 0, 0, 0.5)).toBe("#ff000080");
    expect(hex(255, 0, 0, 0)).toBe("#f000");
    expect(hex(0xab, 0xcd, 0xef)).toBe("#abcdef");
  });

  test("writes rgb() and hsl() comma-separated", () => {
    expect(stringifyColor(rgb(255, 127.5, 0))).toBe("rgb(255, 127.5, 0)");
    expect(stringifyColor(rgb(255, 0, 0, 0.5))).toBe("rgba(255, 0, 0, 0.5)");
    expect(stringifyColor(hsl(120, 100, 25))).toBe("hsl(120, 100%, 25%)");
    expect(stringifyColor(hsl(120, 100, 25, 0.5))).toBe(
      "hsla(120, 100%, 25%, 0.5)",
    );
  });

  test("writes the newer functions space-separated", () => {
    for (const text of [
      "hwb(120 20% 30%)",
      "hwb(120 20% 30% / 0.5)",
      "lab(50% 40 -20.5)",
      "lab(50% 40 -20.5 / 0.5)",
      "lch(50% 40 120)",
      "lch(50% 40 120 / 0.5)",
      "oklab(0.7 0.1 -0.05)",
      "oklab(0.7 0.1 -0.05 / 0.5)",
      "oklch(0.7 0.1 150)",
      "oklch(0.7 0.1 150 / 0)",
    ]) {
      const color = parseColor(text);
      expect(color && stringifyColor(color)).toBe(text);
    }
  });

  test("writes named colors and currentColor", () => {
    expect(stringifyColor({ type: "named", name: "rebeccapurple" })).toBe(
      "rebeccapurple",
    );
    expect(stringifyColor({ type: "currentColor" })).toBe("currentColor");
  });

  test("throws for values that would not read back", () => {
    for (const color of [
      { type: "hex", red: 256, green: 0, blue: 0, alpha: 1 },
      { type: "hex", red: -1, green: 0, blue: 0, alpha: 1 },
      { type: "hex", red: 1.5, green: 0, blue: 0, alpha: 1 },
      { type: "hex", red: 0, green: 0, blue: 0, alpha: 2 },
      { type: "hex", red: 0, green: 0, blue: 0, alpha: Number.NaN },
      rgb(Number.NaN, 0, 0),
      rgb(0, Number.POSITIVE_INFINITY, 0),
      rgb(0, 0, 0, Number.NaN),
      hsl(Number.NaN, 0, 0),
      { type: "hwb", hue: 0, whiteness: Number.NaN, blackness: 0, alpha: 1 },
      { type: "lab", lightness: 0, a: Number.NaN, b: 0, alpha: 1 },
      { type: "oklch", lightness: 0, chroma: 0, hue: 0, alpha: Number.NaN },
      { type: "named", name: "Red" as SvgColorName },
      { type: "named", name: "constructor" as SvgColorName },
    ] satisfies SvgColor[]) {
      expect(() => stringifyColor(color), JSON.stringify(color)).toThrow(
        TypeError,
      );
    }
  });
});

describe("parseColor and stringifyColor", () => {
  const byte = fc.integer({ min: 0, max: 255 });
  const finite = fc.double({ noNaN: true, noDefaultInfinity: true });

  test("hex colors read back with their bytes", async () => {
    await fc.assert(
      fc.property(byte, byte, byte, byte, (red, green, blue, alpha) => {
        const color: SvgColor = {
          type: "hex",
          red,
          green,
          blue,
          alpha: alpha / 255,
        };
        expect(parseColor(stringifyColor(color))).toEqual(color);
      }),
    );
  });

  test("color functions read back exactly", async () => {
    await fc.assert(
      fc.property(finite, finite, finite, finite, (a, b, c, alpha) => {
        // -0 is written as 0, so it reads back as 0.
        const [x, y, z, w] = [a, b, c, alpha].map((n) => n + 0) as [
          number,
          number,
          number,
          number,
        ];
        expect(parseColor(stringifyColor(rgb(x, y, z, w)))).toEqual(
          rgb(x, y, z, w),
        );
        expect(parseColor(stringifyColor(hsl(x, y, z, w)))).toEqual(
          hsl(x, y, z, w),
        );
        for (const color of [
          { type: "hwb", hue: x, whiteness: y, blackness: z, alpha: w },
          { type: "lab", lightness: x, a: y, b: z, alpha: w },
          { type: "lch", lightness: x, chroma: y, hue: z, alpha: w },
          { type: "oklab", lightness: x, a: y, b: z, alpha: w },
          { type: "oklch", lightness: x, chroma: y, hue: z, alpha: w },
        ] satisfies SvgColor[]) {
          expect(parseColor(stringifyColor(color))).toEqual(color);
        }
      }),
    );
  });

  test("formatting is stable", () => {
    const reformat = (text: string): string => {
      const color = parseColor(text);
      if (color === undefined) throw new Error(`Not a color: ${text}`);
      return stringifyColor(color);
    };
    for (const text of [
      "#FF0000",
      "#ff000080",
      "rgb(100% 50% 0% / 25%)",
      "HSL(0.25turn 50 50)",
      "hwb(0.25turn 50 25)",
      "lab(50 40% 20%)",
      "lch(50 40% 0.25turn)",
      "oklab(50% 50% none)",
      "oklch(50% 50% 0.25turn)",
      "RebeccaPurple",
      "currentcolor",
    ]) {
      const once = reformat(text);
      expect(reformat(once), text).toBe(once);
    }
  });
});
