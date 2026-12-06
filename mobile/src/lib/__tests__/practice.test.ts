import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { PracticeDayDto } from '@stemreach/core';
import { dayLabel, practisable } from '../practice.ts';

const day = (id: string, o: Partial<PracticeDayDto> = {}): PracticeDayDto => ({
  daily_set_id: id,
  date: '2026-12-01',
  answered: 5,
  total: 8,
  missed: 3,
  practiced: 0,
  ...o,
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

test('practisable: only the statuses this build knows how to practise', () => {
  assert.equal(practisable('missed'), true);
  assert.equal(practisable('wrong'), true);
  assert.equal(practisable('correct'), true);
  // A newer API may add statuses (e.g. pending, answered for real elsewhere); this build must not practise them.
  assert.equal(practisable('pending'), false);
  assert.equal(practisable(''), false);
  assert.equal(practisable('toString'), false, 'never an inherited key');
});
