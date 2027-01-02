import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  clone,
  createElement,
  createSprite,
  getRoot,
  isElement,
  optimizeDocument,
  parse,
  removeEditorData,
  removeInvisibleElements,
  removeMetadata,
  removeRedundantAttributes,
  removeRootDimensions,
  removeUnusedIds,
  prefixClasses,
  prefixIds,
  replaceAllColors,
  replaceShapeWithPath,
  stringify,
  stringifyPath,
  type SvgDocument,
  type SvgPathSegment,
} from "../src";
import { styledContent } from "./documents";

// Pixel check from ARCHITECTURE.md#what-is-safe: every optimization pass
// draws the same picture. Corpus files and random documents are drawn as
// images to a canvas before and after the passes, in Chromium, Firefox and
// WebKit, and the pixels compared. In Node.js, without a canvas, the tests are
// skipped.

declare global {
  interface ImportMeta {
    glob(
      patterns: string[],
      options: { query: "?raw"; import: "default"; exhaustive: true },
    ): Record<string, () => Promise<string>>;
  }
}

// The library and its tests have no DOM types; the globals are typed here.
interface Context {
  drawImage(image: unknown, x: number, y: number, w: number, h: number): void;
  getImageData(
    x: number,
    y: number,
    w: number,
    h: number,
  ): { data: Uint8ClampedArray };
}
interface Canvas {
  width: number;
  height: number;
  getContext(id: "2d"): Context | null;
}
interface Picture {
  src: string;
  decode(): Promise<void>;
}
const browser = globalThis as {
  document?: { createElement(name: "canvas"): Canvas };
  Image?: new () => Picture;
  Blob?: new (parts: string[], options: { type: string }) => unknown;
  URL: {
    createObjectURL(blob: unknown): string;
    revokeObjectURL(url: string): void;
  };
};

/** The side of the square every document is drawn into, in pixels. */
const side = 128;

/** Draws an SVG document as an image and returns its RGBA pixels. */
async function draw(svg: string): Promise<Uint8ClampedArray> {
  const { document, Image, Blob } = browser;
  if (document === undefined || Image === undefined || Blob === undefined) {
    throw new Error("No canvas");
  }
  const url = browser.URL.createObjectURL(
    new Blob([svg], { type: "image/svg+xml" }),
  );
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("No canvas");
    context.drawImage(image, 0, 0, side, side);
    return context.getImageData(0, 0, side, side).data;
  } finally {
    browser.URL.revokeObjectURL(url);
  }
}

/**
 * Writes a document with the root drawn at the size of the canvas, so that
 * images without a size of their own draw in every browser.
 */
function sized(document: SvgDocument): string {
  const root = getRoot(document);
  root.attributes.width = String(side);
  root.attributes.height = String(side);
  return stringify(document);
}

/** The side of the blocks whose average colors are compared, in pixels. */
const block = 4;

/**
 * Returns the largest difference of one channel between two drawings,
 * averaged over blocks of 4×4 pixels, from 0 to 255.
 *
 * Browsers compute the coverage of a pixel from a few rows of samples, so
 * an edge that moves by a hundredth of a pixel across a row of samples
 * changes a line of pixels by up to a quarter; averaged over a block, that
 * stays small, while a shape that moves, grows or disappears does not.
 */
function difference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let largest = 0;
  for (let top = 0; top < side; top += block) {
    for (let left = 0; left < side; left += block) {
      for (let channel = 0; channel < 4; channel++) {
        let sum = 0;
        for (let y = top; y < top + block; y++) {
          for (let x = left; x < left + block; x++) {
            const index = (y * side + x) * 4 + channel;
            sum += (a[index] ?? 0) - (b[index] ?? 0);
          }
        }
        largest = Math.max(largest, Math.abs(sum) / (block * block));
      }
    }
  }
  return largest;
}

