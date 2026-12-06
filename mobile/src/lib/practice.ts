/** Pure helpers for the past-questions screens (feedback round D). */
import type { PracticeDayDto, PracticeStatus } from '@stemreach/core';

/** Row label: "Missed 3 of 8" or "8 of 8 done", plus " · practised N" once the student has practised that day. */
export function dayLabel(d: PracticeDayDto): string {
  // total 0: every topic is on today's feed, or none has servable questions any more.
  const base = d.total === 0 ? 'Nothing to practise' : d.missed > 0 ? `Missed ${d.missed} of ${d.total}` : `${d.answered} of ${d.total} done`;
  return d.practiced > 0 ? `${base} · practised ${d.practiced}` : base;
}

/**
 * Statuses this build can practise. Listing every PracticeStatus makes a new
 * status a compile error here, so whoever adds one decides. A status from a
 * newer API that this build does not know (the type says it cannot happen;
 * the wire can) is never practisable: the card is dropped, not guessed at.
 */
const PRACTISABLE: Record<PracticeStatus, boolean> = { missed: true, wrong: true, correct: true, pending: false };

export function practisable(status: string): boolean {
  return (PRACTISABLE as Record<string, boolean | undefined>)[status] === true;
}
