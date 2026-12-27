import * as fc from "fast-check";

/** Values of every property the pass reads, valid and not. */
export const properties: Record<string, string[]> = {
  fill: ["none", "#000", "black", "red", "#f00", "oops", "inherit"],
  "fill-opacity": ["1", ".5", "100%", "inherit"],
  "fill-rule": ["nonzero", "evenodd"],
  stroke: ["none", "#00f", "#000", "currentColor"],
  "stroke-width": ["1", "1px", "4", "-1", "2em"],
  "stroke-linecap": ["butt", "round", "bad"],
  "stroke-linejoin": ["miter", "round"],
  "stroke-miterlimit": ["4", "0", "1"],
  "stroke-dasharray": ["none", "3 2"],
  "stroke-dashoffset": ["0", "0px", "2"],
  "stroke-opacity": ["1", "1px", ".5"],
  "clip-rule": ["nonzero", "evenodd"],
  "marker-end": ["none", "url(#marker)"],
  marker: ["none", "url(#marker)"],
  opacity: ["1", ".5", "1px"],
  display: ["inline", "none", "block"],
  visibility: ["visible", "hidden"],
  overflow: ["visible", "hidden"],
  "clip-path": ["none", "url(#clip)"],
  mask: ["none", "url(#mask)"],
  filter: ["none", "url(#filter)"],
  "mix-blend-mode": ["normal", "multiply"],
  font: ["bold 9px serif"],
  "font-weight": ["normal", "bold", "400"],
  "font-variant": ["normal", "small-caps"],
  "font-variant-caps": ["small-caps"],
  "letter-spacing": ["normal", "2", "2px"],
  "writing-mode": ["lr-tb", "tb"],
  "text-anchor": ["start", "end"],
  "enable-background": ["new", "accumulate"],
  "color-interpolation-filters": ["linearRGB", "sRGB"],
};
const declaration = fc
  .constantFrom(...Object.keys(properties))
  .chain((name) =>
    fc.tuple(fc.constant(name), fc.constantFrom(...(properties[name] ?? []))),
  );
const attributes = fc
  .tuple(
    fc.uniqueArray(declaration, { maxLength: 4, selector: ([name]) => name }),
    fc.array(declaration, { maxLength: 4 }),
    fc.constantFrom("", "", "", ' id="a"', ' id="b"'),
  )
  .map(
    ([own, style, id]) =>
      own.map(([name, value]) => ` ${name}="${value}"`).join("") +
      (style.length === 0
        ? ""
        : ` style="${style.map((pair) => pair.join(":")).join(";")}"`) +
      id,
  );
/**
 * The content of an `<svg>` with random attributes and `style` declarations. It
 * may refer to `#clip`, `#mask`, `#filter` and `#marker`, which it does not have.
 */
export const { content: styledContent } = fc.letrec<{
  content: string;
  node: string;
}>((tie) => ({
  node: fc.oneof(
    { maxDepth: 4 },
    fc
      .tuple(
        attributes,
        fc.constantFrom(
          'path d="M9 9L60 50 9 60 50 9 60 70"',
          'rect x="0" y="30" width="50" height="40"',
          'use href="#a" y="0" x="20"',
          'use href="#b" y="20"',
        ),
      )
      .map(([rest, shape]) => `<${shape}${rest}/>`),
    attributes.map((rest) => `<text y="50" font-size="20"${rest}>ab</text>`),
    fc
      .tuple(
        fc.constantFrom("g", "g", "g", "svg", "defs", "symbol", "a"),
        attributes,
        tie("content"),
      )
      .map(([name, rest, inner]) => `<${name}${rest}>${inner}</${name}>`),
  ),
  content: fc
    .array(tie("node"), { minLength: 1, maxLength: 4 })
    .map((nodes) => nodes.join("")),
}));
