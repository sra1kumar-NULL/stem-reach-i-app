/** Pure helpers for the past-questions and calendar screens (feedback round D, ADR-0004). */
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

/**
 * A past day's state for the calendar. Something still answerable (`pending`) wins over `missed`,
 * because the student can still act on it. An API older than ADR-0004 sends no `pending`: every
 * unanswered question is then `missed`, as it was. Practice never changes the state.
 */
export type DayStatus = 'done' | 'pending' | 'missed' | 'empty';

export function dayStatus(d: PracticeDayDto): DayStatus {
  if (d.total === 0) return 'empty';
  if ((d.pending ?? 0) > 0) return 'pending';
  // `answered + pending + missed = total`; if a server bug breaks that, never claim "done" early.
  return d.answered >= d.total ? 'done' : 'missed';
}

/**
 * The days of `month` (`YYYY-MM`) keyed by date, for a month grid. Pages of `/practice/days` are
 * newest first, so a date repeated across pages keeps the first entry seen.
 */
export function monthDays(days: readonly PracticeDayDto[], month: string): ReadonlyMap<string, PracticeDayDto> {
  const out = new Map<string, PracticeDayDto>();
  for (const d of days) {
    if (d.date.slice(0, 7) === month && !out.has(d.date)) out.set(d.date, d);
  }
  return out;
}

export const LATE_TOAST_EXPIRED = 'This day has closed. You can still practise its questions.';
export const LATE_TOAST_GONE = 'That question no longer counts for this day. The day has been refreshed.';

/** What the day view does when a late answer (a past day's pending question) is refused. */
export type LateSubmitOutcome = { kind: 'reload'; toast: string } | { kind: 'retry' };

/**
 * Any 4xx on a late submit means the day changed under the student (ADR-0004: 409 `not_pending` /
 * `day_expired`; a pre-ADR-0004 API answers a past set with a 409 "not today's"; 404 when the day
 * is gone): reload the day and say so in a toast, never an error screen. Our own copy, never the
 * server message (the old API's tells the student to refresh today's feed). 5xx, offline, timeout
 * and anything unrecognised keep the card with its inline Retry. ApiError is recognised by shape.
 */
export function lateSubmitOutcome(error: unknown): LateSubmitOutcome {
  const e = (typeof error === 'object' && error !== null ? error : {}) as { status?: unknown; code?: unknown };
  if (typeof e.status !== 'number' || e.status < 400 || e.status > 499) return { kind: 'retry' };
  return { kind: 'reload', toast: e.code === 'day_expired' ? LATE_TOAST_EXPIRED : LATE_TOAST_GONE };
}
