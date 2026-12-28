import { expect, test } from "vitest";
import { fragmentIds } from "./fragment";

test.each([
  ["a", ["a"]],
  ["a%20b", ["a%20b", "a b"]],
  ["100%", ["100%"]],
])("the fragment %j may mean %j", (fragment, ids) => {
  expect(fragmentIds(fragment)).toEqual(ids);
});
