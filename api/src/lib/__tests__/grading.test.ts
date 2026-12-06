import { test } from "node:test";
import assert from "node:assert/strict";

import { gradeAnswer } from "../grading.js";

const mcq = { qtype: "mcq", correctOption: 2 } as const;
const card = { qtype: "flashcard", correctOption: null } as const;

test("gradeAnswer: MCQ is correct only for the right option", () => {
  assert.deepEqual(gradeAnswer(mcq, { selected_option: 2 }), { isCorrect: true, selectedOption: 2, selfEval: null });
  assert.equal(gradeAnswer(mcq, { selected_option: 1 }).isCorrect, false);
});

test("gradeAnswer: flashcards grade by self-evaluation", () => {
  assert.deepEqual(gradeAnswer(card, { self_eval: "good" }), { isCorrect: true, selectedOption: null, selfEval: "good" });
  assert.equal(gradeAnswer(card, { self_eval: "again" }).isCorrect, false);
});

test("gradeAnswer: every flashcard grade keeps the exact grade; only got_it, good and easy are correct", () => {
  const expected = { got_it: true, good: true, easy: true, again: false, hard: false, need_practice: false } as const;
  for (const [grade, isCorrect] of Object.entries(expected)) {
    assert.deepEqual(gradeAnswer(card, { self_eval: grade as keyof typeof expected }), { isCorrect, selectedOption: null, selfEval: grade }, grade);
  }
});

test("gradeAnswer: the wrong kind of answer is a 400", () => {
  assert.throws(() => gradeAnswer(mcq, { self_eval: "good" }), /mcq requires selected_option/);
  assert.throws(() => gradeAnswer(card, { selected_option: 1 }), /flashcard requires self_eval/);
});
