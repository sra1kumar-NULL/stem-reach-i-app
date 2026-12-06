import { test } from "node:test";
import assert from "node:assert/strict";

import { inCohort } from "../cohort.js";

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

// A real Drizzle builder (the pool is lazy: nothing connects) so the SQL twin renders.
import { makeDb } from "@stemreach/core/db/client";
import { render } from "../../test-spy.js";
import { cohortVisibleSql } from "../cohort.js";

const db = makeDb("postgres://render-only@127.0.0.1:1/none");

test("cohortVisibleSql: a student with a class sees unrestricted sets and their own class's sets", () => {
  const { sql, params } = render(cohortVisibleSql(db, "10A"));
  assert.match(sql, /not exists \(select 1 from "daily_set_cohorts" where "daily_set_cohorts"."daily_set_id" = "daily_sets"."id"\)/);
  assert.match(sql, /or exists \(select 1 from "daily_set_cohorts" where \("daily_set_cohorts"."daily_set_id" = "daily_sets"."id" and "daily_set_cohorts"."class_section" = \$1\)\)/);
  assert.deepEqual(params, ["10A"]);
});

test("cohortVisibleSql: a student with no class sees only unrestricted sets", () => {
  const { sql } = render(cohortVisibleSql(db, null));
  assert.ok(sql.startsWith("not exists") && !sql.includes("class_section"), sql);
});
