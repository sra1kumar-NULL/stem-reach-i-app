import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { PracticeDayDto } from '@stemreach/core';
import { dayLabel, splitDays } from './practice.ts';

const day = (id: string, o: Partial<PracticeDayDto> = {}): PracticeDayDto => ({
  daily_set_id: id,
  date: '2026-12-01',
  answered: 5,
  total: 8,
  missed: 3,
  practiced: 0,
  ...o,
});

test('splitDays splits on missed > 0 and keeps order', () => {
  const days = [day('a'), day('b', { missed: 0, answered: 8 }), day('c'), day('d', { missed: 0 })];
  const { missed, done } = splitDays(days);
  assert.deepEqual(missed.map((d) => d.daily_set_id), ['a', 'c']);
  assert.deepEqual(done.map((d) => d.daily_set_id), ['b', 'd']);
});

test('dayLabel: missed, practised, and all done', () => {
  assert.equal(dayLabel(day('a')), 'Missed 3 of 8');
  assert.equal(dayLabel(day('a', { practiced: 2 })), 'Missed 3 of 8 · practised 2');
  assert.equal(dayLabel(day('a', { answered: 8, missed: 0 })), '8 of 8 done');
  assert.equal(dayLabel(day('a', { answered: 8, missed: 0, practiced: 1 })), '8 of 8 done · practised 1');
});

test('dayLabel: a day with nothing to practise (topics on today\'s feed, or none servable)', () => {
  assert.equal(dayLabel(day('a', { total: 0, answered: 0, missed: 0 })), 'Nothing to practise');
});
