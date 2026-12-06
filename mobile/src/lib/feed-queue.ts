/**
 * Client-side card queue for a question pager (the student feed and practice).
 *
 * Pure and immutable so it can run under node:test. The queue is rebuilt from
 * the server response on every load. Navigation is free: the order never
 * changes and nothing is locked; a session is finished when every card is
 * answered.
 */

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
}

/** One entry per card for the numbered navigation strip. */
export function stripItems(q: FeedQueue, current: number): StripItem[] {
  return q.order.map((id, index) => ({ id, index, answered: isAnswered(q, id), current: index === current }));
}

/** Card label for free navigation: its place in this session's queue (0-based index in). */
export function cardLabel(index: number, count: number): string {
  return `Card ${index + 1} of ${count}`;
}
