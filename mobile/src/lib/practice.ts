/** Pure helpers for the student calendar, day view and practice screens (feedback round D, ADR-0004). */
import type { PracticeDayDto, PracticeDayResponse, PracticeDaysResponse, PracticeQuestionDto, PracticeStatus } from '@stemreach/core';

import { DAY_STATE_VISUALS, firstOfMonth, formatDayMonth, formatShortDate, monthOf, shiftMonth, type DayState } from './calendar.ts';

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
export const LATE_TOAST_PENDING_FIRST = 'That question still counts on another day. Answer it from your Calendar first.';
export const LATE_TOAST_RATE = 'Too many answers in a short time — try again in a bit.';
/** Neutral: the day changed for a reason this build does not name (auth, a gone day, a newer API). */
export const TOAST_DAY_CHANGED = 'Something changed. The day has been refreshed.';

/** What a screen does when an answer is refused: reload the day with a toast, or keep the card (inline Retry, optional toast). */
export type LateSubmitOutcome = { kind: 'reload'; toast: string } | { kind: 'retry'; toast?: string };

/** `{ status, code }` of an ApiError, recognised by shape (this file needs no React Native). */
function errorShape(error: unknown): { status: number | null; code: unknown } {
  const e = (typeof error === 'object' && error !== null ? error : {}) as { status?: unknown; code?: unknown };
  return { status: typeof e.status === 'number' ? e.status : null, code: e.code };
}

/**
 * A refused late answer (a past day's pending question, posted to /api/submissions). A 4xx means
 * the day changed under the student, so the day reloads with a toast, never an error screen:
 * 409 `day_expired` → "closed"; any other 409 (`not_pending`, or a pre-ADR-0004 API's "not today's")
 * → "no longer counts"; other 4xx (401/403, 404 when the day is gone, a newer API's 400/422) →
 * neutral copy. Our own copy, never the server message. Exception: 429 keeps the card (reloading
 * would just ask again) with a slow-down toast. 5xx, offline, timeout and anything unrecognised
 * keep the card with its inline Retry.
 */
export function lateSubmitOutcome(error: unknown): LateSubmitOutcome {
  const { status, code } = errorShape(error);
  if (status === null || status < 400 || status > 499) return { kind: 'retry' };
  if (status === 429) return { kind: 'retry', toast: LATE_TOAST_RATE };
  if (status === 409) return { kind: 'reload', toast: code === 'day_expired' ? LATE_TOAST_EXPIRED : LATE_TOAST_GONE };
  return { kind: 'reload', toast: TOAST_DAY_CHANGED };
}

/**
 * A refused practice attempt. 409 `answer_pending_first` (the question still counts on a day in the
 * window) and any other 409 (a stale list) reload the practice day with a toast; 429 keeps the card
 * with the slow-down toast; everything else keeps the card's inline Retry.
 */
export function practiceSubmitOutcome(error: unknown): LateSubmitOutcome {
  const { status, code } = errorShape(error);
  if (status === 409) return { kind: 'reload', toast: code === 'answer_pending_first' ? LATE_TOAST_PENDING_FIRST : TOAST_DAY_CHANGED };
  if (status === 429) return { kind: 'retry', toast: LATE_TOAST_RATE };
  return { kind: 'retry' };
}

// ── Day view ────────────────────────────────────────────────────────────────

export interface DayView {
  /** Answered that day (on time or late), for review: the API's order. */
  answered: PracticeQuestionDto[];
  /** Still count if answered now (POST /api/submissions with this day's set). */
  pending: PracticeQuestionDto[];
  /** Missed and no longer counting. */
  missed: number;
  /** Cards the practice screen would show (`practisable`). */
  practisable: number;
  /** The server's last day the pending questions count; null when absent (never computed here). */
  pendingUntil: string | null;
}

/**
 * Splits a day for the day view. Works on any API: one older than ADR-0004 sends no `pending`
 * status, `pending_until`, `review` or `sections` (condition 8), and a status this build does not
 * know is ignored rather than guessed at.
 */
export function dayView(res: PracticeDayResponse): DayView {
  const status = (q: PracticeQuestionDto) => q.status as string;
  return {
    answered: res.questions.filter((q) => status(q) === 'correct' || status(q) === 'wrong'),
    pending: res.questions.filter((q) => status(q) === 'pending'),
    missed: res.questions.filter((q) => status(q) === 'missed').length,
    practisable: res.questions.filter((q) => practisable(q.status)).length,
    pendingUntil: res.pending_until ?? null,
  };
}

const LETTERS = ['A', 'B', 'C', 'D'] as const;
const SELF_EVAL_LABEL: Record<string, string> = { got_it: 'Got it', need_practice: 'Needed practice' };

/** "B. Green" for an option index, or null when the index or the option is missing. */
function optionText(options: readonly string[] | null, index: number | null | undefined): string | null {
  if (index == null || !options || index < 0 || index >= options.length) return null;
  return `${LETTERS[index] ?? String(index + 1)}. ${options[index]}`;
}

