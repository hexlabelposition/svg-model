import type { SvgChild, SvgElement, SvgParent } from "../ast";
import { walk } from "../ast";
import { keepChildren } from "./children";

/** Whether a node stays: anything but a comment, or a `<!--! … -->` one. */
const keeps = (node: SvgChild): boolean =>
  node.type !== "comment" || node.value.startsWith("!");

/**
 * Removes the comments of a document or element and of all its
 * descendants.
 *
 * Comments that start with `!`, such as `<!--! license -->`, are kept, as
 * JavaScript and CSS minifiers keep them. Texts that a removed comment stood
 * between are joined into one, as `parse` would read the output. Comments
 * draw nothing, so the pass is safe in the sense of
 * ARCHITECTURE.md#what-is-safe; text in `<style>` and `<script>` reads the
 * same, since an XML comment is not part of it.
 *
 * @example
 * ```ts
 * // <svg><!-- Generator: Sketch --><path/><!--! MIT License --></svg>
 * removeComments(document);
 * // <svg><path/><!--! MIT License --></svg>
 * ```
 */
export function removeComments(parent: SvgParent): void {
  // The two branches narrow the type of `children`.
  if (parent.type === "document") {
    parent.children = keepChildren(parent.children, keeps);
  } else {
    parent.children = keepChildren(parent.children, keeps);
  }
  walk(parent, (node) => {
    if (node.type === "element") {
      const element: SvgElement = node;
      element.children = keepChildren(element.children, keeps);
    }
    return undefined;
  });
}
