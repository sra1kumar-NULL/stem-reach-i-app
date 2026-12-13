import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CalendarDayResponse,
  CalendarQuery,
  ChangePasswordRequest,
  CreateQuestionRequest,
  CreateSectionRequest,
  DayQuestionsResponse,
  DeleteQuestionParams,
  ImportQuestionsRequest,
  ListQuestionsQuery,
  ParticipationReport,
  PlanActivationsRequest,
  PracticeAttemptRequest,
  PracticeAttemptResponse,
  PracticeDayDto,
  PracticeDayResponse,
  PracticeDaysQuery,
  PracticeQuestionDto,
  QuestionDto,
  ResetStudentPasswordRequest,
  SectionDto,
  SignupRequest,
  SubmissionResponse,
  UpdateMeRequest,
  UpdateQuestionRequest,
} from "../contracts.ts";
import { SeedQuestion } from "../content.ts";
import { PENDING_DAYS } from "../dates.ts";

const SECTION_ID = "00000000-0000-4000-8000-000000000001";
const QUESTION_ID = "00000000-0000-4000-8000-000000000002";

const validMcq = {
  type: "mcq",
  text: "What is the SI unit of magnetic flux?",
  options: ["Tesla", "Weber", "Henry", "Gauss"],
  correct: 1,
  explanation: "Magnetic flux is measured in webers.",
};

const validFlashcard = {
  type: "flashcard",
  text: "State Fleming's Left Hand Rule.",
  answer: "Thumb = motion, first finger = field, second finger = current.",
  explanation: "Standard statement of Fleming's rule.",
};

test("valid MCQ parses and applies defaults", () => {
  const parsed = CreateQuestionRequest.parse({ ...validMcq, section_id: SECTION_ID });
  assert.equal(parsed.section_id, SECTION_ID);
  assert.equal(parsed.type, "mcq");
  assert.equal(parsed.difficulty, "medium");
  assert.equal(parsed.language, "en");
  assert.equal(parsed.options?.length, 4);
  assert.equal(parsed.correct, 1);
});

test("valid flashcard parses", () => {
  const parsed = CreateQuestionRequest.parse({ ...validFlashcard, section_id: SECTION_ID });
  assert.equal(parsed.type, "flashcard");
  assert.equal(parsed.answer, validFlashcard.answer);
  assert.equal(parsed.options, undefined);
});

test("missing answer on flashcard is rejected", () => {
  const { answer, ...noAnswer } = validFlashcard;
  assert.equal(CreateQuestionRequest.safeParse({ ...noAnswer, section_id: SECTION_ID }).success, false);
});

test("mcq missing options or correct is rejected", () => {
  const { options, ...noOptions } = validMcq;
  assert.equal(CreateQuestionRequest.safeParse({ ...noOptions, section_id: SECTION_ID }).success, false);
  const { correct, ...noCorrect } = validMcq;
  assert.equal(CreateQuestionRequest.safeParse({ ...noCorrect, section_id: SECTION_ID }).success, false);
});

test("answer index out of range is rejected", () => {
  for (const correct of [-1, 4, 1.5]) {
    const q = { ...validMcq, correct, section_id: SECTION_ID };
    assert.equal(CreateQuestionRequest.safeParse(q).success, false, `correct=${correct} should be rejected`);
  }
});

test("wrong option count or empty option text is rejected", () => {
  assert.equal(
    CreateQuestionRequest.safeParse({ ...validMcq, options: ["A", "B", "C"], section_id: SECTION_ID }).success,
    false,
  );
  assert.equal(
    CreateQuestionRequest.safeParse({ ...validMcq, options: ["A", "", "C", "D"], section_id: SECTION_ID }).success,
    false,
  );
});

