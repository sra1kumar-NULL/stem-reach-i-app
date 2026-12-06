/**
 * Question hints (feedback round, part B): create, PATCH (set / clear / keep),
 * revisions + restore, import and export. Writes are asserted through spyDb's
 * recorded `.values()` / `.set()` args, not through echoed fixtures.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { SeedContent } from "@stemreach/core/content";
import { fakeCtx, harness, TEACHER_ID } from "../../test-utils.js";
import { spyDb } from "../../test-spy.js";
import * as questions from "../questions.js";
import * as io from "../questions-io.js";

const QID = "33333333-3333-4333-8333-333333333333";
const SECTION = "44444444-4444-4444-8444-444444444444";
const CH = "66666666-6666-4666-8666-666666666661";

function asRow(over: Record<string, unknown> = {}) {
  return {
    id: QID,
    sectionId: SECTION,
    qtype: "flashcard",
    language: "en",
    questionText: "What is Ohm's law?",
    options: null,
    correctOption: null,
    answer: "V = IR",
    explanation: "Voltage is current times resistance.",
    hint: "old",
    difficulty: "medium",
    enabled: true,
    status: "published",
    createdAt: new Date("2026-10-01T10:00:00.000Z"),
    createdBy: TEACHER_ID,
    editedAt: null,
    updatedBy: null,
    ...over,
  };
}

const send = (method: string, b: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
const app = (results: unknown[][]) => {
  const spy = spyDb(results);
  return { spy, q: harness(questions.routes(fakeCtx(spy.db))), io: harness(io.routes(fakeCtx(spy.db))) };
};
// PATCH reads: locked row, submission count, last revision no; then revision insert + update returning.
const patchResults = (row = asRow()) => [[row], [{ count: 0 }], [{ n: 1 }], [], [row]];

test("POST / stores the hint", async () => {
  const { spy, q } = app([[{ id: SECTION }], [asRow({ hint: "think volts" })]]);
  const res = await q.request(
    "/",
    send("POST", { section_id: SECTION, type: "flashcard", text: "Q?", answer: "A", explanation: "E", hint: "  think volts " }),
  );
  assert.equal(res.status, 201);
  assert.equal((spy.values[0].args as Record<string, unknown>).hint, "think volts");
  assert.equal(((await res.json()) as { hint: string }).hint, "think volts");
});

test("POST / without a hint stores null", async () => {
  const { spy, q } = app([[{ id: SECTION }], [asRow({ hint: null })]]);
  await q.request("/", send("POST", { section_id: SECTION, type: "flashcard", text: "Q?", answer: "A", explanation: "E" }));
  assert.equal((spy.values[0].args as Record<string, unknown>).hint, null);
});

test("PATCH hint: null clears it, and the revision snapshot keeps the old hint", async () => {
  const { spy, q } = app(patchResults());
  const res = await q.request(`/${QID}`, send("PATCH", { hint: null }));
  assert.equal(res.status, 200);
  assert.equal(spy.sets[0].args.hint, null);
  const revision = spy.values.find((v) => v.op === "insert")?.args as { snapshot: { hint: string } };
  assert.equal(revision.snapshot.hint, "old");
});

test("PATCH without a hint key keeps the stored hint (older app builds)", async () => {
  const { spy, q } = app(patchResults());
  const res = await q.request(`/${QID}`, send("PATCH", { text: "Define Ohm's law" }));
  assert.equal(res.status, 200);
  assert.equal(spy.sets[0].args.hint, "old");
});

test("PATCH sets a new hint", async () => {
  const { spy, q } = app(patchResults());
  await q.request(`/${QID}`, send("PATCH", { hint: "current" }));
  assert.equal(spy.sets[0].args.hint, "current");
});

test("PATCH rejects a 301-char, whitespace-only or NUL hint", async () => {
  for (const hint of ["x".repeat(301), "   ", "a\u0000b"]) {
    const { q } = app(patchResults());
    assert.equal((await q.request(`/${QID}`, send("PATCH", { hint }))).status, 400, JSON.stringify(hint));
  }
});

test("restore of a snapshot taken before hints existed sets hint to null", async () => {
  const preHintSnapshot = {
    section_id: SECTION,
    type: "flashcard",
    difficulty: "medium",
    language: "en",
    text: "Original text",
    options: null,
    correct: null,
    answer: "V = IR",
    explanation: "because",
    status: "published",
    enabled: true,
  };
  const rev = { id: "rev-1", questionId: QID, revisionNo: 1, snapshot: preHintSnapshot, editedBy: TEACHER_ID, editedAt: new Date() };
  const { spy, q } = app([[rev], [asRow()], [{ count: 0 }], [{ n: 1 }], [], [asRow({ hint: null })]]);
  const res = await q.request(`/${QID}/restore`, send("POST", { revision_no: 1 }));
  assert.equal(res.status, 200);
  assert.equal(spy.sets[0].args.hint, null);
});

test("restore of a snapshot with a hint brings it back", async () => {
  const snap = {
    section_id: SECTION,
    type: "flashcard",
    difficulty: "medium",
    language: "en",
    text: "Original text",
    options: null,
    correct: null,
    answer: "V = IR",
    explanation: "because",
    hint: "restored",
    status: "published",
    enabled: true,
  };
  const rev = { id: "rev-1", questionId: QID, revisionNo: 1, snapshot: snap, editedBy: TEACHER_ID, editedAt: new Date() };
  const { spy, q } = app([[rev], [asRow({ hint: null })], [{ count: 0 }], [{ n: 1 }], [], [asRow({ hint: "restored" })]]);
  await q.request(`/${QID}/restore`, send("POST", { revision_no: 1 }));
  assert.equal(spy.sets[0].args.hint, "restored");
});

test("import commit keeps each row's hint", async () => {
  const { spy, io: ioApp } = app([[{ id: SECTION }], [], []]);
  const res = await ioApp.request(
    "/import",
    send("POST", {
      dry_run: false,
      default_section_id: SECTION,
      rows: [
        { type: "flashcard", text: "With hint?", answer: "a", explanation: "e", hint: "h" },
        { type: "flashcard", text: "No hint?", answer: "a", explanation: "e" },
      ],
    }),
  );
  assert.equal(res.status, 200);
  const inserted = spy.values.find((v) => v.op === "insert")?.args as Array<Record<string, unknown>>;
  assert.deepEqual(
    inserted.map((r) => r.hint),
    ["h", null],
  );
});

test("export writes hint only when the question has one", async () => {
  const qrow = (i: number, hint: string | null) => ({ ...asRow({ id: `00000000-0000-4000-8000-00000000000${i}`, questionText: `Q${i}?`, hint }) });
  const { io: ioApp } = app([
    [{ id: CH, ncertNo: 12, name: "Magnetism", subject: "physics", sortOrder: 12 }],
    [{ id: SECTION, chapterId: CH, sectionNo: "12.1", name: "Fields", sortOrder: 1 }],
    [qrow(1, "h1"), qrow(2, null), qrow(3, null), qrow(4, null), qrow(5, null)],
  ]);
  const res = await ioApp.request(`/export?chapter_id=${CH}`);
  assert.equal(res.status, 200);
  const body = SeedContent.parse(await res.json());
  const qs = body.sections[0].questions;
  assert.equal(qs[0].hint, "h1");
  assert.equal("hint" in qs[1], false);
});
