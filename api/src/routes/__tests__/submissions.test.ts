import { test } from "node:test";
import assert from "node:assert/strict";

import { addDaysIso, todayInTz } from "@stemreach/core";
import { fakeCtx, fakeDb, harness, STUDENT_ID } from "../../test-utils.js";
import { spyDb } from "../../test-spy.js";
import * as submissions from "../submissions.js";

const SET = "55555555-5555-4555-8555-555555555555";
const SEC = "44444444-4444-4444-8444-444444444441";
const OTHER_SEC = "44444444-4444-4444-8444-444444444449";
const Q = "33333333-3333-4333-8333-333333333333";

const today = todayInTz("Asia/Kolkata");
const set = (date = today) => ({ id: SET, setDate: date });
const mcq = (over: Record<string, unknown> = {}) => ({
  id: Q,
  sectionId: SEC,
  qtype: "mcq",
  enabled: true,
  status: "published",
  correctOption: 2,
  explanation: "because",
  // The SQL servable rule (enabled, published, STEMRI switch), selected with the question.
  servable: true,
  ...over,
});
const flashcard = (over: Record<string, unknown> = {}) => mcq({ qtype: "flashcard", correctOption: null, ...over });

const Q2 = "33333333-3333-4333-8333-333333333334";
const Q3 = "33333333-3333-4333-8333-333333333335";
const OTHER_SET = "55555555-5555-4555-8555-555555555556";
/** A row of the servable pool (classifyWindow reads id and sectionId). */
const poolQ = (id: string, sectionId = SEC) => ({ id, sectionId });
/**
 * loadWindow reads (lib/past-days.ts): window sets, set sections, today's sections, then the pool,
 * the student's answers in those topics and their practice attempts.
 */
type Win = { windowSets?: unknown[]; links?: unknown[]; onFeed?: unknown[]; pool?: unknown[]; answers?: unknown[]; attempts?: unknown[] };
const windowReads = (w: Win): unknown[][] => [w.windowSets ?? [], w.links ?? [], w.onFeed ?? [], w.pool ?? [], w.answers ?? [], w.attempts ?? []];

const post = (results: unknown[][], body: Record<string, unknown>) => {
  const { db, calls } = fakeDb(results);
  const app = harness(submissions.routes(fakeCtx(db)), "student");
  return {
    calls,
    res: app.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question_id: Q, daily_set_id: SET, ...body }),
    }),
  };
};

test("rejects a new answer to a day outside the 7-day window: 409 day_expired, without writing", async () => {
  // set, question, set sections, no existing answer, the set as the student's class sees it.
  const { res, calls } = post([[set("2020-01-01")], [mcq()], [{ id: SEC }], [], [set("2020-01-01")]], { selected_option: 2 });
  const r = await res;
  assert.equal(r.status, 409);
  assert.equal(((await r.json()) as { error: { code: string } }).error.code, "day_expired");
  assert.ok(!calls.includes("insert"));
});

test("rejects a new answer to a disabled question", async () => {
  const { res, calls } = post([[set()], [mcq({ enabled: false, servable: false })], [{ id: SEC }], []], { selected_option: 2 });
  assert.equal((await res).status, 400);
  assert.ok(!calls.includes("insert"));
});

test("rejects a new answer to a draft question", async () => {
  const { res, calls } = post([[set()], [mcq({ status: "draft", servable: false })], [{ id: SEC }], []], { selected_option: 2 });
  assert.equal((await res).status, 400);
  assert.ok(!calls.includes("insert"));
});

test("rejects a new answer to a STEMRI question in a topic whose STEMRI switch is off", async () => {
  const { res, calls } = post([[set()], [mcq({ createdBy: null, servable: false })], [{ id: SEC }], [], []], { selected_option: 2 });
  assert.equal((await res).status, 400);
  assert.ok(!calls.includes("insert"));
});

test("replays a stored answer even when the set is no longer today's (progress from the window classifier)", async () => {
  const old = "2020-01-01";
  const { res, calls } = post(
    [
      [set(old)],
      [mcq()],
      [{ id: SEC }],
      [{ isCorrect: true, late: false }], // the stored answer
      ...windowReads({ links: [{ dailySetId: SET, sectionId: SEC }], pool: [poolQ(Q), poolQ(Q2)], answers: [{ dailySetId: SET, questionId: Q, sectionId: SEC }] }),
    ],
    { selected_option: 0 },
  );
  const r = await res;
  assert.equal(r.status, 200);
  const body = (await r.json()) as { is_correct: boolean; late: boolean; progress: unknown };
  assert.equal(body.is_correct, true);
  assert.equal(body.late, false);
  // Outside the window nothing is pending, so the day is complete as far as answering goes.
  assert.deepEqual(body.progress, { answered: 1, total: 2, completed: true });
  assert.ok(!calls.includes("insert"));
});