test("bad enum values are rejected", () => {
  assert.equal(CreateQuestionRequest.safeParse({ ...validMcq, type: "true_false", section_id: SECTION_ID }).success, false);
  assert.equal(CreateQuestionRequest.safeParse({ ...validMcq, difficulty: "brutal", section_id: SECTION_ID }).success, false);
  assert.equal(CreateQuestionRequest.safeParse({ ...validMcq, language: "hi", section_id: SECTION_ID }).success, false);
});

test("flashcard with options is rejected", () => {
  const q = { ...validFlashcard, options: validMcq.options, section_id: SECTION_ID };
  assert.equal(CreateQuestionRequest.safeParse(q).success, false);
});

test("section_id is required and must be a UUID", () => {
  assert.equal(CreateQuestionRequest.safeParse(validMcq).success, false);
  assert.equal(CreateQuestionRequest.safeParse({ ...validMcq, section_id: "not-a-uuid" }).success, false);
});

test("teacher input and seed content validate identically", () => {
  const cases = [
    validMcq,
    validFlashcard,
    { ...validMcq, correct: 9 },
    { ...validMcq, options: ["A", "B"] },
    { type: "true_false", text: "T or F?", explanation: "?" },
    { type: "flashcard", text: "No answer here.", explanation: "?" },
    { type: "mcq", text: "No options.", correct: 0, explanation: "?" },
    { ...validFlashcard, options: validMcq.options },
    { ...validMcq, difficulty: "hard", language: "kn" },
  ];
  for (const q of cases) {
    const seedOk = SeedQuestion.safeParse(q).success;
    const teacherOk = CreateQuestionRequest.safeParse({ ...q, section_id: SECTION_ID }).success;
    assert.equal(teacherOk, seedOk, `validation diverged for: ${JSON.stringify(q)}`);
  }
});

test("DeleteQuestionParams accepts a UUID and rejects anything else", () => {
  assert.equal(DeleteQuestionParams.parse({ id: QUESTION_ID }).id, QUESTION_ID);
  assert.equal(DeleteQuestionParams.safeParse({ id: "123" }).success, false);
  assert.equal(DeleteQuestionParams.safeParse({}).success, false);
});

test("ListQuestionsQuery validates optional filters", () => {
  assert.deepEqual(ListQuestionsQuery.parse({}), {});
  assert.deepEqual(ListQuestionsQuery.parse({ section_id: SECTION_ID, mine: "true" }), {
    section_id: SECTION_ID,
    mine: "true",
  });
  assert.equal(ListQuestionsQuery.safeParse({ section_id: "nope" }).success, false);
  assert.equal(ListQuestionsQuery.safeParse({ mine: "yes" }).success, false);
});

test("SignupRequest: teacher_invite_code is optional and additive", () => {
  const student = { full_name: "A", email: "a@example.com", password: "password1", role: "student", class_section: "10A" };
  assert.equal(SignupRequest.safeParse(student).success, true, "old clients without the field still parse");
  assert.equal(SignupRequest.safeParse({ ...student, role: "teacher", teacher_invite_code: "code" }).success, true);
  assert.equal(SignupRequest.safeParse({ ...student, teacher_invite_code: "" }).success, false);
  assert.equal(SignupRequest.safeParse({ ...student, teacher_invite_code: "x".repeat(129) }).success, false);
});

// ── Round 2 contracts ───────────────────────────────────────────────────────

test("UpdateQuestionRequest: needs a field, rejects unknown keys, partial MCQ fields allowed", () => {
  assert.equal(UpdateQuestionRequest.safeParse({}).success, false);
  assert.equal(UpdateQuestionRequest.safeParse({ created_by: "x" }).success, false, "strict");
  assert.equal(UpdateQuestionRequest.safeParse({ enabled: false }).success, true);
  assert.equal(UpdateQuestionRequest.safeParse({ text: "x".repeat(501) }).success, false, "length cap");
  assert.equal(UpdateQuestionRequest.safeParse({ options: ["a", "b"] }).success, false, "options must be 4");
});

