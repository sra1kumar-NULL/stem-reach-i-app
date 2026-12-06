/**
 * Practice routes (feedback round D, ADR-0003). spyDb answers queries in
 * order; the order is documented on each route in practice.ts. Semantics that
 * depend on SQL (cohort filter, joins) are covered by api.integration.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { addDaysIso, todayInTz } from "@stemreach/core";
import { fakeCtx, harness, STUDENT_ID } from "../../test-utils.js";
import { render, spyDb } from "../../test-spy.js";
import { FailureLimiter } from "../../lib/rate-limit.js";
import * as practice from "../practice.js";

const TZ = "Asia/Kolkata";
const today = todayInTz(TZ);
const past = addDaysIso(today, -3);
const older = addDaysIso(today, -4);
const SET = "55555555-5555-4555-8555-555555555551";
const SET2 = "55555555-5555-4555-8555-555555555552";
const SEC = "44444444-4444-4444-8444-444444444444";
const Q1 = "33333333-3333-4333-8333-333333333331";
const Q2 = "33333333-3333-4333-8333-333333333332";
const Q3 = "33333333-3333-4333-8333-333333333333";

const qrow = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  sectionId: SEC,
  qtype: "mcq",
  language: "en",
  difficulty: "medium",
  questionText: `Question ${id.slice(-1)}?`,
  options: ["a", "b", "c", "d"],
  correctOption: 2,
  answer: null,
  explanation: "because",
  hint: null,
  enabled: true,
  status: "published",
  createdBy: null,
  createdAt: new Date("2026-10-01T00:00:00Z"),
  editedAt: null,
  updatedBy: null,
  ...over,
});

const joined = { createdAt: new Date(`${addDaysIso(today, -30)}T12:00:00Z`) };

function app(results: unknown[][], opts: { role?: "student" | "teacher"; limiter?: FailureLimiter } = {}) {
  const spy = spyDb(results);
  const routes = practice.routes(fakeCtx(spy.db, { timezone: TZ }), opts.limiter);
  return { spy, http: harness(routes, opts.role ?? "student", undefined, { ...joined, classSection: "10A" }) };
}

const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// GET /day/:id and POST /attempts reads: set (class-filtered), set sections, today's sections, answered,
// servable questions of the day's topics (targets and missed both come from this one read).
const dayResults = (setDate = past): unknown[][] => [
  [{ id: SET, setDate }],
  [{ id: SEC }],
  [],
  [{ question: qrow(Q1), isCorrect: true }],
  [qrow(Q1), qrow(Q2), qrow(Q3, { correctOption: 1 })],
];

test("GET /days summarizes each day and pages with limit + 1", async () => {
  const { http } = app([
    [
      { id: SET, date: past },
      { id: SET2, date: older },
    ],
    [{ dailySetId: SET, sectionId: SEC }],
    [],
    [{ sectionId: SEC, count: 7 }],
    [{ dailySetId: SET, sectionId: SEC, n: 2 }],
    [{ dailySetId: SET, n: 1 }],
  ]);
  const res = await http.request("/days?limit=1");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    days: [{ daily_set_id: SET, date: past, answered: 2, total: 5, missed: 3, practiced: 1 }],
    next_before: past,
  });
});

test("GET /days: no extra row means no next page; no sets means an empty list", async () => {
  const one = app([[{ id: SET, date: past }], [], [], [], [], []]);
  assert.equal(((await (await one.http.request("/days")).json()) as { next_before: unknown }).next_before, null);
  const none = app([[]]);
  assert.deepEqual(await (await none.http.request("/days")).json(), { days: [], next_before: null });
});

test("GET /days rejects limit=61 and an impossible before date", async () => {
  assert.equal((await app([]).http.request("/days?limit=61")).status, 400);
  assert.equal((await app([]).http.request("/days?before=2026-02-30")).status, 400);
});

test("GET /days is students only", async () => {
  assert.equal((await app([], { role: "teacher" }).http.request("/days")).status, 403);
});

test("GET /days/:id lists answered then missed questions, never the answer key", async () => {
  const { http } = app(dayResults());
  const res = await http.request(`/days/${SET}`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { daily_set_id: string; date: string; questions: Record<string, unknown>[] };
  assert.equal(body.date, past);
  assert.deepEqual(
    body.questions.map((q) => [q.id, q.status]),
    [
      [Q1, "correct"],
      [Q2, "missed"],
      [Q3, "missed"],
    ],
  );
  for (const q of body.questions) {
    assert.equal("correct_option" in q, false);
    assert.equal("explanation" in q, false);
  }
});

test("GET /days/:id: a topic also in today's set lists nothing, answered questions included (no answer lookup)", async () => {
  const results = dayResults();
  results[2] = [{ id: SEC }];
  const res = await app(results).http.request(`/days/${SET}`);
  assert.deepEqual(((await res.json()) as { questions: unknown[] }).questions, []);
  const again = dayResults();
  again[2] = [{ id: SEC }];
  const attempt = await app(again).http.request("/attempts", post({ question_id: Q1, daily_set_id: SET, selected_option: 2 }));
  assert.equal(attempt.status, 400);
});

test("GET /days/:id: an answer to a question no longer served still counts, but is not listed", async () => {
  const results = dayResults();
  results[3] = [{ question: qrow(Q1), isCorrect: true, servable: false }];
  results[4] = [qrow(Q2), qrow(Q3)];
  const res = await app(results).http.request(`/days/${SET}`);
  const qs = ((await res.json()) as { questions: { id: string; status: string }[] }).questions;
  // Target = min(5, 2 servable) = 2; the old answer still counts, so 1 missed (not 2), and it is not listed.
  assert.deepEqual(
    qs.map((q) => [q.id, q.status]),
    [[Q2, "missed"]],
  );
});

test("GET /days counts every answer of the day, servable or not (switching STEMRI off never un-completes a day)", async () => {
  const { spy, http } = app([[{ id: SET, date: past }], [{ dailySetId: SET, sectionId: SEC }], [], [{ sectionId: SEC, count: 7 }], [], []]);
  assert.equal((await http.request("/days")).status, 200);
  const answeredWhere = render(spy.wheres[spy.wheres.length - 2] as never).sql;
  assert.ok(answeredWhere.includes('"submissions"."student_id"'), answeredWhere);
  assert.ok(!answeredWhere.includes("include_default"), answeredWhere);
});

test("GET /days/:id: today's set, an unknown set or a bad uuid", async () => {
  assert.equal((await app(dayResults(today)).http.request(`/days/${SET}`)).status, 404);
  assert.equal((await app([[]]).http.request(`/days/${SET}`)).status, 404);
  assert.equal((await app([]).http.request("/days/not-a-uuid")).status, 400);
});

test("GET /days: topics also in today's set are left out of the day's counts", async () => {
  const { http } = app([
    [{ id: SET, date: past }],
    [{ dailySetId: SET, sectionId: SEC }],
    [{ id: SEC }],
    [{ sectionId: SEC, count: 7 }],
    [{ dailySetId: SET, sectionId: SEC, n: 2 }],
    [],
  ]);
  const body = (await (await http.request("/days")).json()) as { days: { total: number; missed: number; answered: number }[] };
  assert.deepEqual(body.days.map((d) => [d.total, d.answered, d.missed]), [[0, 0, 0]]);
});

test("POST /attempts grades an MCQ and writes exactly one practice row, nothing else", async () => {
  const { spy, http } = app(dayResults());
  const res = await http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, selected_option: 2 }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { is_correct: true, correct_option: 2, explanation: "because" });
  assert.equal(spy.values.length, 1);
  assert.deepEqual(spy.values[0]!.args, {
    studentId: STUDENT_ID,
    questionId: Q2,
    dailySetId: SET,
    selectedOption: 2,
    selfEval: null,
    isCorrect: true,
  });
  assert.equal(spy.sets.length, 0);
  assert.equal(spy.transactions, 0);
});

test("POST /attempts: a wrong answer is graded wrong", async () => {
  const { http } = app(dayResults());
  const res = await http.request("/attempts", post({ question_id: Q3, daily_set_id: SET, selected_option: 2 }));
  assert.deepEqual(await res.json(), { is_correct: false, correct_option: 1, explanation: "because" });
});

test("POST /attempts on today's set is 409 practice_today", async () => {
  const { spy, http } = app(dayResults(today));
  const res = await http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, selected_option: 2 }));
  assert.equal(res.status, 409);
  assert.equal(((await res.json()) as { error: { code: string } }).error.code, "practice_today");
  assert.equal(spy.values.length, 0);
});

test("POST /attempts: a question not in that day is 400; an unknown set 404; a teacher 403", async () => {
  const other = "33333333-3333-4333-8333-333333333339";
  const r1 = await app(dayResults()).http.request("/attempts", post({ question_id: other, daily_set_id: SET, selected_option: 2 }));
  assert.equal(r1.status, 400);
  const r2 = await app([[]]).http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, selected_option: 2 }));
  assert.equal(r2.status, 404);
  const r3 = await app([], { role: "teacher" }).http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, selected_option: 2 }));
  assert.equal(r3.status, 403);
});

test("POST /attempts: an MCQ answered with self_eval is 400", async () => {
  const res = await app(dayResults()).http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, self_eval: "good" }));
  assert.equal(res.status, 400);
});

test("POST /attempts: the 301st attempt in an hour is 429 with Retry-After", async () => {
  assert.equal(practice.ATTEMPTS_PER_HOUR, 300);
  const limiter = new FailureLimiter({ max: practice.ATTEMPTS_PER_HOUR, windowMs: 3_600_000 });
  for (let i = 0; i < 300; i++) limiter.recordFailure(STUDENT_ID);
  const { spy, http } = app(dayResults(), { limiter });
  const res = await http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, selected_option: 2 }));
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("Retry-After")) > 0);
  assert.equal(spy.values.length, 0);
});

test("POST /attempts: every attempt counts toward the cap (two allowed, the third is 429)", async () => {
  const limiter = new FailureLimiter({ max: 2, windowMs: 3_600_000 });
  for (let i = 0; i < 2; i++) {
    const ok = await app(dayResults(), { limiter }).http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, selected_option: 2 }));
    assert.equal(ok.status, 200, `attempt ${i + 1}`);
  }
  const { spy, http } = app(dayResults(), { limiter });
  const res = await http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, selected_option: 2 }));
  assert.equal(res.status, 429);
  assert.equal(((await res.json()) as { error: { code: string } }).error.code, "too_many_attempts");
  assert.equal(spy.values.length, 0);
});

test("POST /attempts stores a flashcard's exact grade (no legacy mapping in practice)", async () => {
  const card = qrow(Q2, { qtype: "flashcard", options: null, correctOption: null, answer: "the answer" });
  const results = dayResults();
  results[4] = [qrow(Q1), card];
  const { spy, http } = app(results);
  const res = await http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, self_eval: "hard" }));
  assert.equal(res.status, 200);
  assert.deepEqual(spy.values[0]!.args, { studentId: STUDENT_ID, questionId: Q2, dailySetId: SET, selectedOption: null, selfEval: "hard", isCorrect: false });
});
