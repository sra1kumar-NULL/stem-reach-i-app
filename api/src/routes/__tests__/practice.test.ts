/**
 * Practice routes (ADR-0003) and pending questions on the day list and day
 * view (ADR-0004). spyDb answers queries in order; the order is documented on
 * loadWindow (lib/past-days.ts) and on each route. Semantics that depend on
 * SQL (cohort filter, joins) are covered by api.integration.test.ts.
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
// Outside the 7-day window: practice only, everything not answered is missed (ADR-0003).
const past = addDaysIso(today, -9);
const older = addDaysIso(today, -10);
// Inside the window: unanswered questions are pending (ADR-0004).
const recent = addDaysIso(today, -3);
const recentOlder = addDaysIso(today, -5);
const SET = "55555555-5555-4555-8555-555555555551";
const SET2 = "55555555-5555-4555-8555-555555555552";
const SEC = "44444444-4444-4444-8444-444444444444";
const Q1 = "33333333-3333-4333-8333-333333333331";
const Q2 = "33333333-3333-4333-8333-333333333332";
const Q3 = "33333333-3333-4333-8333-333333333333";
const qid = (n: number) => `33333333-3333-4333-8333-3333333333${String(n).padStart(2, "0")}`;

const qrow = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  sectionId: SEC,
  qtype: "mcq",
  language: "en",
  difficulty: "medium",
  questionText: `Question ${id.slice(-2)}?`,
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

function app(results: unknown[][], opts: { role?: "student" | "teacher"; limiter?: FailureLimiter; readLimiter?: FailureLimiter } = {}) {
  const spy = spyDb(results);
  const routes = practice.routes(fakeCtx(spy.db, { timezone: TZ }), opts.limiter, opts.readLimiter);
  return { spy, http: harness(routes, opts.role ?? "student", undefined, { ...joined, classSection: "10A" }) };
}

const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const answer = (setId: string, questionId: string) => ({ dailySetId: setId, questionId, sectionId: SEC });

/**
 * loadWindow reads, in order: window sets, set sections, today's sections, the
 * servable pool, the student's answers in those topics (in a loaded set or on
 * a pool question), their practice attempts on pool questions. Pool, answers
 * and attempts are skipped when no topic counts.
 */
type Win = { windowSets?: unknown[]; links?: unknown[]; onFeed?: unknown[]; pool?: unknown[]; answers?: unknown[]; attempts?: unknown[] };
const windowReads = (w: Win): unknown[][] => [w.windowSets ?? [], w.links ?? [], w.onFeed ?? [], w.pool ?? [], w.answers ?? [], w.attempts ?? []];

const labelRow = { id: SEC, section_no: "12.1", name: "Fields", chapter: "Magnetism", subject: "physics" };
const answeredRow = (id: string, over: Record<string, unknown> = {}) => ({
  question: qrow(id),
  isCorrect: true,
  selectedOption: 2,
  selfEval: null,
  servable: true,
  late: false,
  ...over,
});

// GET /days/:id and POST /attempts on a day OUTSIDE the window: the set, loadWindow, the day's answers.
const dayResults = (setDate = past, w: Win = {}): unknown[][] => [
  [{ id: SET, setDate }],
  ...windowReads({
    links: [{ dailySetId: SET, sectionId: SEC }],
    pool: [qrow(Q1), qrow(Q2), qrow(Q3, { correctOption: 1 })],
    answers: [answer(SET, Q1)],
    ...w,
  }),
  [answeredRow(Q1)],
];

test("GET /days summarizes each day and pages with limit + 1", async () => {
  const { http } = app([
    [
      { id: SET, date: past },
      { id: SET2, date: older },
    ],
    ...windowReads({
      links: [{ dailySetId: SET, sectionId: SEC }],
      pool: [1, 2, 3, 4, 5, 6, 7].map((n) => qrow(qid(n))),
      answers: [answer(SET, qid(1)), answer(SET, qid(2))],
    }),
    [{ dailySetId: SET, n: 1 }],
  ]);
  const res = await http.request("/days?limit=1");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    days: [{ daily_set_id: SET, date: past, answered: 2, total: 5, missed: 3, pending: 0, practiced: 1 }],
    next_before: past,
  });
});

