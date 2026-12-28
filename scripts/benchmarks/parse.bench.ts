import * as svgModel from "svg-model";
import * as svgParser from "svg-parser";
import * as svgson from "svgson";
import { test } from "vitest";
import { inputs } from "./inputs";

// Vitest reads an imported name from its module on every use, which would be
// measured too, so the functions are read once here.
const { parse } = svgModel;
const { parse: svgParserParse } = svgParser;
const { parseSync: svgsonParse } = svgson;

test.for(inputs)("parse: $name", async ({ documents }, { bench }) => {
  await bench.compare(
    bench("svg-model", () => {
      for (const document of documents) parse(document);
    }),
    bench("svgson", () => {
      for (const document of documents) svgsonParse(document);
    }),
    bench("svg-parser", () => {
      for (const document of documents) svgParserParse(document);
    }),
  );
});
