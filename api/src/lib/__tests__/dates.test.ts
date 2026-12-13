import { test } from "node:test";
import assert from "node:assert/strict";

import { dailySets, questions } from "@stemreach/core/db/schema";
import { render } from "../../test-spy.js";
import { answeredDaySql, isLateSql, localDayOf, localDayStart } from "../dates.js";

test("SQL fragments: a 23:30 UTC instant buckets by the school's zone, not UTC", () => {
  // 2026-10-03T23:30Z is 2026-10-04 05:00 in Asia/Kolkata (+05:30) but still 2026-10-03 in UTC.
  // The route relies on Postgres evaluating `created_at AT TIME ZONE $tz`; assert the zone is a bound
  // parameter of that expression (the grouping itself runs in Postgres and needs a staging smoke test).
  const kolkata = render(localDayOf(questions.createdAt, "Asia/Kolkata"));
  const utc = render(localDayOf(questions.createdAt, "UTC"));
  assert.match(kolkata.sql, /to_char\(.*at time zone \$1, 'YYYY-MM-DD'\)/);
  assert.deepEqual(kolkata.params, ["Asia/Kolkata"]);
  assert.deepEqual(utc.params, ["UTC"]);

  const start = render(localDayStart("2026-10-04", "Asia/Kolkata"));
  assert.match(start.sql, /::timestamp at time zone/);
  assert.deepEqual(start.params, ["2026-10-04", "Asia/Kolkata"]);
});

test("answeredDaySql / isLateSql: late = answered day in the school zone after the set's date (one definition)", () => {
  const day = render(answeredDaySql("Asia/Kolkata"));
  assert.match(day.sql, /\("submissions"\."answered_at" at time zone \$1\)::date/);
  assert.deepEqual(day.params, ["Asia/Kolkata"]);

  const byDate = render(isLateSql("Asia/Kolkata", "2026-12-01"));
  assert.match(byDate.sql, /\("submissions"\."answered_at" at time zone \$1\)::date > \$2::date/);
  assert.deepEqual(byDate.params, ["Asia/Kolkata", "2026-12-01"]);

  const byColumn = render(isLateSql("UTC", dailySets.setDate));
  assert.match(byColumn.sql, /::date > "daily_sets"\."set_date"/);
  assert.deepEqual(byColumn.params, ["UTC"]);
});