test("GET /days: no extra row means no next page; no sets means an empty list", async () => {
  const one = app([[{ id: SET, date: past }], ...windowReads({}), []]);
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

test("GET /days/:id lists answered then missed questions, never the answer key before answering", async () => {
  const { http } = app(dayResults());
  const res = await http.request(`/days/${SET}`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { daily_set_id: string; date: string; pending_until: unknown; questions: Record<string, unknown>[] };
  assert.equal(body.date, past);
  assert.equal(body.pending_until, null, "outside the window nothing is pending");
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
    if (q.status === "missed") assert.equal("review" in q, false);
  }
});

test("GET /days/:id: a topic also in today's set lists nothing, answered questions included (no answer lookup)", async () => {
  // No counted topic: pool, answers and attempts are not read.
  const results = () => [[{ id: SET, setDate: past }], [], [{ dailySetId: SET, sectionId: SEC }], [{ id: SEC }], [answeredRow(Q1)]];
  const res = await app(results()).http.request(`/days/${SET}`);
  assert.deepEqual(((await res.json()) as { questions: unknown[] }).questions, []);
  const attempt = await app(results()).http.request("/attempts", post({ question_id: Q1, daily_set_id: SET, selected_option: 2 }));
  assert.equal(attempt.status, 400);
});

test("GET /days/:id: an answer to a question no longer served still counts, but is not listed", async () => {
  const results = dayResults(past, { pool: [qrow(Q2), qrow(Q3)] });
  results[results.length - 1] = [answeredRow(Q1, { servable: false })];
  const res = await app(results).http.request(`/days/${SET}`);
  const qs = ((await res.json()) as { questions: { id: string; status: string }[] }).questions;
  // Target = min(5, 2 servable) = 2; the old answer still counts, so 1 missed (not 2), and it is not listed.
  assert.deepEqual(
    qs.map((q) => [q.id, q.status]),
    [[Q2, "missed"]],
  );
});

test("GET /days counts every answer of the day, servable or not (switching STEMRI off never un-completes a day)", async () => {
  const { spy, http } = app([[{ id: SET, date: past }], ...windowReads({ links: [{ dailySetId: SET, sectionId: SEC }], pool: [qrow(Q1)] }), []]);
  assert.equal((await http.request("/days")).status, 200);
  // Cohort filters hold spy subqueries that cannot be rendered; skip them.
  const tryRender = (w: unknown) => {
    try {
      return render(w as never).sql;
    } catch {
      return "";
    }
  };
  const answersWhere = spy.wheres.map(tryRender).find((s) => s.includes('"submissions"."student_id"'));
  assert.ok(answersWhere, "the answers read filters by the student");
  assert.ok(!answersWhere.includes("include_default"), answersWhere);
});

test("loadWindow's history reads are bounded: answers by the loaded sets or the pool, attempts by the pool; the day list reads a narrow pool", async () => {
  const pool = [qrow(Q1), qrow(Q2)];
  const { spy, http } = app([[{ id: SET, date: past }], ...windowReads({ links: [{ dailySetId: SET, sectionId: SEC }], pool }), []]);
  assert.equal((await http.request("/days")).status, 200);
  const shapes = spy.selects.map((f) => (f ? Object.keys(f).sort().join(",") : "*"));
  assert.ok(shapes.includes("id,sectionId"), shapes.join(" | "));
  assert.ok(!shapes.includes("*"), "the day list only counts: no question content");
  const rendered = spy.wheres.map((w) => {
    try {
      return render(w as never);
    } catch {
      return { sql: "", params: [] as unknown[] };
    }
  });
  const answers = rendered.find((r) => r.sql.includes('"submissions"."student_id"'));
  assert.ok(answers);
  assert.match(answers.sql, /"submissions"\."daily_set_id" in \(\$\d+\) or "submissions"\."question_id" in \(\$\d+, \$\d+\)/, answers.sql);
  assert.ok([SET, Q1, Q2].every((id) => answers.params.includes(id)));
  const attempts = rendered.find((r) => r.sql.includes('"practice_attempts"."student_id"') && !r.sql.includes("daily_set_id"));
  assert.ok(attempts);
  assert.match(attempts.sql, /"practice_attempts"\."question_id" in \(\$\d+, \$\d+\)/, attempts.sql);
  assert.ok(!attempts.sql.includes("section_id"), "no longer every attempt in the topic");
});

test("the day view reads full pool rows (it renders the questions)", async () => {
  const { spy, http } = app(dayResults());
  assert.equal((await http.request(`/days/${SET}`)).status, 200);
  assert.ok(spy.selects.includes(undefined), "the pool is read as select()");
});

test("GET /days/:id: today's set, an unknown set or a bad uuid", async () => {
  assert.equal((await app(dayResults(today)).http.request(`/days/${SET}`)).status, 404);
  assert.equal((await app([[]]).http.request(`/days/${SET}`)).status, 404);
  assert.equal((await app([]).http.request("/days/not-a-uuid")).status, 400);
});

test("GET /days: topics also in today's set are left out of the day's counts", async () => {
  const { http } = app([[{ id: SET, date: past }], [], [{ dailySetId: SET, sectionId: SEC }], [{ id: SEC }], []]);
  const body = (await (await http.request("/days")).json()) as { days: { total: number; missed: number; answered: number; pending: number }[] };
  assert.deepEqual(
    body.days.map((d) => [d.total, d.answered, d.missed, d.pending]),
    [[0, 0, 0, 0]],
  );
});

// ── Pending questions inside the window (ADR-0004) ──────────────────────────

// Day `recent` (−3): 1 answered (Q1), 7 servable → target 5 → 4 pending. Q2 was practised (seen) so it is skipped.
const recentPool = [1, 2, 3, 4, 5, 6, 7].map((n) => qrow(qid(n)));
const recentWindow: Win = {
  windowSets: [{ id: SET, date: recent }],
  links: [{ dailySetId: SET, sectionId: SEC }],
  pool: recentPool,
  answers: [answer(SET, qid(1))],
  attempts: [{ questionId: qid(2) }],
};

test("GET /days/:id inside the window: answered (with review), then pending (no key, no review), then missed; pending_until and subject labels", async () => {
  const { http } = app([
    [{ id: SET, setDate: recent }],
    ...windowReads(recentWindow),
    [answeredRow(qid(1), { isCorrect: false, selectedOption: 0, late: true })],
    [labelRow],
  ]);
  const res = await http.request(`/days/${SET}`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    pending_until: string;
    sections: unknown[];
    questions: (Record<string, unknown> & { id: string; status: string })[];
  };
  assert.equal(body.pending_until, addDaysIso(recent, 7));
  assert.deepEqual(body.sections, [labelRow]);
  assert.deepEqual(
    body.questions.map((q) => [q.id, q.status]),
    [
      [qid(1), "wrong"],
      [qid(3), "pending"],
      [qid(4), "pending"],
      [qid(5), "pending"],
      [qid(6), "pending"],
    ],
  );
  assert.deepEqual(body.questions[0]!.review, { selected_option: 0, self_eval: null, correct_option: 2, explanation: "because", late: true });
  for (const q of body.questions.slice(1)) {
    assert.equal("review" in q, false);
    assert.equal("correct_option" in q, false);
    assert.equal("explanation" in q, false);
  }
});

test("GET /days/:id: a flashcard's review carries the stored legacy self_eval", async () => {
  const card = qrow(qid(1), { qtype: "flashcard", options: null, correctOption: null, answer: "A" });
  const { http } = app([
    [{ id: SET, setDate: recent }],
    ...windowReads(recentWindow),
    [{ question: card, isCorrect: false, selectedOption: null, selfEval: "need_practice", servable: true, late: false }],
    [labelRow],
  ]);
  const body = (await (await http.request(`/days/${SET}`)).json()) as { questions: { review?: unknown }[] };
  assert.deepEqual(body.questions[0]!.review, { selected_option: null, self_eval: "need_practice", correct_option: null, explanation: "because", late: false });
});

test("GET /days counts match the day view: answered + pending + missed = total", async () => {
  const { http } = app([[{ id: SET, date: recent }], ...windowReads(recentWindow), [{ dailySetId: SET, n: 1 }]]);
  const body = (await (await http.request("/days")).json()) as { days: Record<string, unknown>[] };
  assert.deepEqual(body.days, [{ daily_set_id: SET, date: recent, answered: 1, total: 5, missed: 0, pending: 4, practiced: 1 }]);
});

test("GET /days: the older of two days sharing a small topic takes the pending questions; the newer one's are missed", async () => {
  const pool5 = [1, 2, 3, 4, 5].map((n) => qrow(qid(n)));
  const w: Win = {
    windowSets: [
      { id: SET, date: recent },
      { id: SET2, date: recentOlder },
    ],
    links: [
      { dailySetId: SET, sectionId: SEC },
      { dailySetId: SET2, sectionId: SEC },
    ],
    pool: pool5,
  };
  const { http } = app([
    [
      { id: SET, date: recent },
      { id: SET2, date: recentOlder },
    ],
    ...windowReads(w),
    [],
  ]);
  const body = (await (await http.request("/days")).json()) as { days: { daily_set_id: string; pending: number; missed: number }[] };
  assert.deepEqual(
    body.days.map((d) => [d.daily_set_id, d.pending, d.missed]),
    [
      [SET, 0, 5],
      [SET2, 5, 0],
    ],
  );
});

test("GET /days: a student back after 30+ days has nothing pending (every day is outside the window)", async () => {
  const d30 = addDaysIso(today, -30);
  const d31 = addDaysIso(today, -31);
  const { http } = app([
    [
      { id: SET, date: d30 },
      { id: SET2, date: d31 },
    ],
    ...windowReads({
      links: [
        { dailySetId: SET, sectionId: SEC },
        { dailySetId: SET2, sectionId: SEC },
      ],
      pool: recentPool,
    }),
    [],
  ]);
  const body = (await (await http.request("/days")).json()) as { days: { pending: number; missed: number }[] };
  assert.deepEqual(
    body.days.map((d) => [d.pending, d.missed]),
    [
      [0, 5],
      [0, 5],
    ],
  );
});

test("POST /attempts refuses a question pending on that day: 409 answer_pending_first with the date, nothing written", async () => {
  const { spy, http } = app([[{ id: SET, setDate: recent }], ...windowReads(recentWindow), [answeredRow(qid(1))]]);
  const res = await http.request("/attempts", post({ question_id: qid(3), daily_set_id: SET, selected_option: 2 }));
  assert.equal(res.status, 409);
  const err = ((await res.json()) as { error: { code: string; message: string } }).error;
  assert.equal(err.code, "answer_pending_first");
  assert.match(err.message, new RegExp(recent));
  assert.equal(spy.values.length, 0);
});

test("POST /attempts on an old day refuses a question pending on a window day (with that day's date)", async () => {
  // Day −9 lists Q-pool questions as missed; the same topic was set on −3, where they are pending.
  const { spy, http } = app([
    [{ id: SET2, setDate: past }],
    ...windowReads({
      windowSets: [{ id: SET, date: recent }],
      links: [
        { dailySetId: SET, sectionId: SEC },
        { dailySetId: SET2, sectionId: SEC },
      ],
      pool: recentPool,
    }),
    [],
  ]);
  const res = await http.request("/attempts", post({ question_id: qid(1), daily_set_id: SET2, selected_option: 2 }));
  assert.equal(res.status, 409);
  const err = ((await res.json()) as { error: { code: string; message: string } }).error;
  assert.equal(err.code, "answer_pending_first");
  assert.match(err.message, new RegExp(recent));
  assert.equal(spy.values.length, 0);
  // A question of that topic NOT pending anywhere (6th and 7th go to nobody: −3 takes 5) is practised normally.
  const ok = await app([
    [{ id: SET2, setDate: past }],
    ...windowReads({
      windowSets: [{ id: SET, date: recent }],
      links: [
        { dailySetId: SET, sectionId: SEC },
        { dailySetId: SET2, sectionId: SEC },
      ],
      pool: recentPool,
      answers: [answer(SET2, qid(6))],
    }),
    [answeredRow(qid(6))],
  ]).http.request("/attempts", post({ question_id: qid(6), daily_set_id: SET2, selected_option: 2 }));
  assert.equal(ok.status, 200);
});

// ── Practice attempts ───────────────────────────────────────────────────────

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
  const { spy, http } = app(dayResults(past, { pool: [qrow(Q1), card] }));
  const res = await http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, self_eval: "hard" }));
  assert.equal(res.status, 200);
  assert.deepEqual(spy.values[0]!.args, { studentId: STUDENT_ID, questionId: Q2, dailySetId: SET, selectedOption: null, selfEval: "hard", isCorrect: false });
});