test("concurrent duplicate: losing insert replays the winner instead of 500", async () => {
  const { res, calls } = post(
    [
      [set()],
      [mcq()],
      [{ id: SEC }],
      [], // no existing row yet
      [], // daily_set_cohorts (unrestricted)
      [], // insert … on conflict do nothing → nothing inserted (lost the race)
      [{ isCorrect: true }], // re-read winner
      [{ sectionId: SEC, count: 5 }],
      [{ n: 1 }],
    ],
    { selected_option: 1 },
  );
  const r = await res;
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as { is_correct: boolean }).is_correct, true, "winner's grade, not this request's");
  assert.equal(calls.filter((c) => c === "insert").length, 1, "no streak write for the loser");
});

test("new answer: inserts submission and touches the streak", async () => {
  const { res, calls } = post(
    [[set()], [mcq()], [{ id: SEC }], [], [], [{ id: "row" }], [], [{ sectionId: SEC, count: 5 }], [{ n: 1 }]],
    { selected_option: 2 },
  );
  const r = await res;
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as { is_correct: boolean }).is_correct, true);
  assert.equal(calls.filter((c) => c === "insert").length, 2, "submission + streak upsert");
});

test("flashcard outside today's sections is accepted only when it is a due review", async () => {
  const notDue = post([[set()], [flashcard({ sectionId: OTHER_SEC })], [{ id: SEC }], [], []], { self_eval: "good" });
  assert.equal((await notDue.res).status, 400);

  const due = post(
    [
      [set()],
      [flashcard({ sectionId: OTHER_SEC })],
      [{ id: SEC }],
      [],
      [], // daily_set_cohorts (unrestricted)
      [{ questionId: Q }], // due review state exists
      [{ id: "row" }], // insert submission
      [], // review state lookup
      [], // review state upsert
      [], // streak upsert
      [{ sectionId: SEC, count: 5 }],
      [{ n: 0 }],
    ],
    { self_eval: "good" },
  );
  assert.equal((await due.res).status, 200);
});

test("malformed, empty or invalid JSON bodies are 400, never 500, and touch no table", async () => {
  for (const raw of ["{bad", "", "null", "[]", '{"question_id":"nope"}']) {
    const { db, calls } = fakeDb();
    const app = harness(submissions.routes(fakeCtx(db)), "student");
    const res = await app.request("/", { method: "POST", headers: { "Content-Type": "application/json" }, body: raw });
    assert.equal(res.status, 400, `body ${JSON.stringify(raw)}`);
    assert.equal(calls.length, 0);
  }
});

test("flashcard grades are stored as the legacy got_it / need_practice values", async () => {
  const expected = { easy: "got_it", good: "got_it", got_it: "got_it", again: "need_practice", hard: "need_practice", need_practice: "need_practice" } as const;
  for (const [grade, stored] of Object.entries(expected)) {
    const spy = spyDb([
      [set()],
      [flashcard()],
      [{ id: SEC }],
      [], // no existing row
      [], // daily_set_cohorts (unrestricted)
      [{ id: "row" }], // insert submission
      [], // review state lookup
      [], // review state upsert
      [], // streak upsert
      [{ sectionId: SEC, count: 5 }],
      [{ n: 1 }],
    ]);
    const app = harness(submissions.routes(fakeCtx(spy.db)), "student");
    const res = await app.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question_id: Q, daily_set_id: SET, self_eval: grade }),
    });
    assert.equal(res.status, 200, grade);
    const row = spy.values[0]!.args as { selfEval: string; isCorrect: boolean };
    assert.deepEqual([row.selfEval, row.isCorrect], [stored, stored === "got_it"], grade);
  }
});

// ── Late answers to a past day's pending questions (ADR-0004) ───────────────

const recent = addDaysIso(today, -2);
const yesterday = addDaysIso(today, -1);

