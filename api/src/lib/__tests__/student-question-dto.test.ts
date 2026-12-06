import { test } from "node:test";
import assert from "node:assert/strict";

import type { questions } from "@stemreach/core/db/schema";
import { toStudentQuestionDto } from "../student-question-dto.js";

const row = {
  id: "33333333-3333-4333-8333-333333333333",
  sectionId: "44444444-4444-4444-8444-444444444444",
  qtype: "mcq",
  language: "en",
  difficulty: "easy",
  questionText: "Q?",
  options: ["a", "b", "c", "d"],
  correctOption: 2,
  answer: null,
  explanation: "because",
  hint: "think",
  enabled: true,
  createdBy: null,
  createdAt: new Date("2026-10-04T10:00:00.000Z"),
  status: "published",
  editedAt: null,
  updatedBy: null,
} as unknown as typeof questions.$inferSelect;

test("toStudentQuestionDto: serves the hint and never the answer key", () => {
  const dto = toStudentQuestionDto(row, false);
  assert.equal(dto.hint, "think");
  assert.equal(dto.is_review, false);
  assert.equal("correct_option" in dto, false);
  assert.equal("explanation" in dto, false);
});

test("toStudentQuestionDto: a missing hint is null; is_review omitted when not given", () => {
  const dto = toStudentQuestionDto({ ...row, hint: null });
  assert.equal(dto.hint, null);
  assert.equal("is_review" in dto, false);
});
