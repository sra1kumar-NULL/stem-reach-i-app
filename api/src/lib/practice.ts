/**
 * Pure rules for past days: practice (ADR-0003) and pending questions
 * (ADR-0004). lib/past-days.ts loads rows and hands them to these functions,
 * so eligibility, the window, day counts and the pending / missed lists are
 * unit-tested without a DB.
 */
import type { questions } from "@stemreach/core/db/schema";
import { addDaysIso, PENDING_DAYS } from "@stemreach/core";
import { sectionTarget } from "./progress.js";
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

/**
 * The missed questions for a day: per section, the first `target - answered`
 * rows of `pool` (the caller orders it by question id so a day always shows
 * the same questions), capped at `cap` overall.
 */
export function pickMissed<Q extends { sectionId: string } = QuestionRow>(
  targetBySection: ReadonlyMap<string, number>,
  answeredBySection: ReadonlyMap<string, number>,
  pool: readonly Q[],
  cap: number = MAX_QUEUE,
): Q[] {
  const left = new Map<string, number>();
  for (const [sectionId, target] of targetBySection) {
    const remaining = target - (answeredBySection.get(sectionId) ?? 0);
    if (remaining > 0) left.set(sectionId, remaining);
  }
  const out: Q[] = [];
  for (const q of pool) {
    if (out.length >= cap) break;
    const remaining = left.get(q.sectionId) ?? 0;
    if (remaining <= 0) continue;
    out.push(q);
    left.set(q.sectionId, remaining - 1);
  }
  return out;
}

// ── Pending questions (ADR-0004) ────────────────────────────────────────────

/** A past day is open for late answers while `0 < today - set_date <= PENDING_DAYS` (school timezone). */
export function inPendingWindow(setDate: string, today: string): boolean {
  return setDate < today && setDate >= addDaysIso(today, -PENDING_DAYS);
}

/** The last day (school timezone) a day's pending questions count when answered. */
export function pendingUntil(setDate: string): string {
  return addDaysIso(setDate, PENDING_DAYS);
}

export type PoolQuestion = { id: string; sectionId: string };

export interface WindowInput<Q extends PoolQuestion> {
  today: string;
  /** Past days the student may see (class and join date already applied), with ALL their topics, any order. */
  days: readonly { id: string; date: string; sections: readonly string[] }[];
  /** Topics of today's set as this student sees it: left out of every past day (ADR-0003). */
  onFeedToday: ReadonlySet<string>;
  /** Servable questions of the days' topics in the student's language, ordered by id. */
  pool: readonly Q[];
  /** Pool questions the student ever answered (any set) or practised; only pool ids are looked up. */
  seen: ReadonlySet<string>;
  /** Every answer per set, servable or not (an archived question still counts toward its topic). */
  answeredBySet: ReadonlyMap<string, readonly PoolQuestion[]>;
}

export interface WindowDay<Q extends PoolQuestion> {
  id: string;
  date: string;
  inWindow: boolean;
  /** The topics that count for this day (see practiceSections). */
  sections: string[];
  /** min(5, servable) per counted topic. */
  targets: Map<string, number>;
  /** Distinct answers in this set per topic (uncapped). */
  answeredBySection: Map<string, number>;
  /** Questions that count if answered now, in pool order; empty outside the window. */
  pendingQuestions: Q[];
  /** Per topic min(answered, target), summed. */
  answered: number;
  pending: number;
  /** answered + pending + missed = total. */
  missed: number;
  total: number;
}

/**
 * THE classifier of past days (ADR-0004). Per day and counted topic:
 * `target = min(5, servable)`, `remaining = target - answered in that set`.
 * Inside the window, days take their pending questions OLDEST FIRST (the
 * oldest expires first): the next `remaining` questions of the pool that are
 * unseen and not already pending on an earlier day, so no question is ever
 * pending on two days; any shortfall is missed. Outside the window everything
 * not answered is missed (ADR-0003). Today and future days are left out.
 * Returns the days oldest first.
 */
