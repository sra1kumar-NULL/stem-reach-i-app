/**
 * Grades one answer. Shared by daily submissions and practice attempts so the
 * two can never grade the same answer differently.
 */
import { selfEvalIsCorrect, type SelfEval, type SubmissionRequest } from "@stemreach/core";
import type { questions } from "@stemreach/core/db/schema";
import { badRequest } from "./http.js";

export interface Grade {
  isCorrect: boolean;
  /** MCQ only. */
  selectedOption: number | null;
  /** Flashcard only (the exact grade; submissions map it to legacy storage values). */
  selfEval: SelfEval | null;
}

export function gradeAnswer(
  question: Pick<typeof questions.$inferSelect, "qtype" | "correctOption">,
  body: Pick<SubmissionRequest, "selected_option" | "self_eval">,
): Grade {
  if (question.qtype === "mcq") {
    if (body.selected_option == null) throw badRequest("mcq requires selected_option");
    return { isCorrect: body.selected_option === question.correctOption, selectedOption: body.selected_option, selfEval: null };
  }
  if (body.self_eval == null) throw badRequest("flashcard requires self_eval");
  return { isCorrect: selfEvalIsCorrect(body.self_eval), selectedOption: null, selfEval: body.self_eval };
}
