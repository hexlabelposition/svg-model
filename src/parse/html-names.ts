/**
 * What the HTML standard says about names in markup. The lists are strings, as
 * they are shorter so, and a set is made only when one is used.
 */

/** Returns the words of a list. */
export const wordsOf = (list: string): ReadonlySet<string> =>
  new Set(list.split(" "));

/** Names of SVG elements that are not lowercase. */
const svgElements =
  "altGlyph altGlyphDef altGlyphItem animateColor animateMotion animateTransform clipPath feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence foreignObject glyphRef linearGradient radialGradient textPath";

/** Names of SVG attributes that are not lowercase. */
const svgAttributes =
  "attributeName attributeType baseFrequency baseProfile calcMode clipPathUnits diffuseConstant edgeMode filterUnits glyphRef gradientTransform gradientUnits kernelMatrix kernelUnitLength keyPoints keySplines keyTimes lengthAdjust limitingConeAngle markerHeight markerUnits markerWidth maskContentUnits maskUnits numOctaves pathLength patternContentUnits patternTransform patternUnits pointsAtX pointsAtY pointsAtZ preserveAlpha preserveAspectRatio primitiveUnits refX refY repeatCount repeatDur requiredExtensions requiredFeatures specularConstant specularExponent spreadMethod startOffset stdDeviation stitchTiles surfaceScale systemLanguage tableValues targetX targetY textLength viewBox viewTarget xChannelSelector yChannelSelector zoomAndPan";

/** The tables `extractSvgs()` looks names up in, made once per call. */
export interface HtmlNames {
  /** The SVG spelling of element names by the lowercase one. */
  elements: ReadonlyMap<string, string>;
  /** The SVG spelling of attribute names by the lowercase one. */
  attributes: ReadonlyMap<string, string>;
  /** HTML elements that end an SVG they are in, outside `<foreignObject>`. */
  breakout: ReadonlySet<string>;
  /** HTML elements without content or an end tag. */
  empty: ReadonlySet<string>;
  /** HTML elements whose content is text, whatever it looks like. */
  raw: ReadonlySet<string>;
  /** HTML elements that end an open `<p>`. */
  block: ReadonlySet<string>;
  /** HTML elements whose end tag may be left out. */
  optionalEnd: ReadonlySet<string>;
}

const bySpelling = (list: string): ReadonlyMap<string, string> =>
  new Map(list.split(" ").map((name) => [name.toLowerCase(), name]));

export const createHtmlNames = (): HtmlNames => ({
  elements: bySpelling(svgElements),
  attributes: bySpelling(svgAttributes),
  breakout: wordsOf(
    "b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup table tt u ul var",
  ),
  empty: wordsOf(
    "area base basefont bgsound br col embed frame hr img input keygen link meta param source track wbr",
  ),
  raw: wordsOf("iframe noembed noframes script style textarea title xmp"),
  block: wordsOf(
    "address article aside blockquote center dd details dialog dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li listing main menu nav ol p pre search section summary table ul",
  ),
  optionalEnd: wordsOf(
    "caption colgroup dd dt li optgroup option p rp rt tbody td tfoot th thead tr",
  ),
});
