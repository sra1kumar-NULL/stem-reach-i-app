import { test } from "node:test";
import assert from "node:assert/strict";

import { addDaysIso, PENDING_DAYS } from "@stemreach/core";
import type { questions } from "@stemreach/core/db/schema";
import { classifyWindow, dayMissed, inPendingWindow, pendingUntil, pickMissed, practiceEligibility, practiceSections, withAnswer } from "../practice.js";

type Row = typeof questions.$inferSelect;
const row = (id: string, sectionId: string) => ({ id, sectionId }) as unknown as Row;

// Class (cohort) visibility is applied in SQL when the set is loaded (lib/cohort.ts cohortVisibleSql).
const elig = (o: Partial<Parameters<typeof practiceEligibility>[0]> = {}) =>
  practiceEligibility({ setDate: "2026-12-01", today: "2026-12-05", joinedOn: "2026-11-01", ...o });

test("practiceEligibility: a past day the student could see is ok", () => {
  assert.equal(elig(), "ok");
  assert.equal(elig({ setDate: "2026-11-01" }), "ok", "the day they joined counts");
  assert.equal(elig({ joinedOn: null }), "ok", "no known join date means no lower bound");
});

test("practiceEligibility: today is 'today' (its questions are on the feed)", () => {
  assert.equal(elig({ setDate: "2026-12-05" }), "today");
});

test("practiceEligibility: today's set before joining is not_found, not 'today'", () => {
  assert.equal(elig({ setDate: "2026-12-05", joinedOn: "2026-12-06" }), "not_found");
});

test("practiceEligibility: a future day or one before joining is not_found", () => {
  assert.equal(elig({ setDate: "2026-12-06" }), "not_found");
  assert.equal(elig({ joinedOn: "2026-12-02" }), "not_found");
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

test("practiceSections leaves out topics that are in today's set", () => {
  assert.deepEqual(practiceSections(["A", "B", "C"], new Set(["B"])), ["A", "C"]);
});

// ── classifyWindow (ADR-0004): pending questions over the whole 7-day window ──

const TODAY = "2026-12-10";
const ago = (n: number) => addDaysIso(TODAY, -n);
const pool = (section: string, n: number, prefix = section) => Array.from({ length: n }, (_, i) => row(`${prefix}${String(i).padStart(2, "0")}`, section));
type WinInput = Parameters<typeof classifyWindow<Row>>[0];
const classify = (o: Partial<WinInput> & Pick<WinInput, "days">) =>
  classifyWindow<Row>({ today: TODAY, onFeedToday: new Set(), pool: [], seen: new Set(), answeredBySet: new Map(), ...o });
const ids = (qs: readonly Row[]) => qs.map((q) => q.id);
const counts = (d: { answered: number; pending: number; missed: number; total: number }) => [d.answered, d.pending, d.missed, d.total];

test("inPendingWindow: open while 0 < today - set_date <= PENDING_DAYS; pendingUntil = set_date + 7", () => {
  assert.equal(PENDING_DAYS, 7);
  assert.equal(inPendingWindow(ago(0), TODAY), false, "today is the feed, not pending");
  assert.equal(inPendingWindow(ago(1), TODAY), true);
  assert.equal(inPendingWindow(ago(7), TODAY), true);
  assert.equal(inPendingWindow(ago(8), TODAY), false);
  assert.equal(inPendingWindow(addDaysIso(TODAY, 1), TODAY), false, "a future day is never pending");
  assert.equal(pendingUntil(ago(7)), TODAY);
});

test("classifyWindow: day 0 is left out, day 7 is pending, day 8 is all missed; oldest day first", () => {
  const days = classify({
    days: [
      { id: "D0", date: ago(0), sections: ["A"] },
      { id: "D7", date: ago(7), sections: ["B"] },
      { id: "D8", date: ago(8), sections: ["C"] },
    ],
    pool: [...pool("A", 5), ...pool("B", 5), ...pool("C", 5)],
  });
  assert.deepEqual(
    days.map((d) => [d.id, d.inWindow]),
    [
      ["D8", false],
      ["D7", true],
    ],
  );
  assert.deepEqual(counts(days[1]!), [0, 5, 0, 5]);
  assert.deepEqual(ids(days[1]!.pendingQuestions), ids(pool("B", 5)));
  assert.deepEqual(counts(days[0]!), [0, 0, 5, 5]);
  assert.deepEqual(days[0]!.pendingQuestions, []);
});

test("classifyWindow: pending = the next unseen questions by pool order; answered ones count toward the target", () => {
  const [d] = classify({
    days: [{ id: "D", date: ago(2), sections: ["A"] }],
    pool: pool("A", 8),
    seen: new Set(["A00", "A02", "A03"]), // A00 answered in D, A02 practised, A03 answered in another set
    answeredBySet: new Map([["D", [row("A00", "A")]]]),
  });
  assert.deepEqual(counts(d!), [1, 4, 0, 5]);
  assert.deepEqual(ids(d!.pendingQuestions), ["A01", "A04", "A05", "A06"]);
});

test("classifyWindow: too few unseen questions -> the shortfall is missed", () => {
  const [d] = classify({ days: [{ id: "D", date: ago(1), sections: ["A"] }], pool: pool("A", 5), seen: new Set(["A00", "A01", "A02"]) });
  assert.deepEqual(counts(d!), [0, 2, 3, 5]);
});

test("classifyWindow: two days sharing a topic — pool 10 keeps both answerable, pool 5 leaves the newer day missed", () => {
  const two = (n: number) =>
    classify({
      days: [
        { id: "NEW", date: ago(1), sections: ["A"] },
        { id: "OLD", date: ago(3), sections: ["A"] },
      ],
      pool: pool("A", n),
    });
  const [old10, new10] = two(10);
  assert.deepEqual([old10!.id, counts(old10!)], ["OLD", [0, 5, 0, 5]]);
  assert.deepEqual([new10!.id, counts(new10!)], ["NEW", [0, 5, 0, 5]]);
  assert.deepEqual(ids(old10!.pendingQuestions), ["A00", "A01", "A02", "A03", "A04"], "the older day (expires first) gets the first ones");
  const [old5, new5] = two(5);
  assert.deepEqual(counts(old5!), [0, 5, 0, 5]);
  assert.deepEqual(counts(new5!), [0, 0, 5, 5]);
});

test("classifyWindow: a question is never pending on two days; per topic, pending never exceeds the unseen pool", () => {
  const days = classify({
    days: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `D${n}`, date: ago(n), sections: n % 2 ? ["A", "B"] : ["A"] })),
    pool: [...pool("A", 12), ...pool("B", 7)],
    seen: new Set(["A03", "B01"]),
  });
  const all = days.flatMap((d) => ids(d.pendingQuestions));
  assert.equal(new Set(all).size, all.length, "no id repeats");
  assert.equal(all.filter((id) => id.startsWith("A")).length, 11, "12 in A minus 1 seen");
  assert.equal(all.filter((id) => id.startsWith("B")).length, 6, "7 in B minus 1 seen");
  assert.ok(!all.includes("A03") && !all.includes("B01"));
});

