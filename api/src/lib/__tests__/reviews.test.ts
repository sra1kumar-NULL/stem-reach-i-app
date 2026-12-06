/**
 * The servable rule (feedback round C): rendered SQL proves the STEMRI switch
 * is part of every serve/count filter. fakeDb ignores SQL, so this is the unit
 * guard; api.integration.test.ts proves the semantics on Postgres.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { render } from "../../test-spy.js";
import { isDefaultBank, servableBaseWhere, servableJoin, servableWhere } from "../reviews.js";

const has = (sqlText: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(sqlText.includes(p), `expected SQL to contain ${p}\n${sqlText}`);
};

test("isDefaultBank is created_by IS NULL", () => {
  assert.equal(render(isDefaultBank()).sql, '"questions"."created_by" is null');
});

test("servableBaseWhere: enabled, published, and STEMRI only in topics that include it (uncorrelated subquery)", () => {
  const { sql } = render(servableBaseWhere());
  has(sql, '"questions"."enabled"', '"questions"."status"', '"questions"."created_by" is null', '"questions"."section_id" in (select', '"include_default"');
});

test("servableBaseWhere: the STEMRI branch is exactly 'teacher-written OR the topic includes STEMRI'", () => {
  const { sql, params } = render(servableBaseWhere());
  assert.ok(
    sql.includes('(not "questions"."created_by" is null or "questions"."section_id" in (select "sections"."id" from "sections" where "sections"."include_default"))'),
    sql,
  );
  assert.ok(sql.startsWith('(("questions"."enabled" = $1 and "questions"."status" = $2) and '), sql);
  assert.deepEqual(params, [true, "published"]);
});

test("servableJoin: same rule, reading the joined section's switch", () => {
  const { sql } = render(servableJoin());
  assert.ok(sql.includes('(not "questions"."created_by" is null or "sections"."include_default")'), sql);
});

test("servableWhere adds the language filter on top of the base rule", () => {
  const { sql } = render(servableWhere("en"));
  has(sql, '"include_default"', '"questions"."language"');
});

test("servableJoin uses the joined section's switch directly", () => {
  const { sql } = render(servableJoin());
  has(sql, '"questions"."section_id" = "sections"."id"', '"questions"."created_by" is null', '"sections"."include_default"');
});
