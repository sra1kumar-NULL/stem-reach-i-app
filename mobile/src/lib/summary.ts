/**
 * Pure helpers for the end-of-day summary (Direction A, D5b): per-topic rows from this session's
 * per-section counts (display only, never sent anywhere), the "This week" strip and the score
 * count-up. The streak itself always comes from the API (rule A); nothing here computes it.
 */
import type { PracticeDayDto } from '@stemreach/core';

import { addDays, DAY_STATE_VISUALS, weekColumn, weekdayLabels, weekdayName, type WeekStart } from './calendar.ts';
import { dayStatus } from './practice.ts';
import { subjectKey, type SubjectKey } from './subject.ts';

// ── Session score ───────────────────────────────────────────────────────────

/** No session is bigger than this (the feed caps at 30 cards); anything above is a hand-typed URL. */
export const MAX_SESSION = 200;

const COUNT_PARAM = /^\d{1,4}$/;

/**
 * This session's score from the summary route's `correct` / `attempted` params, or null when they
 * are missing or junk (web refresh, hand-typed URL): whole decimal counts only, `attempted` in
 * 1..MAX_SESSION and `0 <= correct <= attempted`. Never "0/0".
 */
export function sessionScore(correct: unknown, attempted: unknown): { correct: number; attempted: number; pct: number } | null {
  if (typeof correct !== 'string' || typeof attempted !== 'string' || !COUNT_PARAM.test(correct) || !COUNT_PARAM.test(attempted)) return null;
  const c = Number(correct);
  const a = Number(attempted);
  if (a < 1 || a > MAX_SESSION || c > a) return null;
  return { correct: c, attempted: a, pct: Math.round((c / a) * 100) };
}

// ── Per-topic counts ────────────────────────────────────────────────────────

export interface TopicCount {
  correct: number;
  attempted: number;
}

export type TopicCounts = Record<string, TopicCount>;

/** This session's answers grouped by section (each answered card counted once by the caller). */
export function topicCounts(answers: readonly { sectionId: string; correct: boolean }[]): TopicCounts {
  const out: TopicCounts = {};
  for (const a of answers) {
    const c = (out[a.sectionId] ??= { correct: 0, attempted: 0 });
    c.attempted += 1;
    if (a.correct) c.correct += 1;
  }
  return out;
}

/** `id:correct:attempted` entries joined by commas, for the summary route's `topics` param. */
export function encodeTopicCounts(counts: TopicCounts): string {
  return Object.entries(counts)
    .map(([id, c]) => `${id}:${c.correct}:${c.attempted}`)
    .join(',');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUNT = /^\d{1,4}$/;

/**
 * The `topics` param back to counts. A web refresh or a hand-typed URL may carry junk: anything
 * that is not a section id with whole counts and `0 <= correct <= attempted`, `attempted > 0`, is
 * dropped. The first entry of a repeated id wins.
 */
export function parseTopicCounts(raw: unknown): TopicCounts {
  const out: TopicCounts = {};
  if (typeof raw !== 'string' || raw === '') return out;
  for (const entry of raw.split(',')) {
    const [id, c, a, ...rest] = entry.split(':');
    if (rest.length > 0 || !id || !UUID.test(id) || !c || !a || !COUNT.test(c) || !COUNT.test(a)) continue;
    const correct = Number(c);
    const attempted = Number(a);
    if (attempted === 0 || correct > attempted || Object.hasOwn(out, id)) continue;
    out[id] = { correct, attempted };
  }
  return out;
}

export interface SummaryTopicRow extends TopicCount {
  id: string;
  name: string;
  subject: SubjectKey;
}

type SectionLike = { id: string; name: string; subject?: unknown };

/** One row per feed topic the student answered this session, in the feed's order. */
export function summaryTopicRows(sections: readonly SectionLike[] | null | undefined, counts: TopicCounts): SummaryTopicRow[] {
  return (sections ?? [])
    .filter((s) => Object.hasOwn(counts, s.id))
    .map((s) => ({ id: s.id, name: s.name, subject: subjectKey(s.subject), correct: counts[s.id]!.correct, attempted: counts[s.id]!.attempted }));
}

// ── This week ───────────────────────────────────────────────────────────────

export interface WeekDay {
  date: string;
  /** Narrow weekday letter. */
  letter: string;
  isToday: boolean;
  /** Done / pending / missed; undefined for today until it is done, future days and days without a set. */
  state: 'done' | 'pending' | 'missed' | undefined;
  /** Spoken label: "Tuesday, Pending". */
  label: string;
}

/**
 * The week holding `today` for the summary's "This week" strip: past days take `dayStatus` from
 * `/practice/days`, today comes from feed progress only (it is never in `/days`). It shows days,
 * not the streak, which the API owns.
 */
export function weekStrip(today: string, days: readonly PracticeDayDto[], todayDone: boolean, weekStart: WeekStart = 1): WeekDay[] {
  const start = addDays(today, -weekColumn(today, weekStart));
  const letters = weekdayLabels(weekStart, 'narrow');
  const byDate = new Map<string, PracticeDayDto>();
  for (const d of days) if (!byDate.has(d.date)) byDate.set(d.date, d);
  return letters.map((letter, i) => {
    const date = addDays(start, i);
    const isToday = date === today;
    let state: WeekDay['state'];
    if (isToday) state = todayDone ? 'done' : undefined;
    else if (date < today) {
      const d = byDate.get(date);
      const s = d ? dayStatus(d) : 'empty';
      state = s === 'empty' ? undefined : s;
    }
    const label = [weekdayName(date), ...(isToday ? ['today'] : []), ...(state ? [DAY_STATE_VISUALS[state].label] : [])].join(', ');
    return { date, letter, isToday, state, label };
  });
}

// ── Count-up ────────────────────────────────────────────────────────────────

/** The summary score counts up over this long (skipped entirely under reduced motion). */
export const COUNT_UP_MS = 600;

/** The whole number shown `elapsed` ms into the count-up to `target` (ease-out cubic, ends exact). */
export function countUpValue(elapsed: number, target: number, ms: number = COUNT_UP_MS): number {
  if (!Number.isFinite(target) || target <= 0 || !Number.isFinite(elapsed)) return 0;
  const t = Math.min(1, Math.max(0, elapsed / ms));
  return Math.round(target * (1 - Math.pow(1 - t, 3)));
}
