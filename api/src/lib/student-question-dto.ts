import type { questions } from "@stemreach/core/db/schema";
import type { QuestionDto } from "@stemreach/core";

/**
 * The one mapper from a `questions` row to what a student may see before
 * answering: never `correct_option` or `explanation` (those come back only in
 * the grading response). Used by the daily feed and by practice days.
 */
export function toStudentQuestionDto(row: typeof questions.$inferSelect, isReview?: boolean): QuestionDto {
  return {
    id: row.id,
    section_id: row.sectionId,
    type: row.qtype,
    question_text: row.questionText,
    options: row.options,
    answer: row.answer,
    hint: row.hint ?? null,
    ...(isReview !== undefined ? { is_review: isReview } : {}),
  };
}