/** The past set as the student's class sees it, then loadWindow over it: Q and Q2 servable, nothing seen. */
const lateReads = (date = recent, w: Win = {}): unknown[][] => [
  [set(date)], // loadDay: visible to the student's class
  ...windowReads({ windowSets: [{ id: SET, date }], links: [{ dailySetId: SET, sectionId: SEC }], pool: [poolQ(Q), poolQ(Q2)], ...w }),
];

const postSpy = (results: unknown[][], body: Record<string, unknown>, opts: { role?: "student" | "teacher"; profile?: Record<string, unknown> } = {}) => {
  const spy = spyDb(results);
  const app = harness(submissions.routes(fakeCtx(spy.db)), opts.role ?? "student", undefined, opts.profile ?? {});
  return {
    spy,
    res: app.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question_id: Q, daily_set_id: SET, ...body }),
    }),
  };
};
const errorCode = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;

test("late answer: a pending question of a past day is recorded on THAT set, streak touched for today, progress of that day", async () => {
  const { spy, res } = postSpy(
    [
      [set(recent)],
      [mcq()],
      [{ id: SEC }],
      [], // no existing answer
      ...lateReads(),
      [{ id: "row", late: true }], // insert … returning
      [], // streak upsert
    ],
    { selected_option: 2 },
  );
  const r = await res;
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {
    is_correct: true,
    correct_option: 2,
    explanation: "because",
    // target min(5, 2) = 2; Q now answered, Q2 still pending.
    progress: { answered: 1, total: 2, completed: false },
    late: true,
  });
  assert.equal(spy.transactions, 1);
  const [submission, streak] = spy.values;
  assert.deepEqual(submission!.args, { studentId: STUDENT_ID, questionId: Q, dailySetId: SET, selectedOption: 2, isCorrect: true });
  assert.equal((streak!.args as { lastActiveDate: string }).lastActiveDate, today, "a late answer is activity today, never back-filled");
});

test("late answer: a flashcard writes its spaced-repetition row too, scheduled from today", async () => {
  const { spy, res } = postSpy(
    [[set(recent)], [flashcard()], [{ id: SEC }], [], ...lateReads(), [{ id: "row", late: true }], [], [], []],
    { self_eval: "good" },
  );
  assert.equal((await res).status, 200);
  assert.equal(spy.values.length, 3, "submission, review state, streak");
  const review = spy.values[1]!.args as { studentId: string; questionId: string; dueDate: string };
  assert.equal(review.questionId, Q);
  assert.ok(review.dueDate > today, "scheduled forward from today");
});

test("late answer: the last pending question completes the day", async () => {
  const { res } = postSpy(
    [[set(recent)], [mcq()], [{ id: SEC }], [], ...lateReads(recent, { pool: [poolQ(Q2), poolQ(Q)], answers: [{ dailySetId: SET, questionId: Q2, sectionId: SEC }] }), [{ id: "row", late: true }], []],
    { selected_option: 1 },
  );
  const r = await res;
  assert.equal(r.status, 200);
  const body = (await r.json()) as { is_correct: boolean; progress: unknown };
  assert.equal(body.is_correct, false);
  assert.deepEqual(body.progress, { answered: 2, total: 2, completed: true });
});

test("late answer: a day 8 days old is 409 day_expired", async () => {
  const old = addDaysIso(today, -8);
  const { spy, res } = postSpy([[set(old)], [mcq()], [{ id: SEC }], [], [set(old)]], { selected_option: 2 });
  const r = await res;
  assert.equal(r.status, 409);
  assert.equal(await errorCode(r), "day_expired");
  assert.equal(spy.values.length, 0);
});

test("late answer: a question not pending on that day is 409 not_pending (not in the pool, seen in another set, practised)", async () => {
  const cases: [string, Win][] = [
    ["not listed", { pool: [poolQ(Q2), poolQ(Q3)] }],
    ["answered in another set", { answers: [{ dailySetId: OTHER_SET, questionId: Q, sectionId: SEC }] }],
    ["practised", { attempts: [{ questionId: Q }] }],
    ["topic on today's feed", { onFeed: [{ id: SEC }], pool: undefined }],
  ];
  for (const [name, w] of cases) {
    const reads = w.onFeed
      ? [[set(recent)], [{ id: SET, date: recent }], [{ dailySetId: SET, sectionId: SEC }], [{ id: SEC }]]
      : lateReads(recent, w);
    const { spy, res } = postSpy([[set(recent)], [mcq()], [{ id: SEC }], [], ...reads], { selected_option: 2 });
    const r = await res;
    assert.equal(r.status, 409, name);
    assert.equal(await errorCode(r), "not_pending", name);
    assert.equal(spy.values.length, 0, name);
  }
});