test("classifyWindow: a topic on today's feed is left out of every past day", () => {
  const [d] = classify({
    days: [{ id: "D", date: ago(2), sections: ["A", "B"] }],
    pool: [...pool("A", 5), ...pool("B", 5)],
    onFeedToday: new Set(["A"]),
    answeredBySet: new Map([["D", [row("A00", "A")]]]),
  });
  assert.deepEqual(counts(d!), [0, 5, 0, 5]);
  assert.ok(ids(d!.pendingQuestions).every((id) => id.startsWith("B")));
  assert.deepEqual(d!.sections, ["B"]);
});

test("classifyWindow: after a language change the target and pending come from the rebuilt pool; old answers still count", () => {
  // Answered 3 English questions that day; the student now reads Kannada and the topic has 2 Kannada questions.
  const [d] = classify({
    days: [{ id: "D", date: ago(2), sections: ["A"] }],
    pool: pool("A", 2, "KN"),
    seen: new Set(["EN0", "EN1", "EN2"]),
    answeredBySet: new Map([["D", [row("EN0", "A"), row("EN1", "A"), row("EN2", "A")]]]),
  });
  assert.deepEqual(counts(d!), [2, 0, 0, 2]);
  const [d2] = classify({
    days: [{ id: "D", date: ago(2), sections: ["A"] }],
    pool: pool("A", 4, "KN"),
    seen: new Set(["EN0"]),
    answeredBySet: new Map([["D", [row("EN0", "A")]]]),
  });
  assert.deepEqual(counts(d2!), [1, 3, 0, 4]);
  assert.deepEqual(ids(d2!.pendingQuestions), ["KN00", "KN01", "KN02"]);
});

test("classifyWindow: answered + pending + missed = total on every day", () => {
  const days = classify({
    days: [0, 1, 2, 3, 5, 7, 8, 12].map((n) => ({ id: `D${n}`, date: ago(n), sections: n % 3 === 0 ? ["A", "B", "Z"] : ["B"] })),
    pool: [...pool("A", 6), ...pool("B", 9)],
    seen: new Set(["A01", "B02", "B03"]),
    answeredBySet: new Map([
      ["D3", [row("A01", "A"), row("B02", "B"), row("X9", "Q")]],
      ["D12", [row("B03", "B")]],
    ]),
  });
  assert.equal(days.length, 7);
  for (const d of days) assert.equal(d.answered + d.pending + d.missed, d.total, d.id);
  assert.equal(days.find((d) => d.id === "D3")!.targets.get("Z") ?? 0, 0, "a topic with no servable questions has target 0");
});

