// Runs under Node's built-in test runner (`npm test` → node --experimental-strip-types --test).
/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  cardLabel,
  createQueue,
  uniqueById,
  isComplete,
  markAnswered,
  nextIndex,
  nextTarget,
  remainingCount,
  stepIndex,
  stripItems,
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
    { id: 'a', index: 0, answered: true, current: false },
    { id: 'b', index: 1, answered: false, current: true },
    { id: 'c', index: 2, answered: false, current: false },
  ]);
  assert.equal(stripItems(createQueue(Array.from({ length: 30 }, (_, i) => `q${i}`)), 29).length, 30);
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