/** The preset after the context passes (ARCHITECTURE.md#the-preset). */
function optimize(document: SvgDocument): void {
  removeMetadata(document);
  removeEditorData(document);
  removeUnusedIds(document);
  optimizeDocument(document);
  // Not passes, but they must not change the picture either.
  prefixIds(document, "x_");
  prefixClasses(document, "x_");
}

const files = import.meta.glob(
  [
    "./fixtures/*/*.svg",
    "../node_modules/simple-icons/icons/*.svg",
    "../node_modules/bootstrap-icons/icons/*.svg",
    "../node_modules/@tabler/icons/icons/*/*.svg",
    "../node_modules/payment-icons/svg/*/*.svg",
  ],
  // `exhaustive` reads node_modules too, where the icon sets are.
  { query: "?raw", import: "default", exhaustive: true },
);

/**
 * The files drawn: every fixture and payment icon, which editors exported, and
 * every 20th icon of the other sets, which keeps a run within a minute in each
 * browser.
 */
const sample = Object.keys(files)
  .sort()
  .filter(
    (name, index) =>
      name.includes("/fixtures/") ||
      name.includes("/payment-icons/") ||
      index % 20 === 0,
  );

/**
 * The largest difference `difference` allows: an eighth of the range. The
 * passes stay below 16 on the corpus; rounding paths ten times coarser than
 * `getPathDecimalPlaces` gives goes over it in one file of twenty, and a hundred
 * times coarser in one of six, up to 236.
 */
const tolerance = 32;

/** Decimals from 10 to 90 with up to 3 places, inside a 100×100 drawing. */
const coordinate = fc
  .integer({ min: 10_000, max: 90_000 })
  .map((value) => value / 1000);

/** A random closed shape of lines, curves and arcs. */
const shape: fc.Arbitrary<SvgPathSegment[]> = fc
  .tuple(
    fc.record({ x: coordinate, y: coordinate }),
    fc.array(
      fc.oneof(
        fc.record({
          type: fc.constant("L" as const),
          x: coordinate,
          y: coordinate,
        }),
        fc.record({
          type: fc.constant("C" as const),
          x1: coordinate,
          y1: coordinate,
          x2: coordinate,
          y2: coordinate,
          x: coordinate,
          y: coordinate,
        }),
        fc.record({
          type: fc.constant("A" as const),
          rx: coordinate,
          ry: coordinate,
          rotation: fc.integer({ min: 0, max: 359 }),
          largeArc: fc.boolean(),
          sweep: fc.boolean(),
          x: coordinate,
          y: coordinate,
        }),
      ),
      { minLength: 2, maxLength: 6 },
    ),
  )
  .map(([start, rest]) => [
    { type: "M" as const, ...start },
    ...rest,
    { type: "Z" as const },
  ]);

/** A transform that keeps a shape mostly inside the drawing. */
const transform = fc.oneof(
  fc
    .tuple(fc.integer({ min: -10, max: 10 }), fc.integer({ min: -10, max: 10 }))
    .map(([x, y]) => `translate(${String(x)} ${String(y)})`),
  fc
    .tuple(fc.integer({ min: 5, max: 12 }), fc.integer({ min: 5, max: 12 }))
    .map(
      ([x, y]) =>
        `translate(50 50) scale(${String(x / 10)} ${String(y / 10)}) translate(-50 -50)`,
    ),
  fc
    .integer({ min: -30, max: 30 })
    .map((angle) => `rotate(${String(angle)} 50 50)`),
  fc.constant("matrix(1, 0, 0, 1, 0.5, -0.5)"),
);