test("UpdateMeRequest: only name and question_language, never role or id", () => {
  assert.equal(UpdateMeRequest.safeParse({ full_name: "Asha" }).success, true);
  assert.equal(UpdateMeRequest.safeParse({ question_language: "both" }).success, true);
  assert.equal(UpdateMeRequest.safeParse({ question_language: "fr" }).success, false);
  assert.equal(UpdateMeRequest.safeParse({ role: "teacher" }).success, false);
  assert.equal(UpdateMeRequest.safeParse({ id: "00000000-0000-0000-0000-000000000000" }).success, false);
  assert.equal(UpdateMeRequest.safeParse({}).success, false);
});

test("ListQuestionsQuery: coerces limit, caps it, validates dates", () => {
  const ok = ListQuestionsQuery.parse({ limit: "25", archived: "only", created_on: "2026-10-04" });
  assert.equal(ok.limit, 25);
  assert.equal(ListQuestionsQuery.safeParse({ limit: "500" }).success, false);
  assert.equal(ListQuestionsQuery.safeParse({ created_on: "04-10-2026" }).success, false);
  assert.equal(ListQuestionsQuery.safeParse({}).success, true);
});

test("ImportQuestionsRequest: bounded rows; rows stay unvalidated so errors are per row", () => {
  assert.equal(ImportQuestionsRequest.safeParse({ rows: [], dry_run: true }).success, false);
  assert.equal(ImportQuestionsRequest.safeParse({ rows: [{ junk: 1 }], dry_run: true }).success, true);
  assert.equal(ImportQuestionsRequest.safeParse({ rows: Array(201).fill({}), dry_run: true }).success, false);
  assert.equal(ImportQuestionsRequest.safeParse({ rows: [{}] }).success, false, "dry_run is required");
});

test("PlanActivationsRequest / CalendarQuery / CreateSectionRequest bounds", () => {
  const id = "00000000-0000-4000-8000-000000000000";
  assert.equal(PlanActivationsRequest.safeParse({ dates: ["2026-10-05"], section_ids: [id] }).success, true);
  assert.equal(PlanActivationsRequest.safeParse({ dates: Array(32).fill("2026-10-05"), section_ids: [id] }).success, false);
  assert.equal(PlanActivationsRequest.safeParse({ dates: ["tomorrow"], section_ids: [id] }).success, false);
  assert.equal(CalendarQuery.safeParse({ month: "2026-13" }).success, false);
  assert.equal(CalendarQuery.safeParse({ month: "2026-10" }).success, true);
  assert.equal(CreateSectionRequest.safeParse({ chapter_id: id, section_no: "", name: "x" }).success, false);
});

test("teacher-set reset contracts: optional temp password, strict, length bounds", () => {
  assert.equal(ResetStudentPasswordRequest.safeParse({}).success, true);
  assert.equal(ResetStudentPasswordRequest.safeParse({ temporary_password: "short" }).success, false);
  assert.equal(ResetStudentPasswordRequest.safeParse({ temporary_password: "longenough1" }).success, true);
  assert.equal(ResetStudentPasswordRequest.safeParse({ student_id: "x" }).success, false, "strict");
  assert.equal(ChangePasswordRequest.safeParse({ new_password: "x".repeat(73) }).success, false, "bcrypt limit");
  assert.equal(ChangePasswordRequest.safeParse({ new_password: "longenough1", id: "x" }).success, false, "strict");
});

test("hint: optional, trimmed, 1-300 chars, no NUL", () => {
  const base = { type: "flashcard", text: "Q", answer: "A", explanation: "E" };
  assert.equal(SeedQuestion.parse({ ...base, hint: "  think volts  " }).hint, "think volts");
  assert.ok(SeedQuestion.safeParse(base).success);
  for (const bad of ["   ", "x".repeat(301), "a\u0000b"]) assert.equal(SeedQuestion.safeParse({ ...base, hint: bad }).success, false, JSON.stringify(bad));
  assert.equal(CreateQuestionRequest.parse({ ...base, section_id: SECTION_ID, hint: "h" }).hint, "h");
});

