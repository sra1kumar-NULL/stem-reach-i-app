/**
 * Client-side card queue for a question pager (the student feed and practice).
 *
 * Pure and immutable so it can run under node:test. The queue is rebuilt from
 * the server response on every load. Navigation is free: the order never
 * changes and nothing is locked; a session is finished when every card is
 * answered.
 */
import type { SubjectKey } from './subject.ts';

export interface FeedQueue {
  /** Question ids in display order. */
  order: readonly string[];
  /** Ids answered this session. */
  answered: Readonly<Record<string, true>>;
}

/** The cards a pager renders: the first of each id, in order, so list positions match `createQueue`. */
export function uniqueById<T extends { id: string }>(cards: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const c of cards) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out;
}

export function createQueue(ids: readonly string[]): FeedQueue {
  return { order: [...new Set(ids)], answered: {} };
}

export function isAnswered(q: FeedQueue, id: string): boolean {
  return q.answered[id] === true;
}

export function markAnswered(q: FeedQueue, id: string): FeedQueue {
  if (!q.order.includes(id) || isAnswered(q, id)) return q;
  return { ...q, answered: { ...q.answered, [id]: true } };
}

/** Ids still to answer, in display order. */
export function remainingIds(q: FeedQueue): string[] {
  return q.order.filter((id) => !isAnswered(q, id));
}

export function remainingCount(q: FeedQueue): number {
  return remainingIds(q).length;
}

/** Every card is answered (also true for an empty queue). */
export function isComplete(q: FeedQueue): boolean {
  return remainingCount(q) === 0;
}

/**
 * "Finish for today" is offered once the student answered at least one card this session and
 * some are left (with everything answered, the normal Finish takes over). Client-only: nothing is
 * sent, today's leftovers become pending on the server from tomorrow (ADR-0004).
 */
export function canFinishEarly(q: FeedQueue): boolean {
  return Object.keys(q.answered).length > 0 && !isComplete(q);
}

/**
 * Summary and confirm-sheet copy for finishing early. Relative on purpose: the API owns the window
 * (PENDING_DAYS) and the client never computes the closing date.
 */
export const FINISH_EARLY_COPY = 'The rest stay open in your Calendar for the next 7 days — unless your teacher sets this topic again.';

/**
 * Position to show after position `from`: the first unanswered card after it,
 * else the first unanswered card anywhere, else -1 (everything answered).
 */
export function nextIndex(q: FeedQueue, from: number): number {
  for (let i = from + 1; i < q.order.length; i++) {
    if (!isAnswered(q, q.order[i])) return i;
  }
  for (let i = 0; i < q.order.length; i++) {
    if (i !== from && !isAnswered(q, q.order[i])) return i;
  }
  return -1;
}

/** Position `dir` steps from `from`, or -1 when that falls off either end. */
export function stepIndex(q: FeedQueue, from: number, dir: 1 | -1): number {
  const to = from + dir;
  return to >= 0 && to < q.order.length ? to : -1;
}

/**
 * Where the Next control goes from `current`: the following card, else the
 * first unanswered card (wrapping), `'finish'` once everything is answered,
 * or null when the only unanswered card is the current one.
 */
export function nextTarget(q: FeedQueue, current: number): number | 'finish' | null {
  if (isComplete(q)) return 'finish';
  const step = stepIndex(q, current, 1);
  if (step !== -1) return step;
  const wrap = nextIndex(q, current);
  return wrap === -1 ? null : wrap;
}

export interface StripItem {
  id: string;
  index: number;
  answered: boolean;
  current: boolean;
  /** Tints the answered dot (subject.ts decides; primary when unknown). */
  subject: SubjectKey;
}

/** One entry per card for the numbered navigation strip. */
export function stripItems(q: FeedQueue, current: number, subjectOf: (id: string) => SubjectKey = () => 'primary'): StripItem[] {
  return q.order.map((id, index) => ({ id, index, answered: isAnswered(q, id), current: index === current, subject: subjectOf(id) }));
}

/** Whole dot slots that fit in `viewport` px (at least one). */
function stripSlots(viewport: number, dot: number, gap: number, pad: number): number {
  return Math.max(1, Math.floor((viewport - 2 * pad + gap) / (dot + gap)));
}

/**
 * Width for a strip of `count` dots in `available` px: the whole dots that fit (or all of them, if
 * fewer), so no dot is ever cut in half against the arrow buttons. 0 = no fixed width (unmeasured
 * or empty).
 */
export function stripFit(available: number, count: number, dot: number, gap: number, pad: number): number {
  if (!(available > 0) || !(count > 0)) return 0;
  const slots = Math.min(count, stripSlots(available, dot, gap, pad));
  return 2 * pad + slots * dot + (slots - 1) * gap;
}

/**
 * Horizontal scroll offset for a strip `viewport` px wide (dots `dot` px, `gap` between, `pad` of
 * content padding each side) that puts dot `index` in the middle whole slot. The offset is always a
 * whole number of slots, so with a `stripFit` viewport only whole dots show; the first dot and its
 * left padding never scroll out (even narrower than a dot), and the ScrollView clamps the right
 * end. Unmeasured viewport or a bad index → 0.
 */
export function stripScrollX(index: number, viewport: number, dot: number, gap: number, pad: number): number {
  if (!(viewport > 0) || !(index >= 0)) return 0;
  const slots = stripSlots(viewport, dot, gap, pad);
  return Math.max(0, index - Math.floor((slots - 1) / 2)) * (dot + gap);
}

/**
 * Pulse the header flame once, after the first accepted answer of a feed that loaded with nothing
 * answered, and only when the refetched server streak went up. Never on reopen, and never computed
 * here: the API owns the streak rule (a late answer may already have counted today).
 */
export function shouldPulseFlame(loadedAnswered: number, prevShown: number, nextShown: number): boolean {
  return loadedAnswered === 0 && nextShown > prevShown;
}

/** Card label for free navigation: its place in this session's queue (0-based index in). */
export function cardLabel(index: number, count: number): string {
  return `Card ${index + 1} of ${count}`;
}
