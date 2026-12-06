/**
 * Pure rules for practice on past days (feedback round D, ADR-0003). The
 * routes in routes/practice.ts load rows and hand them to these functions, so
 * eligibility, day counts and the missed list are unit-tested without a DB.
 */
import type { questions } from "@stemreach/core/db/schema";
import type { PracticeDayDto } from "@stemreach/core";
import { MAX_QUEUE } from "./reviews.js";

type QuestionRow = typeof questions.$inferSelect;

export type Eligibility = "ok" | "today" | "not_found";

/**
 * May this student practise this day (already known to be one of their
 * class's days)? A future day or a day before the student's account existed
 * is `'not_found'`, the same 404 as a missing set. Today's set is `'today'`
 * (its questions are on the feed). `joinedOn` null = no lower bound.
 */
export function practiceEligibility(i: { setDate: string; today: string; joinedOn: string | null }): Eligibility {
  if (i.setDate > i.today || (i.joinedOn != null && i.setDate < i.joinedOn)) return "not_found";
  return i.setDate === i.today ? "today" : "ok";
}

/**
 * The topics of a past day that practice covers: all of them except topics
 * also in today's set, whose questions are on the feed (an attempt would
 * reveal today's answers). Every day list and count goes through this.
 */
export function practiceSections(setSectionIds: readonly string[], onFeedToday: ReadonlySet<string>): string[] {
  return setSectionIds.filter((id) => !onFeedToday.has(id));
}

/** Key for the per-(set, section) answered counts. */
export const setSectionKey = (setId: string, sectionId: string): string => `${setId}:${sectionId}`;

/**
 * Day rows for the past-days list. Counted per section, like the feed:
 * `total` = sum of targets; `answered` = sum of min(answered, target) so
 * reviews or a re-activated topic never push one section over and hide
 * another's gap; `missed` = sum of max(0, target - answered). The caller
 * passes only the sections that count (see practiceSections).
 */
export function summarizeDays(
  sets: readonly { id: string; date: string }[],
  sectionsBySet: ReadonlyMap<string, readonly string[]>,
  targetBySection: ReadonlyMap<string, number>,
  answered: ReadonlyMap<string, number>,
  practiced: ReadonlyMap<string, number>,
): PracticeDayDto[] {
  return sets.map((set) => {
    let total = 0;
    let counted = 0;
    let missed = 0;
    for (const sectionId of sectionsBySet.get(set.id) ?? []) {
      const target = targetBySection.get(sectionId) ?? 0;
      const done = answered.get(setSectionKey(set.id, sectionId)) ?? 0;
      const got = Math.min(done, target);
      counted += got;
      total += target;
      missed += target - got;
    }
    return { daily_set_id: set.id, date: set.date, answered: counted, total, missed, practiced: practiced.get(set.id) ?? 0 };
  });
}

/**
 * The missed questions for a day: per section, the first `target - answered`
 * rows of `pool` (the caller orders it by question id so a day always shows
 * the same questions), capped at `cap` overall.
 */
export function pickMissed(
  targetBySection: ReadonlyMap<string, number>,
  answeredBySection: ReadonlyMap<string, number>,
  pool: readonly QuestionRow[],
  cap: number = MAX_QUEUE,
): QuestionRow[] {
  const left = new Map<string, number>();
  for (const [sectionId, target] of targetBySection) {
    const remaining = target - (answeredBySection.get(sectionId) ?? 0);
    if (remaining > 0) left.set(sectionId, remaining);
  }
  const out: QuestionRow[] = [];
  for (const q of pool) {
    if (out.length >= cap) break;
    const remaining = left.get(q.sectionId) ?? 0;
    if (remaining <= 0) continue;
    out.push(q);
    left.set(q.sectionId, remaining - 1);
  }
  return out;
}