test("UpdateQuestionRequest accepts hint: null to clear", () => {
  assert.equal(UpdateQuestionRequest.parse({ hint: null }).hint, null);
  assert.equal(UpdateQuestionRequest.safeParse({ hint: "x".repeat(301) }).success, false);
});

test("QuestionDto keeps hint and still parses without it", () => {
  const q = { id: QUESTION_ID, section_id: SECTION_ID, type: "mcq", question_text: "Q", options: ["a", "b", "c", "d"], answer: null };
  assert.equal(QuestionDto.parse({ ...q, hint: "h" }).hint, "h");
  assert.equal(QuestionDto.parse({ ...q, hint: null }).hint, null);
  assert.ok(QuestionDto.safeParse(q).success);
});

// ── Practice (feedback round D) ────────────────────────────────────────────

test("PracticeDaysQuery: limit defaults to 30, max 60, before must be a real date", () => {
  assert.equal(PracticeDaysQuery.parse({}).limit, 30);
  assert.equal(PracticeDaysQuery.parse({ limit: "60" }).limit, 60);
  assert.equal(PracticeDaysQuery.safeParse({ limit: "61" }).success, false);
  assert.equal(PracticeDaysQuery.safeParse({ limit: "0" }).success, false);
  assert.equal(PracticeDaysQuery.safeParse({ before: "2026-02-30" }).success, false);
});

test("PracticeAttemptRequest: exactly one of selected_option / self_eval", () => {
  const base = { question_id: QUESTION_ID, daily_set_id: SECTION_ID };
  assert.ok(PracticeAttemptRequest.safeParse({ ...base, selected_option: 2 }).success);
  assert.ok(PracticeAttemptRequest.safeParse({ ...base, self_eval: "good" }).success);
  assert.equal(PracticeAttemptRequest.safeParse({ ...base, selected_option: 2, self_eval: "good" }).success, false);
  assert.equal(PracticeAttemptRequest.safeParse(base).success, false);
});

test("PracticeQuestionDto: a student question plus correct / wrong / missed", () => {
  const q = { id: QUESTION_ID, section_id: SECTION_ID, type: "flashcard", question_text: "Q", options: null, answer: "A" };
  assert.ok(PracticeQuestionDto.safeParse({ ...q, status: "missed" }).success);
  assert.equal(PracticeQuestionDto.safeParse({ ...q, status: "skipped" }).success, false);
});

test("PracticeAttemptResponse: exactly the graded fields (a SubmissionResponse change must not leak onto the practice wire)", () => {
  assert.deepEqual(Object.keys(PracticeAttemptResponse.shape).sort(), ["correct_option", "explanation", "is_correct"]);
  const parsed = PracticeAttemptResponse.parse({ is_correct: true, correct_option: 2, explanation: null, progress: { total: 5 } });
  assert.deepEqual(parsed, { is_correct: true, correct_option: 2, explanation: null }, "extra fields are stripped");
});

// ── Calendar and pending questions (ADR-0004, additive) ──────────────────────

const studentQ = { id: QUESTION_ID, section_id: SECTION_ID, type: "mcq", question_text: "Q", options: ["a", "b", "c", "d"], answer: null };

test("PENDING_DAYS is 7: changing it is a breaking contract change for installed builds", () => {
  assert.equal(PENDING_DAYS, 7);
});

test("SectionDto: subject is optional (older API builds omit it) and must be a known subject", () => {
  const s = { id: SECTION_ID, section_no: "12.1", name: "Fields", chapter: "Magnetism" };
  assert.equal(SectionDto.parse(s).subject, undefined);
  assert.equal(SectionDto.parse({ ...s, subject: "physics" }).subject, "physics");
  assert.equal(SectionDto.safeParse({ ...s, subject: "maths" }).success, false);
});

