/**
 * Client-side card queue for the student feed (plan section 0.1b G2).
 *
 * Pure and immutable so it can run under node:test. The queue is rebuilt from
 * the server feed on every load; skip order is deliberately not persisted and
 * skipping never calls the API.
 */

/** A card can be pushed to the back at most this many times. */
export const MAX_SKIPS = 2;

export interface FeedQueue {
  /** Question ids in display order. */
  order: readonly string[];
  /** Times each id was skipped. */
  skips: Readonly<Record<string, number>>;
  /** Ids answered this session. */
  answered: Readonly<Record<string, true>>;
}

export function createQueue(ids: readonly string[]): FeedQueue {
  return { order: [...new Set(ids)], skips: {}, answered: {} };
}

export function isAnswered(q: FeedQueue, id: string): boolean {
  return q.answered[id] === true;
}

export function skipCount(q: FeedQueue, id: string): number {
  return q.skips[id] ?? 0;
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
 * A card can be skipped when it is unanswered, under the skip cap, and there
 * is another unanswered card to move on to (skipping the only card left would
 * be a no-op).
 */
export function canSkip(q: FeedQueue, id: string): boolean {
  if (!q.order.includes(id) || isAnswered(q, id)) return false;
  if (skipCount(q, id) >= MAX_SKIPS) return false;
  return remainingIds(q).some((other) => other !== id);
}

/** Moves the card to the end of the queue and counts the skip. No-op if not allowed. */
export function skipCard(q: FeedQueue, id: string): FeedQueue {
  if (!canSkip(q, id)) return q;
  return {
    ...q,
    order: [...q.order.filter((x) => x !== id), id],
    skips: { ...q.skips, [id]: skipCount(q, id) + 1 },
  };
}

/** Unanswered cards that were skipped at least once. */
export function skippedRemaining(q: FeedQueue): number {
  return remainingIds(q).filter((id) => skipCount(q, id) > 0).length;
}

/** Only previously skipped cards are left (the "answer them to finish" phase). */
export function allRemainingSkipped(q: FeedQueue): boolean {
  const left = remainingIds(q);
  return left.length > 0 && left.every((id) => skipCount(q, id) > 0);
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

/**
 * Card label that agrees with the header counter ("3/15"): the card you are on
 * is `answered + 1` of the daily target. Reviews can push past the target, in
 * which case the card is labelled as extra practice instead of "16 of 15".
 */
export function positionLabel(position: number, total: number): string {
  if (total <= 0 || position > total) return 'Extra practice';
  return `Question ${Math.max(position, 1)} of ${total}`;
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
