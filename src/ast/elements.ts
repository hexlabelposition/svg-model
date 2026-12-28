import { isElement } from "./guards";
import type { SvgElement, SvgParent } from "./types";
import { findAll } from "./walk";

/** Lists an element and its descendants, or those of a document. */
export function listElements(parent: SvgParent): SvgElement[] {
  const elements = findAll(parent, isElement);
  if (parent.type === "element") elements.unshift(parent);
  return elements;
}

/** The name of an element without its namespace prefix. */
export const localName = ({ name }: SvgElement): string =>
  name.slice(name.indexOf(":") + 1);

/** The text of each `<style>` among elements, whatever its prefix is. */
export const styleTexts = (elements: readonly SvgElement[]): string[] =>
  elements
    .filter((element) => localName(element) === "style")
    .map(({ children }) =>
      children.map((node) => ("value" in node ? node.value : "")).join(""),
    );