export interface ReviewAnswer {
  yours: string | null;
  correct: string | null;
  explanation: string | null;
  late: boolean;
}

/** What the review list shows for an answered question; nulls when an older API sent no `review`. */
export function reviewAnswer(q: PracticeQuestionDto): ReviewAnswer {
  const r = q.review;
  if (!r) return { yours: null, correct: null, explanation: null, late: false };
  if (q.type === 'flashcard') {
    return { yours: (r.self_eval && SELF_EVAL_LABEL[r.self_eval]) || null, correct: q.answer || null, explanation: r.explanation ?? null, late: r.late === true };
  }
  return { yours: optionText(q.options, r.selected_option), correct: optionText(q.options, r.correct_option), explanation: r.explanation ?? null, late: r.late === true };
}

/** "Counts for Mon 7 Dec, marked late. Open until Mon 14 Dec." — the date only ever from the server. */
export function pendingCopy(date: string, pendingUntil: string | null | undefined): string {
  const base = `Counts for ${formatShortDate(date)}, marked late.`;
  return pendingUntil ? `${base} Open until ${formatShortDate(pendingUntil)}.` : base;
}

// ── Calendar ────────────────────────────────────────────────────────────────

/** Largest month: one page of `/practice/days` always covers it. */
const MONTH_LIMIT = 31;

/**
 * The `/practice/days` page for `month`: the current month asks for the newest days (the server
 * caps at its own today); an older month pages from the first of the next month. Null for a month
 * after today's, which has no past days.
 */
export function monthQuery(month: string, today: string): { before: string | null; limit: number } | null {
  const current = monthOf(today);
  if (month > current) return null;
  return { before: month === current ? null : firstOfMonth(shiftMonth(month, 1)), limit: MONTH_LIMIT };
}

/**
 * The earliest month with days, once a page says there is nothing older (`next_before` null);
 * null while older days may exist. Bounds the calendar's Previous month button.
 */
export function earliestMonth(page: Pick<PracticeDaysResponse, 'days' | 'next_before'>, month: string): string | null {
  if (page.next_before !== null) return null;
  const oldest = page.days[page.days.length - 1];
  return oldest && monthOf(oldest.date) < month ? monthOf(oldest.date) : month;
}

export interface CalendarCell {
  /** What a tap opens: today's feed, the day view, or nothing. */
  target: 'feed' | 'day' | null;
  state: Exclude<DayState, 'empty'> | undefined;
  /** Spoken cell label. */
  label: string;
}

/**
 * One student calendar cell. Today comes from feed progress (done once today's set is complete)
 * and opens the feed; a past day takes `dayStatus` and opens its day view; days without a set
 * open nothing.
 */
export function calendarCell(date: string, today: string, day: PracticeDayDto | undefined, todayDone: boolean): CalendarCell {
  const name = formatDayMonth(date);
  if (date === today) {
    return {
      target: 'feed',
      state: todayDone ? 'done' : undefined,
      label: [name, 'today', ...(todayDone ? [DAY_STATE_VISUALS.done.label] : []), "open today's questions"].join(', '),
    };
  }
  if (date > today) return { target: null, state: undefined, label: name };
  if (!day) return { target: null, state: undefined, label: `${name}, no questions` };
  const status = dayStatus(day);
  if (status === 'empty') return { target: 'day', state: undefined, label: `${name}, nothing to answer` };
  const parts = [name, DAY_STATE_VISUALS[status].label, `${day.answered} of ${day.total} answered`];
  if (status === 'pending') parts.push(stillCount(day.pending ?? 0));
  return { target: 'day', state: status, label: parts.join(', ') };
}

/** "1 still counts" / "3 still count". */
export function stillCount(n: number): string {
  return `${n} still ${n === 1 ? 'counts' : 'count'}`;
}

type Pages = Readonly<Record<string, readonly PracticeDayDto[]>>;

/**
 * The pages a calendar focus keeps (and reloads): the visible month and today's month. Every other
 * cached page is dropped, so a late answer elsewhere can never leave a stale month behind.
 */
export function keepPages<T>(pages: Readonly<Record<string, T>>, months: readonly string[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const m of months) if (Object.hasOwn(pages, m)) out[m] = pages[m] as T;
  return out;
}

/**
 * The "Still counts" list: pending days from today's month page only (the newest 31 sets, which
 * always cover the 7-day window, even across a month boundary), newest first. A date whose own
 * month page is loaded is read from that page, the same one its grid cell reads, so the list and
 * the cells never disagree.
 */
export function stillOpenDays(pages: Pages, todayMonth: string): PracticeDayDto[] {
  const out: PracticeDayDto[] = [];
  const seen = new Set<string>();
  for (const d of pages[todayMonth] ?? []) {
    if (seen.has(d.date)) continue;
    seen.add(d.date);
    const own = monthOf(d.date);
    const resolved = own !== todayMonth && pages[own] ? monthDays(pages[own], own).get(d.date) : d;
    if (resolved && dayStatus(resolved) === 'pending') out.push(resolved);
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
