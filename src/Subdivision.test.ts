import { expect, test } from "nsh/test";
import { subdivisionLabel } from "./subdivision";

test("quarter-beat counting includes e, &, a between every beat", () => {
  const labels = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75]
    .map(beat => subdivisionLabel(beat, 4));
  expect(labels).toEqual(["", "e", "&", "a", "", "e", "&", "a"]);
});

test("half-beat counting preserves & and the prelude has no counting syllables", () => {
  expect([0, 0.5, 1, 1.5].map(beat => subdivisionLabel(beat, 2)))
    .toEqual(["", "&", "", "&"]);
  expect(subdivisionLabel(-0.25, 4)).toBe("");
  expect(subdivisionLabel(0, 1)).toBe("");
});