test("late answer: a due-today flashcard from another topic posted against a past set is not_pending (the due-review branch is today-only)", async () => {
  // The card belongs to another topic, so it is not in this day's pool.
  const { spy, res } = postSpy([[set(recent)], [flashcard({ sectionId: OTHER_SEC })], [{ id: SEC }], [], ...lateReads(recent, { pool: [poolQ(Q2), poolQ(Q3)] })], {
    self_eval: "good",
  });
  const r = await res;
  assert.equal(r.status, 409);
  assert.equal(await errorCode(r), "not_pending");
  assert.equal(spy.values.length, 0);
});

test("late answer: another class's day, a day before joining and a future day are 404", async () => {
  const otherClass = postSpy([[set(recent)], [mcq()], [{ id: SEC }], [], []], { selected_option: 2 });
  assert.equal((await otherClass.res).status, 404);

  const joinedLater = { createdAt: new Date(`${yesterday}T12:00:00Z`) };
  const beforeJoin = postSpy([[set(recent)], [mcq()], [{ id: SEC }], [], [set(recent)]], { selected_option: 2 }, { profile: joinedLater });
  assert.equal((await beforeJoin.res).status, 404);

  const tomorrow = addDaysIso(today, 1);
  const future = postSpy([[set(tomorrow)], [mcq()], [{ id: SEC }], [], [set(tomorrow)]], { selected_option: 2 });
  assert.equal((await future.res).status, 404);
  for (const p of [otherClass, beforeJoin, future]) assert.equal(p.spy.values.length, 0);
});

test("late answer: teachers are 403", async () => {
  const { res } = postSpy([], { selected_option: 2 }, { role: "teacher" });
  assert.equal((await res).status, 403);
});

test("late answer: a replay returns the stored grade with no second write (no extra streak or SRS change)", async () => {
  const { spy, res } = postSpy(
    [[set(recent)], [mcq()], [{ id: SEC }], [{ isCorrect: false, late: true }], ...windowReads({ windowSets: [{ id: SET, date: recent }], links: [{ dailySetId: SET, sectionId: SEC }], pool: [poolQ(Q), poolQ(Q2)], answers: [{ dailySetId: SET, questionId: Q, sectionId: SEC }] })],
    { selected_option: 2 },
  );
  const r = await res;
  assert.equal(r.status, 200);
  const body = (await r.json()) as { is_correct: boolean; late: boolean; progress: unknown };
  assert.deepEqual([body.is_correct, body.late], [false, true]);
  assert.deepEqual(body.progress, { answered: 1, total: 2, completed: false });
  assert.equal(spy.values.length, 0);
  assert.equal(spy.transactions, 0);
});

test("late answer: a concurrent duplicate replays the winner and skips the streak", async () => {
  const { spy, res } = postSpy(
    [[set(recent)], [mcq()], [{ id: SEC }], [], ...lateReads(), [], [{ isCorrect: false, late: true }]],
    { selected_option: 2 },
  );
  const r = await res;
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as { is_correct: boolean }).is_correct, false, "the winner's grade");
  assert.equal(spy.values.length, 1, "only the losing insert");
});

test("a yesterday card answered after midnight: accepted late when still pending, 409 not_pending when not", async () => {
  const listed = postSpy([[set(yesterday)], [mcq()], [{ id: SEC }], [], ...lateReads(yesterday), [{ id: "row", late: true }], []], { selected_option: 2 });
  const ok = await listed.res;
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as { late: boolean }).late, true);

  const unlisted = postSpy([[set(yesterday)], [mcq()], [{ id: SEC }], [], ...lateReads(yesterday, { pool: [poolQ(Q2)] })], { selected_option: 2 });
  const refused = await unlisted.res;
  assert.equal(refused.status, 409);
  assert.equal(await errorCode(refused), "not_pending");
});

test("today's set: the response carries no late flag (today's path is unchanged)", async () => {
  const { res } = post([[set()], [mcq()], [{ id: SEC }], [], [], [{ id: "row" }], [], [{ sectionId: SEC, count: 5 }], [{ n: 1 }]], { selected_option: 2 });
  const body = (await (await res).json()) as Record<string, unknown>;
  assert.equal("late" in body, false);
});
