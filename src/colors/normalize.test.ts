import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { parseColor, stringifyColor, type SvgColor } from "./color";
import { namedColors, type SvgColorName } from "./named";
import { normalizeColor } from "./normalize";

/** Parses a color, or throws if the text is not one. */
function colorOf(text: string): SvgColor {
  const result = parseColor(text);
  if (result === undefined) throw new Error(`Not a color: ${text}`);
  return result;
}

/** Parses, normalizes and formats a color. */
const normalize = (text: string): string =>
  stringifyColor(normalizeColor(colorOf(text)));

interface Canvas {
  getContext(id: "2d"): {
    fillStyle: string;
    fillRect(x: number, y: number, width: number, height: number): void;
    getImageData(
      x: number,
      y: number,
      width: number,
      height: number,
    ): { data: Uint8ClampedArray };
  } | null;
}

// The browser tests compare with what the browser makes of a color. The
// global is typed here, because the library and its tests have no DOM types.
const { document } = globalThis as {
  document?: { createElement(name: "canvas"): Canvas };
};

/** Normalizes a color the way the browser does, through a canvas. */
function normalizeInBrowser(text: string): SvgColor {
  const context = document?.createElement("canvas").getContext("2d");
  if (context === undefined || context === null) throw new Error("No canvas");
  context.fillStyle = text;
  return normalizeColor(colorOf(context.fillStyle));
}

/** Draws colors on an sRGB canvas, one pixel each, and reads their bytes. */
function drawInBrowser(texts: readonly string[]): number[][] {
  const context = document?.createElement("canvas").getContext("2d");
  if (context === undefined || context === null) throw new Error("No canvas");
  return texts.map((text) => {
    // A color the browser does not read would leave the one before.
    context.fillStyle = "#010203";
    context.fillStyle = text;
    expect(context.fillStyle, text).not.toBe("#010203");
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  });
}