/** Attributes that hide a shape or decide whether an invisible one counts. */
const visibility = fc.record(
  {
    fill: fc.constantFrom("none", "none", "red"),
    stroke: fc.constantFrom("none", "blue"),
    visibility: fc.constantFrom("hidden", "visible"),
    display: fc.constantFrom("none", "inline", "inline"),
    "clip-path": fc.constantFrom("none", "url(#clip)"),
    mask: fc.constantFrom("none", "url(#mask)"),
    filter: fc.constantFrom("none", "url(#filter)"),
    "marker-end": fc.constantFrom("none", "url(#marker)"),
    id: fc.constantFrom("a", "b"),
  },
  { requiredKeys: [] },
);
const small = fc.integer({ min: 0, max: 60 });
const write = (name: string, attributes: object, content = ""): string =>
  `<${name}${Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${String(value)}"`)
    .join("")}>${content}</${name}>`;
const { content } = fc.letrec<{ content: string; node: string }>((tie) => ({
  node: fc.oneof(
    { maxDepth: 4 },
    fc
      .tuple(visibility, small, small, small, small)
      .map(([rest, x, y, width, height]) =>
        write("rect", { x, y, width, height, ...rest }),
      ),
    fc.tuple(visibility, small, small, small).map(([rest, x, y, end]) =>
      write("path", {
        d: `M${String(x)} ${String(y)}L${String(end)} 50L70 9`,
        ...rest,
      }),
    ),
    fc
      .tuple(visibility, fc.constantFrom("#a", "#b"), small)
      .map(([rest, href, x]) => write("use", { href, x, ...rest })),
    fc
      .tuple(
        fc.constantFrom("g", "g", "svg", "switch", "defs", "symbol"),
        visibility,
        tie("content"),
      )
      .map(([name, rest, inner]) => write(name, rest, inner)),
  ),
  content: fc
    .array(tie("node"), { maxLength: 4 })
    .map((nodes) => nodes.join("")),
}));

describe.skipIf(browser.document === undefined)(
  "optimization in a browser",
  () => {
    test(
      "draws a sample of the corpus the same",
      { timeout: 120_000 },
      async () => {
        let drawn = 0;
        for (const name of sample) {
          const input = await files[name]?.();
          // Chromium does not let a canvas be read after drawing an SVG image
          // with <foreignObject>.
          if (input === undefined || input.includes("<foreignObject")) continue;
          const document = parse(input);
          optimize(document);
          const value = difference(
            await draw(sized(parse(input))),
            await draw(sized(document)),
          );
          expect(value, name).toBeLessThanOrEqual(tolerance);
          drawn++;
        }
        expect(drawn).toBeGreaterThan(500);
      },
    );

    test(
      "draws icons from a sprite as on their own",
      { timeout: 120_000 },
      async () => {
        const icons: { id: string; name: string; document: SvgDocument }[] = [];
        for (const [index, name] of sample.entries()) {
          const input = await files[name]?.();
          // The other sets have neither ids nor styles, so a part is enough.
          const isDrawn =
            name.includes("/fixtures/") ||
            name.includes("/payment-icons/") ||
            index % 5 === 0;
          if (!isDrawn || !input || input.includes("<foreignObject")) continue;
          // `svg { fill: red; }` would color every icon: createSprite throws.
          if (name.endsWith("/circle-and-text.svg")) continue;
          icons.push({ id: `i${String(index)}`, name, document: parse(input) });
        }
        expect(icons.length).toBeGreaterThan(150);
        // In groups, so that an icon has others around it that may clash.
        for (let start = 0; start < icons.length; start += 10) {
          const group = icons.slice(start, start + 10);
          const sprite = createSprite(group);
          for (const { id, name, document } of group) {
            const drawn = clone(sprite);
            const root = getRoot(drawn);
            const symbol = root.children.find(
              (node) => isElement(node) && node.attributes.id === id,
            );
            root.children.push({
              type: "element",
              name: "use",
              attributes: { href: `#${id}`, width: "128", height: "128" },
              children: [],
            });
            const alone = clone(document);
            // An icon without a viewBox is not scaled on its own.
            if (symbol?.type === "element" && symbol.attributes.viewBox) {
              getRoot(alone).attributes.viewBox = symbol.attributes.viewBox;
            }
            const value = difference(
              await draw(sized(alone)),
              await draw(sized(drawn)),
            );
            expect(value, name).toBeLessThanOrEqual(tolerance);
          }
        }
      },
    );

    test("draws an icon in a sprite without the styles of another", async () => {
      const wrap = (content: string) =>
        parse(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${content}</svg>`,
        );
      const plain = wrap('<path class="a_x" d="M10 10h80v80H10z"/>');
      const sprite = createSprite([
        {
          id: "a",
          document: wrap('<style>.x{fill:red}</style><path class="x"/>'),
        },
        { id: "b", document: plain },
      ]);
      getRoot(sprite).children.push(
        createElement("use", { href: "#b", width: 128, height: 128 }),
      );
      const value = difference(
        await draw(sized(plain)),
        await draw(sized(sprite)),
      );
      expect(value).toBeLessThanOrEqual(1);
    });

    test("draws the same shapes in one color", async () => {
      const wrap = (content: string) =>
        parse(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${content}</svg>`,
        );
      // What is drawn, and the same in one color. The masks hide a part.
      const mask = (attributes = "") =>
        `<mask id="m"${attributes}><path fill="#fff" d="M0 0h100v100H0z"/><path d="M40 0h20v100H40z"/></mask>`;
      const shape = (attributes = "") =>
        `<path${attributes} mask="url(#m)" d="M10 10h80v80H10z"/>`;
      const half = '<path d="M0 0h50v100H0z"/>';
      const pairs = [
        [mask() + shape(), mask() + shape(' fill="red"')],
        [
          `<g fill="#222">${mask()}</g>${shape(' fill="blue"')}`,
          mask(' fill="#222"') + shape(' fill="red"'),
        ],
        [
          `${mask()}${shape()}<path fill="none" d="M0 0h50v50H0z"/><circle r="30" fill="#0000"/>`,
          mask() + shape(' fill="red"'),
        ],
        // The mask takes its white from outside: it inherits it, draws a
        // shape again, or is painted with a gradient.
        ...[
          `<g fill="#fff"><mask id="m" fill="inherit">${half}</mask></g>`,
          `<g fill="#fff"><mask id="m" style="fill:inherit">${half}</mask></g>`,
          `<g fill="#fff"><mask id="m"><g fill="inherit">${half}</g></mask></g>`,
          `<defs><path id="r" fill="#fff" d="M0 0h50v100H0z"/></defs><mask id="m"><use href="#r"/></mask>`,
          `<defs><g id="r">${half}</g></defs><mask id="m" fill="#fff"><use href="#r"/></mask>`,
          `<g color="#fff"><linearGradient id="g"><stop stop-color="currentColor"/></linearGradient></g><linearGradient id="h" href="#g"/><mask id="m"><path fill="url(#h)" d="M0 0h50v100H0z"/></mask>`,
          `<linearGradient id="g"><stop stop-color="#fff"/></linearGradient><g fill="url(#g)"><mask id="m">${half}</mask></g>`,
        ].map((source) => [
          `${source}${shape(' fill="blue"')}<path d="M0 94h9v4H0z"/>`,
          `<mask id="m"><path fill="#fff" d="M0 0h50v100H0z"/></mask>${shape(' fill="red"')}<path fill="red" d="M0 94h9v4H0z"/>`,
        ]),
      ];
      for (const [before = "", expected = ""] of pairs) {
        const document = wrap(before);
        replaceAllColors(document, "red");
        const value = difference(
          await draw(sized(document)),
          await draw(sized(wrap(expected))),
        );
        expect(value, before).toBeLessThanOrEqual(1);
      }
    });

    test("draws the same without the size of the root", async () => {
      const content =
        '<path fill="red" d="M4 4h16v9z"/><rect x="50%" y="75%" width="25%" height="4" fill="blue"/>';
      const wrap = (attributes: string) =>
        `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${content}</svg>`;
      const expected = await draw(wrap('width="24" height="24"'));
      for (const size of [
        'width="24" height="24"',
        'width="18pt" height=".25in"',
        // An image takes no size from `style`, which only works in a page, so
        // this one is not the same as an image before.
        'style="width:24px;height:24px"',
        'width="48" height="48" viewBox="0 0 24 24"',
      ]) {
        const document = parse(wrap(size));
        expect(removeRootDimensions(document)).toBe(true);
        // At another size, which only a viewBox scales the drawing to.
        const value = difference(await draw(sized(document)), expected);
        expect(value, size).toBeLessThanOrEqual(1);
      }
    });

    test("draws a path as the shape it replaces", async () => {
      const shapes: [string, Record<string, string | number>][] = [
        ["rect", { x: 10, y: 20, width: 70, height: 50 }],
        ["rect", { x: 10, y: 20, width: 70, height: 50, rx: 12, ry: 30 }],
        ["rect", { style: "x:5px;width:80px;height:40px;ry:9px" }],
        ["circle", { cx: 50, cy: 45, r: 30 }],
        ["ellipse", { cx: 50, cy: 45, rx: 40, ry: 20 }],
        ["line", { x1: 10, y1: 20, x2: 90, y2: 70 }],
        ["polyline", { points: "10,10 90,20 50,90" }],
        ["polygon", { points: "10,10 90,20 50,90" }],
      ];
      for (const [name, attributes] of shapes) {
        const shape = createElement(name, attributes);
        // The dashes show where the outline starts and which way it runs.
        const document: SvgDocument = {
          type: "document",
          children: [
            createElement(
              "svg",
              {
                xmlns: "http://www.w3.org/2000/svg",
                viewBox: "0 0 100 100",
                fill: "red",
                stroke: "blue",
                "stroke-width": 6,
                "stroke-dasharray": "23 11 5",
              },
              [shape],
            ),
          ],
        };
        const before = clone(document);
        expect(replaceShapeWithPath(shape)).toBe(true);
        const value = difference(
          await draw(sized(before)),
          await draw(sized(document)),
        );
        expect(value, stringify(shape)).toBeLessThanOrEqual(tolerance);
      }
    });

    test("draws icons with the same names from a sprite", async () => {
      const shapes =
        `<linearGradient id="a"><stop class="s"/></linearGradient>` +
        `<mask id="m"><path fill="#fff" d="M0 0h20v12H0z"/></mask>` +
        `<path class="b" d="M2 2h20v9H2z"/><path fill="url(#a)" d="M2 13h9v9H2z"/>` +
        `<g mask="url(#m)"><path class="c" d="M13 9h9v13h-9z"/></g>`;
      const icon = (root: string, color: string, inner = shapes) =>
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" ${root}>` +
        `<style>.r{fill:${color}}.r > .b{stroke:${color}}.s{stop-color:${color}}</style>` +
        `${inner}</svg>`;
      // WebKit does not apply `opacity` to the root of an image, so those icons
      // are compared with a group that has it.
      const half = `<g opacity=".5">${shapes}</g>`;
      const inputs: [string, string?][] = [
        [icon(`class="r"`, "red")],
        [icon(`class="r" fill="none" stroke="blue"`, "lime")],
        [
          icon(`style="fill:teal;opacity:.5"`, "blue"),
          icon(`fill="teal"`, "blue", half),
        ],
        [
          icon(`opacity=".5" color="navy"`, "currentColor"),
          icon(`color="navy"`, "currentColor", half),
        ],
        [icon(`preserveAspectRatio="none" class="r" id="root"`, "purple")],
        [icon(`overflow="visible"`, "gray", `<path d="M9 9h30v30H9z"/>`)],
      ];
      const sprite = createSprite(
        inputs.map(([input], index) => ({
          id: `i${String(index)}`,
          document: parse(input),
        })),
      );
      const failures: string[] = [];
      for (const [index, [input, alone = input]] of inputs.entries()) {
        const drawn = clone(sprite);
        getRoot(drawn).children.push({
          type: "element",
          name: "use",
          attributes: {
            href: `#i${String(index)}`,
            width: "128",
            height: "128",
          },
          children: [],
        });
        const value = difference(
          await draw(sized(parse(alone))),
          await draw(sized(drawn)),
        );
        if (value > 1)
          failures.push(`${String(value)}: ${input.slice(0, 120)}`);
      }
      expect(failures).toEqual([]);
    });

    test(
      "draws random shapes with transforms the same",
      { timeout: 120_000 },
      async () => {
        await fc.assert(
          fc.property(shape, transform, transform, async (path, outer, own) => {
            const input =
              `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
              `<g transform="${outer}"><path fill="#000" fill-rule="evenodd"` +
              ` transform="${own}" d="${stringifyPath(path)}"/></g></svg>`;
            const document = parse(input);
            optimize(document);
            const value = difference(
              await draw(sized(parse(input))),
              await draw(sized(document)),
            );
            expect(value, stringify(document)).toBeLessThanOrEqual(tolerance);
          }),
          { numRuns: 100 },
        );
      },
    );

    test(
      "draws random documents the same without invisible elements",
      { timeout: 120_000 },
      async () => {
        await fc.assert(
          fc.property(content, async (text) => {
            // The clip path and the mask are sized by what they apply to.
            const input =
              `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
              `<clipPath id="clip" clipPathUnits="objectBoundingBox">` +
              `<path fill="none" d="M0 0H.7V.7Z"/></clipPath>` +
              `<mask id="mask" maskContentUnits="objectBoundingBox">` +
              `<path fill="#fff" d="M0 0H1V.6H0Z"/></mask>` +
              `<filter id="filter"><feFlood flood-color="green"/></filter>` +
              `<marker id="marker" markerWidth="9" markerHeight="9">` +
              `<path d="M0 0h9v9"/></marker>${text}` +
              // Drawn with the paint of the first element that has the id.
              `<use href="#a" stroke="lime" fill="none" y="20"/></svg>`;
            const document = parse(input);
            removeInvisibleElements(document);
            const value = difference(
              await draw(sized(parse(input))),
              await draw(sized(document)),
            );
            expect(value, `${input}\n${stringify(document)}`).toBe(0);
          }),
          { numRuns: 300 },
        );
      },
    );

    test(
      "draws random documents the same without redundant attributes",
      { timeout: 120_000 },
      async () => {
        await fc.assert(
          fc.property(styledContent, async (text) => {
            const input =
              `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
              `<clipPath id="clip"><path clip-rule="evenodd" fill-rule="evenodd"` +
              ` d="M0 0H90V90H0ZM20 20V50H50V20Z"/></clipPath>` +
              `<mask id="mask"><path fill="#fff" stroke="none" stroke-width="9"` +
              ` d="M0 0H99V60H0Z"/></mask>` +
              `<filter id="filter"><feFlood flood-color="green"` +
              ` flood-opacity=".5"/></filter>` +
              `<marker id="marker" markerWidth="3" markerHeight="3">` +
              `<path stroke="none" stroke-width="2" d="M0 0h9v9"/></marker>` +
              `<g stroke-width="7" stroke-linecap="square">${text}</g>` +
              `<use href="#a" stroke="lime" fill="none" y="20"/></svg>`;
            const document = parse(input);
            removeRedundantAttributes(document);
            const value = difference(
              await draw(sized(parse(input))),
              await draw(sized(document)),
            );
            // Firefox rounds a few colors in masks another way without a
            // `stroke="none"`: by 0.25 of 255 in a block.
            expect(value, `${input}\n${stringify(document)}`).toBeLessThan(1);
          }),
          { numRuns: 300 },
        );
      },
    );
  },
);
