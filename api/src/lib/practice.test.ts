import { test } from "node:test";
import assert from "node:assert/strict";

import type { questions } from "@stemreach/core/db/schema";
import { pickMissed, practiceEligibility, summarizeDays } from "./practice.js";

type Row = typeof questions.$inferSelect;
const row = (id: string, sectionId: string) => ({ id, sectionId }) as unknown as Row;

const elig = (o: Partial<Parameters<typeof practiceEligibility>[0]> = {}) =>
  practiceEligibility({ setDate: "2026-12-01", today: "2026-12-05", joinedOn: "2026-11-01", cohorts: [], classSection: "10A", ...o });

test("practiceEligibility: a past day the student could see is ok", () => {
  assert.equal(elig(), "ok");
  assert.equal(elig({ setDate: "2026-11-01" }), "ok", "the day they joined counts");
  assert.equal(elig({ cohorts: ["10A"] }), "ok");
});

test("practiceEligibility: today is 'today' (its questions are on the feed)", () => {
  assert.equal(elig({ setDate: "2026-12-05" }), "today");
});

test("practiceEligibility: today's set for another class or before joining is not_found, not 'today'", () => {
  assert.equal(elig({ setDate: "2026-12-05", cohorts: ["10B"] }), "not_found");
  assert.equal(elig({ setDate: "2026-12-05", joinedOn: "2026-12-06" }), "not_found");
});

test("practiceEligibility: future, before joining, or another class is not_found", () => {
  assert.equal(elig({ setDate: "2026-12-06" }), "not_found");
  assert.equal(elig({ joinedOn: "2026-12-02" }), "not_found");
  assert.equal(elig({ cohorts: ["10B"] }), "not_found");
  assert.equal(elig({ cohorts: ["10B"], classSection: null }), "not_found");
});

test("summarizeDays: per-section clamp (one section over target, one under)", () => {
  const [d] = summarizeDays(
    [{ id: "S1", date: "2026-12-01" }],
    new Map([["S1", ["A", "B"]]]),
    new Map([["A", 5], ["B", 5]]),
    new Map([["S1:A", 7]]),
    new Map([["S1", 2]]),
  );
  assert.deepEqual(
    { total: d!.total, answered: d!.answered, missed: d!.missed, practiced: d!.practiced },
    { total: 10, answered: 5, missed: 5, practiced: 2 },
  );
  assert.equal(d!.daily_set_id, "S1");
  assert.equal(d!.date, "2026-12-01");
});

test("summarizeDays: keeps order; sections with no servable questions count 0; missing maps mean 0", () => {
  const days = summarizeDays(
    [{ id: "S2", date: "2026-12-02" }, { id: "S1", date: "2026-12-01" }],
    new Map([["S2", ["A", "Z"]], ["S1", []]]),
    new Map([["A", 3]]),
    new Map(),
    new Map(),
  );
  assert.deepEqual(days.map((d) => [d.daily_set_id, d.total, d.answered, d.missed, d.practiced]), [
    ["S2", 3, 0, 3, 0],
    ["S1", 0, 0, 0, 0],
  ]);
});

test("pickMissed fills remaining targets in pool order", () => {
  const pool = [row("q1", "A"), row("q2", "A"), row("q3", "B"), row("q4", "A")];
  const picked = pickMissed(new Map([["A", 3], ["B", 1]]), new Map([["A", 1]]), pool);
  assert.deepEqual(picked.map((q) => q.id), ["q1", "q2", "q3"]);
});

test("pickMissed is capped (default MAX_QUEUE, or the given cap)", () => {
  const pool = Array.from({ length: 40 }, (_, i) => row(`q${i}`, `S${i % 8}`));
  const targets = new Map(Array.from({ length: 8 }, (_, i) => [`S${i}`, 5] as [string, number]));
  assert.equal(pickMissed(targets, new Map(), pool).length, 30);
  assert.equal(pickMissed(new Map([["A", 3]]), new Map(), [row("q1", "A"), row("q2", "A"), row("q3", "A")], 2).length, 2);
});

test("pickMissed: a section already at its target contributes nothing", () => {
  assert.deepEqual(pickMissed(new Map([["A", 2]]), new Map([["A", 2]]), [row("q1", "A")]), []);
});

test("summarizeDays: sections also in today's set are left out entirely (they are on the feed)", () => {
  const [d] = summarizeDays(
    [{ id: "S1", date: "2026-12-01" }],
    new Map([["S1", ["A", "B"]]]),
    new Map([["A", 5], ["B", 5]]),
    new Map([["S1:A", 2], ["S1:B", 1]]),
    new Map(),
    new Set(["A"]),
  );
  assert.deepEqual({ total: d!.total, answered: d!.answered, missed: d!.missed }, { total: 5, answered: 1, missed: 4 });
});