describe("normalizeColor", () => {
  test("gives every notation of a color the same form", () => {
    for (const text of [
      "#f00",
      "#FF0000",
      "#ff0000ff",
      "red",
      "RED",
      "rgb(255, 0, 0)",
      "rgb(100%, 0%, 0%)",
      "rgb(255 0 0 / 1)",
      "rgba(255, 0, 0, 100%)",
      "hsl(0, 100%, 50%)",
      "hsl(360 100 50)",
      "hsl(-1turn 100% 50%)",
      "hwb(0 0% 0%)",
      "lab(54.29 80.81 69.89)",
      "lch(54.29 106.84 40.86)",
      "oklab(0.628 0.2249 0.1258)",
      "oklch(0.628 0.2577 29.23)",
    ]) {
      expect(normalize(text), text).toBe("#f00");
    }
  });

  test("converts named colors to their values", () => {
    expect(normalize("rebeccapurple")).toBe("#639");
    expect(normalize("aliceblue")).toBe("#f0f8ff");
    expect(normalize("transparent")).toBe("#0000");
  });

  test("converts hsl() as CSS Color 4 does", () => {
    expect(normalize("hsl(120, 100%, 25%)")).toBe("#008000");
    expect(normalize("hsl(240, 100%, 50%)")).toBe("#00f");
    expect(normalize("hsl(0, 0%, 50%)")).toBe("#808080");
    expect(normalize("hsl(30, 100%, 50%, 0.5)")).toBe("#ff800080");
  });

  test("clamps values outside the range", () => {
    expect(normalize("rgb(300, -10, 0)")).toBe("#f00");
    expect(normalize("rgb(0 0 0 / 2)")).toBe("#000");
    expect(normalize("rgb(0 0 0 / -1)")).toBe("#0000");
    expect(normalize("hsl(0, 200%, 150%)")).toBe("#fff");
    expect(normalize("hsl(0, -50%, 50%)")).toBe("#808080");
  });

  test("converts hwb()", () => {
    expect(normalize("hwb(120 0% 50%)")).toBe("#008000");
    expect(normalize("hwb(120 50% 0% / 0.5)")).toBe("#80ff8080");
    expect(normalize("hwb(120 50% 50%)")).toBe("#808080");
    // A gray when white and black add up to more than 100%.
    expect(normalize("hwb(120 100% 300%)")).toBe("#808080");
    expect(normalize("hwb(120 60% 20%)")).toBe("#9c9");
  });

  test("converts lab() and oklch() grays, black and white", () => {
    expect(normalize("lab(0 0 0)")).toBe("#000");
    expect(normalize("lab(50 0 0)")).toBe("#777");
    expect(normalize("lab(100 0 0)")).toBe("#fff");
    expect(normalize("oklch(0 0 0)")).toBe("#000");
    expect(normalize("oklch(1 0 0 / 0.5)")).toBe("#ffffff80");
  });

  test("clamps the channels of colors outside of sRGB", () => {
    expect(normalize("oklch(0.7 0.4 150)")).toMatch(/^#00[0-9a-f]{4}$/);
    expect(normalize("lab(60 120 110)")).toBe("#f00");
    expect(normalize("oklch(1.5 -1 0)")).toBe("#fff");
    expect(normalize("lab(150 0 0)")).toBe("#fff");
  });

  test("rounds channels and alpha", () => {
    expect(normalize("rgb(127.5, 0.4, 0)")).toBe("#800000");
    expect(normalize("rgb(50%, 0%, 0%)")).toBe("#800000");
    expect(normalize("rgb(0 0 0 / 0.5)")).toBe("#00000080");
  });

  test("keeps currentColor", () => {
    expect(normalizeColor({ type: "currentColor" })).toEqual({
      type: "currentColor",
    });
  });

  test("returns a new object", () => {
    const color: SvgColor = {
      type: "hex",
      red: 1,
      green: 2,
      blue: 3,
      alpha: 1,
    };
    const result = normalizeColor(color);
    expect(result).toEqual(color);
    expect(result).not.toBe(color);
    expect(normalizeColor({ type: "named", name: "red" })).not.toBe(
      normalizeColor({ type: "named", name: "red" }),
    );
  });

  test("throws for values that are not finite and unknown names", () => {
    for (const color of [
      { type: "rgb", red: Number.NaN, green: 0, blue: 0, alpha: 1 },
      { type: "hex", red: 0, green: 0, blue: 0, alpha: Number.NaN },
      {
        type: "hsl",
        hue: Number.POSITIVE_INFINITY,
        saturation: 0,
        lightness: 0,
        alpha: 1,
      },
      { type: "hwb", hue: Number.NaN, whiteness: 0, blackness: 0, alpha: 1 },
      { type: "lab", lightness: 0, a: 0, b: Number.NaN, alpha: 1 },
      { type: "lch", lightness: 0, chroma: 0, hue: Number.NaN, alpha: 1 },
      { type: "oklab", lightness: 0, a: 0, b: Number.NaN, alpha: 1 },
      { type: "oklch", lightness: 0, chroma: Number.NaN, hue: 0, alpha: 1 },
      { type: "named", name: "constructor" as SvgColorName },
    ] satisfies SvgColor[]) {
      expect(() => normalizeColor(color), JSON.stringify(color)).toThrow(
        TypeError,
      );
    }
  });

  test("is idempotent", async () => {
    const finite = fc.double({ noNaN: true, noDefaultInfinity: true });
    await fc.assert(
      fc.property(finite, finite, finite, finite, (a, b, c, alpha) => {
        for (const color of [
          { type: "rgb", red: a, green: b, blue: c, alpha },
          { type: "hsl", hue: a, saturation: b, lightness: c, alpha },
          { type: "hwb", hue: a, whiteness: b, blackness: c, alpha },
          { type: "lab", lightness: a, a: b, b: c, alpha },
          { type: "lch", lightness: a, chroma: b, hue: c, alpha },
          { type: "oklab", lightness: a, a: b, b: c, alpha },
          { type: "oklch", lightness: a, chroma: b, hue: c, alpha },
        ] satisfies SvgColor[]) {
          const once = normalizeColor(color);
          expect(normalizeColor(once)).toEqual(once);
          expect(parseColor(stringifyColor(once))).toEqual(once);
        }
      }),
    );
  });
});

describe.skipIf(document === undefined)("normalizeColor in a browser", () => {
  test("named colors have the browser's values", () => {
    for (const name of Object.keys(namedColors)) {
      expect(normalize(name), name).toBe(
        stringifyColor(normalizeInBrowser(name)),
      );
    }
  });

  test("hsl() converts as in the browser", () => {
    for (let hue = -30; hue <= 390; hue += 15) {
      for (const saturation of [0, 25, 50, 100]) {
        for (const lightness of [0, 10, 33, 50, 75, 100]) {
          const text = `hsl(${String(hue)}, ${String(saturation)}%, ${String(lightness)}%)`;
          const expected = normalizeInBrowser(text);
          const actual = normalizeColor(colorOf(text));
          // Engines round half-way channels differently, so allow one step.
          if (expected.type !== "hex" || actual.type !== "hex") {
            throw new Error(`Not converted to hex: ${text}`);
          }
          for (const channel of ["red", "green", "blue"] as const) {
            expect(
              Math.abs(actual[channel] - expected[channel]),
              `${text} ${channel}`,
            ).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  // Colors outside of sRGB are among them: browsers clamp their channels too.
  test("the newer functions convert as in the browser", () => {
    const texts = [
      "rgb(none 100 200)",
      "hsl(none 50% 50%)",
      "hwb(none 20% none)",
      "lab(50% none 20)",
      // Not a hue of `none` with a chroma, which WebKit draws as a gray.
      "lch(50% none none)",
      "oklab(0.5 none 0.05)",
      "oklch(0.5 none none)",
    ];
    for (let hue = -30; hue <= 390; hue += 30) {
      for (const first of [5, 30, 55, 80, 95]) {
        for (const second of [0, 10, 40, 90]) {
          const angle = (hue * Math.PI) / 180;
          const a = (second * Math.cos(angle)).toFixed(3);
          const b = (second * Math.sin(angle)).toFixed(3);
          texts.push(
            `hwb(${String(hue)} ${String(first)}% ${String(second)}%)`,
            `lab(${String(first)}% ${a} ${b})`,
            `lch(${String(first)}% ${String(second)} ${String(hue)})`,
            `oklab(${String(first / 100)} ${String(Number(a) / 300)} ${String(Number(b) / 300)})`,
            `oklch(${String(first / 100)} ${String(second / 300)} ${String(hue)})`,
          );
        }
      }
    }
    const drawn = drawInBrowser(texts);
    const wrong = texts.filter((text, index) => {
      const color = normalizeColor(colorOf(text));
      if (color.type !== "hex") return true;
      return [color.red, color.green, color.blue].some(
        (channel, position) =>
          Math.abs(channel - (drawn[index]?.[position] ?? Number.NaN)) > 1,
      );
    });
    expect(wrong).toEqual([]);
  });
});
