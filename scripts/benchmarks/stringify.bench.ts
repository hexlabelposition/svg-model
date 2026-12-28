import * as svgModel from "svg-model";
import * as svgson from "svgson";
import { test } from "vitest";
import { inputs } from "./inputs";

// Vitest reads an imported name from its module on every use, which would be
// measured too, so the functions are read once here.
const { parse, stringify } = svgModel;
const { parseSync: svgsonParse, stringify: svgsonStringify } = svgson;

// svg-parser has no serializer, so stringify is compared with svgson only.
// Each library writes the tree its own parser produced.

test.for(inputs)("stringify: $name", async ({ documents }, { bench }) => {
  const trees = documents.map((document) => parse(document));
  const svgsonTrees = documents.map((document) => svgsonParse(document));

  await bench.compare(
    bench("svg-model", () => {
      for (const tree of trees) stringify(tree);
    }),
    bench("svgson", () => {
      for (const tree of svgsonTrees) svgsonStringify(tree);
    }),
  );
});
