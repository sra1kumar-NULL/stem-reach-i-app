import { test } from "node:test";
import assert from "node:assert/strict";

import { inCohort } from "./cohort.js";

test("inCohort: no cohorts = unrestricted, even without a class", () => {
  assert.equal(inCohort([], null), true);
  assert.equal(inCohort([], "10A"), true);
});

test("inCohort: restricted sets need an exact class match", () => {
  assert.equal(inCohort(["10A"], "10A"), true);
  assert.equal(inCohort(["10A", "10B"], "10B"), true);
  assert.equal(inCohort(["10A"], "10B"), false);
  assert.equal(inCohort(["10A"], "10a"), false, "case-sensitive, like profiles.class_section");
  assert.equal(inCohort(["10A"], null), false);
});
