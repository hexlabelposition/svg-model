import type { Place } from "./scan";

/**
 * Prefixes that need no escape in CSS and URLs and keep a name valid.
 */
const validPrefix = /^[A-Za-z_][\w-]*$/;

/** Throws a `TypeError` for a prefix that is not valid. */
export function checkPrefix(prefix: string): void {
  if (!validPrefix.test(prefix)) {
    throw new TypeError(`Not a valid prefix: ${JSON.stringify(prefix)}`);
  }
}

/**
 * Inserts a prefix at places in attributes and style sheets. Those in one
 * value are in the order they are written.
 */
export function insertPrefix(places: readonly Place[], prefix: string): void {
  // From the last one, so that the positions before it stay right.
  for (const place of [...places].reverse()) {
    const { index } = place;
    const insert = (value: string): string =>
      value.slice(0, index) + prefix + value.slice(index);
    if ("node" in place) {
      place.node.value = insert(place.node.value);
    } else {
      const { attributes } = place.element;
      const { attribute } = place;
      attributes[attribute] = insert(attributes[attribute] ?? "");
    }
  }
}
