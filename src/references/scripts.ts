import { listElements, type SvgParent } from "../ast";
import { runsCode } from "./scan";

/**
 * Checks whether a document or element, the element itself included, runs
 * code: it has a `<script>`, an event handler such as `onclick`, or a
 * `javascript:` link, also one that an animation sets.
 *
 * **This is not a security check.** Markup for which it returns `false` may
 * still load files from elsewhere, or hold HTML in a `<foreignObject>` that
 * does. Sanitize an SVG from someone else with a tool made for that before it
 * goes into a page.
 *
 * @example
 * ```ts
 * hasScripts(parse('<svg onload="go()"/>')); // true
 * hasScripts(parse('<svg><path d="M0 0h9"/></svg>')); // false
 * ```
 */
export function hasScripts(parent: SvgParent): boolean {
  return listElements(parent).some(runsCode);
}