export function classifyWindow<Q extends PoolQuestion>(input: WindowInput<Q>): WindowDay<Q>[] {
  const { today, onFeedToday, pool, seen, answeredBySet } = input;

  const servable = new Map<string, number>();
  const unseen = new Map<string, Q[]>();
  for (const q of pool) {
    servable.set(q.sectionId, (servable.get(q.sectionId) ?? 0) + 1);
    if (seen.has(q.id)) continue;
    const list = unseen.get(q.sectionId) ?? [];
    list.push(q);
    unseen.set(q.sectionId, list);
  }
  // Next unallocated index into each topic's unseen list: allocation only moves forward.
  const cursor = new Map<string, number>();

  const days = input.days.filter((d) => d.date < today).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return days.map((day) => {
    const inWindow = inPendingWindow(day.date, today);
    const sections = practiceSections(day.sections, onFeedToday);
    const answeredBySection = new Map<string, number>();
    const answeredIds = new Set<string>();
    for (const q of answeredBySet.get(day.id) ?? []) {
      if (answeredIds.has(q.id)) continue;
      answeredIds.add(q.id);
      answeredBySection.set(q.sectionId, (answeredBySection.get(q.sectionId) ?? 0) + 1);
    }

    const targets = new Map<string, number>();
    const pendingQuestions: Q[] = [];
    let answered = 0;
    let total = 0;
    let missed = 0;
    for (const sectionId of sections) {
      const target = sectionTarget(servable.get(sectionId) ?? 0);
      targets.set(sectionId, target);
      const got = Math.min(answeredBySection.get(sectionId) ?? 0, target);
      let remaining = target - got;
      if (inWindow) {
        const list = unseen.get(sectionId) ?? [];
        let at = cursor.get(sectionId) ?? 0;
        while (remaining > 0 && at < list.length) {
          pendingQuestions.push(list[at]!);
          at += 1;
          remaining -= 1;
        }
        cursor.set(sectionId, at);
      }
      answered += got;
      total += target;
      missed += remaining;
    }
    return {
      id: day.id,
      date: day.date,
      inWindow,
      sections,
      targets,
      answeredBySection,
      pendingQuestions,
      answered,
      pending: pendingQuestions.length,
      missed,
      total,
    };
  });
}

/** The same window input after the student answers `q` in set `setId` (for the progress a late answer returns). */
export function withAnswer<Q extends PoolQuestion>(input: WindowInput<Q>, setId: string, q: PoolQuestion): WindowInput<Q> {
  const answeredBySet = new Map(input.answeredBySet);
  answeredBySet.set(setId, [...(answeredBySet.get(setId) ?? []), { id: q.id, sectionId: q.sectionId }]);
  return { ...input, seen: new Set([...input.seen, q.id]), answeredBySet };
}

/**
 * The missed questions a day lists for practice: per topic, its missed count
 * taken from questions not answered in that set and not pending on it
 * (pickMissed). Questions pending on ANY window day (`pendingAnywhere`) go
 * last, pool order kept within each group, so the list prefers questions the
 * student can practise now; its length is still `day.missed`. With nothing
 * pending anywhere this is exactly ADR-0003's list. A question pending on
 * another day is listed only when nothing else is left; practising it is
 * refused until it is answered there.
 */
export function dayMissed<Q extends PoolQuestion>(
  day: WindowDay<Q>,
  pool: readonly Q[],
  answeredIds: ReadonlySet<string>,
  pendingAnywhere: ReadonlySet<string> = new Set(),
): Q[] {
  const pendingIds = new Set(day.pendingQuestions.map((q) => q.id));
  const taken = new Map(day.answeredBySection);
  for (const q of day.pendingQuestions) taken.set(q.sectionId, (taken.get(q.sectionId) ?? 0) + 1);
  const free = pool.filter((q) => !answeredIds.has(q.id) && !pendingIds.has(q.id));
  // Array.prototype.sort is stable, so pool order holds inside each group.
  free.sort((a, b) => Number(pendingAnywhere.has(a.id)) - Number(pendingAnywhere.has(b.id)));
  return pickMissed(day.targets, taken, free);
}