test("dayMissed: in the window, the shortfall from questions not pending on that day; outside, exactly pickMissed", () => {
  const a = pool("A", 5);
  const [old5, new5] = classify({
    days: [
      { id: "NEW", date: ago(1), sections: ["A"] },
      { id: "OLD", date: ago(3), sections: ["A"] },
    ],
    pool: a,
  });
  assert.deepEqual(dayMissed(old5!, a, new Set()), [], "nothing missed while all 5 are pending");
  assert.deepEqual(ids(dayMissed(new5!, a, new Set())), ids(a), "the newer day's 5 are missed (pending on the older day)");

  const [outside] = classify({ days: [{ id: "OUT", date: ago(9), sections: ["A"] }], pool: a, answeredBySet: new Map([["OUT", [row("A00", "A")]]]) });
  const answeredIds = new Set(["A00"]);
  assert.deepEqual(
    ids(dayMissed(outside!, a, answeredIds)),
    ids(pickMissed(outside!.targets, new Map([["A", 1]]), a.filter((q) => !answeredIds.has(q.id)))),
  );
});

test("withAnswer: a late answer moves the question from pending to answered on its day and leaves other days alone", () => {
  const input: WinInput = {
    today: TODAY,
    onFeedToday: new Set(),
    days: [
      { id: "NEW", date: ago(1), sections: ["A"] },
      { id: "OLD", date: ago(3), sections: ["A"] },
    ],
    pool: pool("A", 12),
    seen: new Set(),
    answeredBySet: new Map(),
  };
  const [oldBefore, newBefore] = classifyWindow(input);
  const after = classifyWindow(withAnswer(input, "OLD", row("A02", "A")));
  assert.deepEqual(counts(after[0]!), [1, 4, 0, 5]);
  assert.deepEqual(ids(after[0]!.pendingQuestions), ids(oldBefore!.pendingQuestions).filter((id) => id !== "A02"));
  assert.deepEqual(ids(after[1]!.pendingQuestions), ids(newBefore!.pendingQuestions), "the newer day keeps its list");
  assert.ok(after.every((d) => !ids(d.pendingQuestions).includes("A02")));
  assert.equal(input.seen.size, 0, "the input is not mutated");
});

test("classifyWindow outside the window: per-topic clamp (one topic over target, one under), as ADR-0003's day list", () => {
  const [d] = classify({
    days: [{ id: "S1", date: ago(10), sections: ["A", "B"] }],
    pool: [...pool("A", 8), ...pool("B", 6)],
    answeredBySet: new Map([["S1", ["x1", "x2", "x3", "x4", "x5", "x6", "x7"].map((id) => row(id, "A"))]]),
  });
  assert.deepEqual(counts(d!), [5, 0, 5, 10]);
  assert.equal(d!.date, ago(10));
});

test("classifyWindow: topics with no servable questions count 0; a day with no topics is all zeros; an answer repeated in one set counts once", () => {
  const days = classify({
    days: [
      { id: "S2", date: ago(9), sections: ["A", "Z"] },
      { id: "S1", date: ago(10), sections: [] },
    ],
    pool: pool("A", 3),
    answeredBySet: new Map([["S2", [row("A00", "A"), row("A00", "A")]]]),
  });
  assert.deepEqual(
    days.map((d) => [d.id, ...counts(d)]),
    [
      ["S1", 0, 0, 0, 0],
      ["S2", 1, 0, 2, 3],
    ],
  );
});

test("dayMissed prefers questions not pending anywhere: an old day sharing a topic with a window day lists the free ones first", () => {
  const a = pool("A", 7);
  const [old, recent] = classify({
    days: [
      { id: "RECENT", date: ago(3), sections: ["A"] },
      { id: "OLD", date: ago(9), sections: ["A"] },
    ],
    pool: a,
  });
  assert.deepEqual(ids(recent!.pendingQuestions), ["A00", "A01", "A02", "A03", "A04"]);
  const pendingAnywhere = new Set(ids(recent!.pendingQuestions));
  const missed = dayMissed(old!, a, new Set(), pendingAnywhere);
  assert.deepEqual(ids(missed), ["A05", "A06", "A00", "A01", "A02"], "free ones first, then pool order");
  assert.equal(missed.length, old!.missed, "the list still matches the missed count");
});

test("dayMissed never lists a question that is pending on the same day; a day view lists each id once", () => {
  const p = [row("q1", "A"), row("q2", "A"), row("q3", "A")];
  const [d] = classify({ days: [{ id: "D", date: ago(2), sections: ["A"] }], pool: p, seen: new Set(["q3"]) });
  assert.deepEqual(ids(d!.pendingQuestions), ["q1", "q2"]);
  assert.equal(d!.missed, 1);
  // The same-day rule holds on its own, without the "pending anywhere" ordering.
  assert.deepEqual(ids(dayMissed(d!, p, new Set())), ["q3"]);
  const missed = dayMissed(d!, p, new Set(), new Set(ids(d!.pendingQuestions)));
  assert.deepEqual(ids(missed), ["q3"]);
  const listed = [...ids(d!.pendingQuestions), ...ids(missed)];
  assert.equal(new Set(listed).size, listed.length);
});
