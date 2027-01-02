// Uses the installed package, one function or more of each module. The tests
// in src/ check the behavior; this checks that the published file runs.
import * as svg from "svg-model";

/** Throws unless two values are the same as JSON. */
function same(actual, expected) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`Expected ${b}, got ${a}`);
}

const source =
  '<svg viewBox="0 0 10 10"><!-- a --><linearGradient id="a"/><rect class="b" width="10" height="6" fill="url(#a)" stroke="red"/></svg>';
const document = svg.parse(source);
same(svg.stringify(document), source);
same(
  svg.stringify(svg.parseLenient("<svg width=1><g>")),
  '<svg width="1"><g/></svg>',
);
same(
  svg.stringify(svg.extractSvgs("<p><svg viewbox=a><g></p>")[0].document),
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="a"><g/></svg>',
);

same(
  svg.optimizeSvgString(
    '<svg><!-- a --><path fill="#f00" d="M0 0 L9 0 L9 9 Z"/></svg>',
  ),
  '<svg><path fill="red" d="m0 0h9v9z"/></svg>',
);

let code;
try {
  svg.parse("<svg>");
} catch (error) {
  if (error instanceof svg.SvgParseError) code = error.code;
}
same(typeof code, "string");

const root = svg.getRoot(document);
const rect = svg.findElement(root, "rect");
same(svg.getViewBox(root), { x: 0, y: 0, width: 10, height: 10 });
same(svg.hasClass(rect, "b"), true);
same(svg.isSvgElementName("rect"), true);
same(svg.normalizeColor("red"), svg.normalizeColor("#f00"));

const path = svg.shapeToPath(rect);
same(svg.stringifyPath(path), "M0 0 L10 0 L10 6 L0 6 Z");
same(svg.getPathBounds(path), { x: 0, y: 0, width: 10, height: 6 });
same(svg.getPathLength(path), 32);
same(svg.stringifyPath(svg.reversePath(path)), "M0 0 L0 6 L10 6 L10 0 Z");
same(
  svg.stringifyPath(svg.pathToCubics(svg.parsePath("M0 0h3"))),
  "M0 0 C1 0 2 0 3 0",
);
same(svg.splitPathIntoSubpaths([...path, ...path]).length, 2);
same(svg.measurePath(path).getPointAtLength(13), { x: 10, y: 3, angle: 90 });
same(svg.measurePathSegments(path).at(-1)?.end, 32);
const matrix = svg.getTransformMatrix(svg.parseTransform("translate(1 2)"));
same(
  svg.minifyPath(svg.transformPath(path, matrix)),
  svg.minifyPath(svg.parsePath("M1 2H11V8H1Z")),
);

same(
  svg.stringify(svg.createElement("text", { x: 1 }, ["a"])),
  '<text x="1">a</text>',
);

const dot = svg.createElement("line", { x2: 1 });
same(svg.replaceShapeWithPath(dot), true);
same(svg.stringify(dot), '<path d="M0 0 L1 0"/>');

same(svg.transformElement(dot, "scale(2)"), true);
same(
  svg.removeRootDimensions(svg.parse('<svg width="24" height="24"/>')),
  true,
);
same(dot.attributes.transform, "scale(2)");

const icon = svg.parse('<svg><path d="M0 0h1v1z"/></svg>');
same(svg.replaceAllColors(icon, "currentColor"), 1);
same(svg.getRoot(icon).attributes.fill, "currentColor");
same(svg.getUniqueColors(icon), ["currentColor"]);

same(svg.removeElement(icon, svg.findElement(icon, "path")), true);
same(
  svg.removeElements(icon, () => false),
  0,
);
same(svg.stringify(icon), '<svg fill="currentColor"/>');

same(svg.isShape(rect), true);
same(svg.canReplaceShapeWithPath(rect), true);
same(svg.canInvertMatrix(matrix), true);
same(svg.canAddToSprite(document), true);
same(svg.hasStyleProperty(rect, "fill"), false);
same(svg.hasAnimations(document), false);
same(svg.hasScripts(document), false);
same(svg.isClosedPath(path), true);
same(svg.isIdentityMatrix(matrix), false);
same(svg.isSameColor("red", "#f00"), true);

svg.removeComments(document);
same(svg.prefixIds(document, "x_"), true);
same(svg.prefixClasses(document, "x_"), true);
same(svg.stringify(document).includes('fill="url(#x_a)"'), true);
same(
  svg
    .stringify(svg.createSprite([{ id: "a", document }]))
    .includes('<symbol id="a"'),
  true,
);
same(svg.findReferences(document, "x_a").references.length, 1);
same(svg.indexReferences(document).references.get("x_a")?.length, 1);