// ── Read limit (G1 review S1): every day list or day view loads the whole window ──

test("GET /days and /days/:id share a per-student read cap: at the cap, 429 with Retry-After and nothing read", async () => {
  assert.equal(practice.READS_PER_HOUR, 600);
  const readLimiter = new FailureLimiter({ max: 2, windowMs: 3_600_000 });
  assert.equal((await app([[]], { readLimiter }).http.request("/days")).status, 200);
  assert.equal((await app([[]], { readLimiter }).http.request(`/days/${SET}`)).status, 404, "a 404 still counts");
  for (const path of ["/days", `/days/${SET}`]) {
    const { spy, http } = app(dayResults(), { readLimiter });
    const res = await http.request(path);
    assert.equal(res.status, 429, path);
    assert.equal(((await res.json()) as { error: { code: string } }).error.code, "too_many_attempts");
    assert.ok(Number(res.headers.get("Retry-After")) > 0);
    assert.equal(spy.calls.length, 0, `${path}: nothing read`);
  }
});

test("the read cap does not limit practice attempts (they have their own cap)", async () => {
  const readLimiter = new FailureLimiter({ max: 1, windowMs: 3_600_000 });
  readLimiter.recordFailure(STUDENT_ID);
  const res = await app(dayResults(), { readLimiter }).http.request("/attempts", post({ question_id: Q2, daily_set_id: SET, selected_option: 2 }));
  assert.equal(res.status, 200);
});