test("PracticeDayDto: pending is optional and counted", () => {
  const day = { daily_set_id: SECTION_ID, date: "2026-12-01", answered: 1, total: 5, missed: 4, practiced: 0 };
  assert.ok(PracticeDayDto.safeParse(day).success, "an older API without pending still parses");
  assert.equal(PracticeDayDto.parse({ ...day, missed: 0, pending: 4 }).pending, 4);
  assert.equal(PracticeDayDto.safeParse({ ...day, pending: -1 }).success, false);
});

test("PracticeQuestionDto: pending status, and an optional review of the stored answer", () => {
  assert.ok(PracticeQuestionDto.safeParse({ ...studentQ, status: "pending" }).success);
  const review = { selected_option: 1, self_eval: null, correct_option: 2, explanation: "because", late: false };
  assert.deepEqual(PracticeQuestionDto.parse({ ...studentQ, status: "wrong", review }).review, review);
  const card = { selected_option: null, self_eval: "need_practice", correct_option: null, explanation: null, late: true };
  assert.ok(PracticeQuestionDto.safeParse({ ...studentQ, status: "wrong", review: card }).success, "flashcards store the legacy value");
  assert.equal(PracticeQuestionDto.safeParse({ ...studentQ, status: "wrong", review: { ...card, self_eval: "good" } }).success, false);
});

test("PracticeDayResponse: pending_until and sections are optional; old responses still parse", () => {
  const old = { daily_set_id: SECTION_ID, date: "2026-12-01", questions: [{ ...studentQ, status: "missed" }] };
  assert.ok(PracticeDayResponse.safeParse(old).success);
  const now = PracticeDayResponse.parse({
    ...old,
    pending_until: "2026-12-08",
    sections: [{ id: SECTION_ID, section_no: "12.1", name: "Fields", chapter: "Magnetism", subject: "physics" }],
  });
  assert.equal(now.pending_until, "2026-12-08");
  assert.equal(now.sections?.[0]?.subject, "physics");
  assert.ok(PracticeDayResponse.safeParse({ ...old, pending_until: null }).success, "null outside the window");
  assert.equal(PracticeDayResponse.safeParse({ ...old, pending_until: "2026-02-30" }).success, false);
});

test("SubmissionResponse: late is optional", () => {
  const res = { is_correct: true, correct_option: 1, explanation: null, progress: { answered: 1, total: 5, completed: false } };
  assert.ok(SubmissionResponse.safeParse(res).success);
  assert.equal(SubmissionResponse.parse({ ...res, late: true }).late, true);
});

test("ParticipationReport done[].late and CalendarDayResponse.late_answers are optional counts", () => {
  const done = { id: QUESTION_ID, name: "A", answered: 3, completed: false };
  assert.ok(ParticipationReport.safeParse({ total_students: 1, done: [done], pending: [] }).success);
  assert.equal(ParticipationReport.parse({ total_students: 1, done: [{ ...done, late: 2 }], pending: [] }).done[0]!.late, 2);
  const day = { date: "2026-12-01", activated_sections: [], questions_created: [], participation: null };
  assert.ok(CalendarDayResponse.safeParse(day).success);
  assert.equal(CalendarDayResponse.parse({ ...day, late_answers: 4 }).late_answers, 4);
  assert.equal(CalendarDayResponse.safeParse({ ...day, late_answers: -1 }).success, false);
});

test("DayQuestionsResponse: per topic, what each language is served and the servable questions", () => {
  const section = {
    id: SECTION_ID,
    section_no: "12.1",
    name: "Fields",
    chapter: "Magnetism",
    subject: "physics",
    served_per_student: { en: 5, kn: 2, both: 5 },
    truncated: false,
    questions: [],
  };
  assert.ok(DayQuestionsResponse.safeParse({ date: "2026-12-01", sections: [section] }).success);
  assert.ok(DayQuestionsResponse.safeParse({ date: "2026-12-01", sections: [] }).success);
  assert.equal(DayQuestionsResponse.safeParse({ date: "2026-12-01", sections: [{ ...section, served_per_student: { en: 5 } }] }).success, false);
});
