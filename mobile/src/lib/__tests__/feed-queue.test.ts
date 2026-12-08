// Runs under Node's built-in test runner (`npm test` → node --experimental-strip-types --test).
/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canFinishEarly,
  cardLabel,
  FINISH_EARLY_COPY,
  createQueue,
  uniqueById,
  isComplete,
  markAnswered,
  nextIndex,
  nextTarget,
  remainingCount,
  stepIndex,
  shouldPulseFlame,
  stripItems,
  stripScrollX,
} from '../feed-queue.ts';

test('empty queue is complete, nothing to advance to', () => {
  const q = createQueue([]);
  assert.equal(isComplete(q), true);
  assert.equal(nextIndex(q, 0), -1);
});

test('duplicate ids are collapsed', () => {
  assert.deepEqual(createQueue(['a', 'b', 'a']).order, ['a', 'b']);
});

test('finishing needs every card answered; unknown ids are ignored', () => {
  let q = createQueue(['a', 'b']);
  assert.equal(markAnswered(q, 'zzz'), q);
  q = markAnswered(q, 'a');
  assert.equal(isComplete(q), false);
  assert.equal(remainingCount(q), 1);
  q = markAnswered(q, 'b');
  assert.equal(isComplete(q), true);
  assert.equal(nextIndex(q, 0), -1);
});

test('nextIndex wraps to an earlier unanswered card when none follow', () => {
  let q = createQueue(['a', 'b', 'c']);
  q = markAnswered(markAnswered(q, 'b'), 'c');
  assert.equal(nextIndex(q, 2), 0);
});

test('stepIndex stays in bounds', () => {
  const q = createQueue(['a', 'b', 'c']);
  assert.equal(stepIndex(q, 0, -1), -1);
  assert.equal(stepIndex(q, 0, 1), 1);
  assert.equal(stepIndex(q, 2, 1), -1);
});

test('nextTarget: forward, wrap to first unanswered, finish, or nothing', () => {
  const q = createQueue(['a', 'b', 'c']);
  assert.equal(nextTarget(q, 0), 1);
  assert.equal(nextTarget(q, 2), 0);
  const onlyC = markAnswered(markAnswered(q, 'a'), 'b');
  assert.equal(nextTarget(onlyC, 2), null);
  assert.equal(nextTarget(markAnswered(onlyC, 'c'), 2), 'finish');
});

test('stripItems marks answered and current; lists a 30-card queue', () => {
  const q = markAnswered(createQueue(['a', 'b', 'c']), 'a');
  assert.deepEqual(stripItems(q, 1), [
    { id: 'a', index: 0, answered: true, current: false, subject: 'primary' },
    { id: 'b', index: 1, answered: false, current: true, subject: 'primary' },
    { id: 'c', index: 2, answered: false, current: false, subject: 'primary' },
  ]);
  assert.equal(stripItems(createQueue(Array.from({ length: 30 }, (_, i) => `q${i}`)), 29).length, 30);
});

test('stripItems carries each card subject (default primary)', () => {
  const q = createQueue(['a', 'b', 'c']);
  const subjects: Record<string, 'physics' | 'biology'> = { a: 'physics', c: 'biology' };
  assert.deepEqual(
    stripItems(q, 0, (id) => subjects[id] ?? 'primary').map((i) => i.subject),
    ['physics', 'primary', 'biology'],
  );
});

const DOT = 44;
const GAP = 6;
const PAD = 4;

test('stripScrollX: the first dot never scrolls past the left padding', () => {
  for (const viewport of [0, 44, 100, 300, 1000]) {
    assert.equal(stripScrollX(0, viewport, DOT, GAP, PAD), 0, `viewport ${viewport}`);
  }
  assert.equal(stripScrollX(1, 300, DOT, GAP, PAD), 0, 'near the start: clamped at 0, never negative');
  assert.equal(stripScrollX(3, 20, DOT, GAP, PAD), 3 * (DOT + GAP), 'narrower than a dot: its left padding stays in view');
});

test('stripScrollX: centres a later dot in the viewport', () => {
  // left edge of dot 5 = 4 + 5 * 50 = 254; centre 276; minus half of 300 = 126
  assert.equal(stripScrollX(5, 300, DOT, GAP, PAD), 126);
  const x = stripScrollX(12, 200, DOT, GAP, PAD);
  assert.equal(PAD + 12 * (DOT + GAP) + DOT / 2 - x, 100, 'dot centre sits at the viewport centre');
});

test('stripScrollX: unmeasured viewport or a bad index → 0', () => {
  assert.equal(stripScrollX(7, 0, DOT, GAP, PAD), 0);
  assert.equal(stripScrollX(-1, 300, DOT, GAP, PAD), 0);
  assert.equal(stripScrollX(Number.NaN, 300, DOT, GAP, PAD), 0);
});

test('canFinishEarly: at least one answered this session and some left', () => {
  const q = createQueue(['a', 'b', 'c']);
  assert.equal(canFinishEarly(q), false, 'nothing answered yet');
  assert.equal(canFinishEarly(markAnswered(q, 'b')), true);
  assert.equal(canFinishEarly(markAnswered(markAnswered(q, 'a'), 'b')), true);
  assert.equal(canFinishEarly(markAnswered(markAnswered(markAnswered(q, 'a'), 'b'), 'c')), false, 'all answered: the normal Finish');
  assert.equal(canFinishEarly(createQueue([])), false);
});

test('FINISH_EARLY_COPY is the agreed summary copy, with no date computed on the client', () => {
  assert.equal(FINISH_EARLY_COPY, 'The rest stay open in your Calendar for the next 7 days — unless your teacher sets this topic again.');
});

test('shouldPulseFlame: the first answer of the day raised the server streak (0 → 1, 4 → 5)', () => {
  assert.equal(shouldPulseFlame(0, 0, 1), true);
  assert.equal(shouldPulseFlame(0, 4, 5), true);
});

test('shouldPulseFlame: never on reopen (the feed loaded with answers already in)', () => {
  assert.equal(shouldPulseFlame(1, 0, 1), false);
  assert.equal(shouldPulseFlame(3, 4, 5), false);
});

test('shouldPulseFlame: never when the server streak did not go up', () => {
  // e.g. a late answer to a pending question already counted as today's activity (streak rule A).
  assert.equal(shouldPulseFlame(0, 3, 3), false);
  assert.equal(shouldPulseFlame(0, 5, 4), false);
  assert.equal(shouldPulseFlame(0, 0, 0), false);
  assert.equal(shouldPulseFlame(0, Number.NaN, 1), false);
});

test('markAnswered twice is a no-op (no double count)', () => {
  const q = markAnswered(createQueue(['a']), 'a');
  assert.equal(markAnswered(q, 'a'), q);
});

test('cardLabel is 1-based', () => {
  assert.equal(cardLabel(2, 12), 'Card 3 of 12');
});

test('uniqueById keeps the first card of each id, in order (the list and the queue agree)', () => {
  const cards = [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'a', n: 3 }];
  assert.deepEqual(uniqueById(cards), [{ id: 'a', n: 1 }, { id: 'b', n: 2 }]);
  assert.deepEqual(uniqueById(cards).map((c) => c.id), createQueue(cards.map((c) => c.id)).order);
});
