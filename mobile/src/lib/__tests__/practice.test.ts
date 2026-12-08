import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { PracticeDayDto } from '@stemreach/core';
import {
  dayLabel,
  dayStatus,
  LATE_TOAST_EXPIRED,
  LATE_TOAST_GONE,
  lateSubmitOutcome,
  monthDays,
  practisable,
  type DayStatus,
} from '../practice.ts';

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

test('dayStatus: done, pending, missed and empty', () => {
  assert.equal(dayStatus(day('a', { answered: 8, missed: 0, pending: 0 })), 'done');
  assert.equal(dayStatus(day('a', { answered: 5, missed: 0, pending: 3 })), 'pending');
  assert.equal(dayStatus(day('a', { answered: 5, missed: 3, pending: 0 })), 'missed');
  assert.equal(dayStatus(day('a', { total: 0, answered: 0, missed: 0, pending: 0 })), 'empty');
});

test('dayStatus: something still answerable wins over missed (the student can still act on it)', () => {
  assert.equal(dayStatus(day('a', { answered: 2, missed: 3, pending: 3 })), 'pending');
});

test('dayStatus: an API older than ADR-0004 sends no pending (unanswered = missed)', () => {
  const old = day('a', { answered: 5, missed: 3 });
  assert.equal('pending' in old, false);
  assert.equal(dayStatus(old), 'missed');
  assert.equal(dayStatus(day('a', { answered: 8, missed: 0 })), 'done');
});

test('dayStatus: practice never changes the day (practised counts are not answers)', () => {
  assert.equal(dayStatus(day('a', { answered: 5, missed: 3, practiced: 3 })), 'missed');
});

test('dayStatus: inconsistent counts never read as done while something is unanswered', () => {
  // answered + pending + missed should equal total; if a server bug breaks that, do not claim "done".
  assert.equal(dayStatus(day('a', { answered: 4, missed: 0, pending: 0, total: 8 })), 'missed');
});

test('monthDays: only the days of that month, keyed by date', () => {
  const days = [
    day('a', { date: '2026-11-30' }),
    day('b', { date: '2026-12-01' }),
    day('c', { date: '2026-12-31' }),
    day('d', { date: '2027-01-01' }),
  ];
  const m = monthDays(days, '2026-12');
  assert.deepEqual([...m.keys()], ['2026-12-01', '2026-12-31']);
  assert.equal(m.get('2026-12-01')?.daily_set_id, 'b');
  assert.equal(m.get('2026-11-30'), undefined);
});

test('monthDays: a date repeated across pages keeps the first (newest page) entry', () => {
  const m = monthDays([day('new', { date: '2026-12-02' }), day('old', { date: '2026-12-02' })], '2026-12');
  assert.equal(m.size, 1);
  assert.equal(m.get('2026-12-02')?.daily_set_id, 'new');
});

test('monthDays: empty input and a month with no days', () => {
  assert.equal(monthDays([], '2026-12').size, 0);
  assert.equal(monthDays([day('a', { date: '2026-10-05' })], '2026-12').size, 0);
});

test('DayStatus lists exactly the four states', () => {
  const all: Record<DayStatus, true> = { done: true, pending: true, missed: true, empty: true };
  assert.equal(Object.keys(all).length, 4);
});

/** Same shape as ApiError in api/client.ts (recognised by shape, so this file needs no React Native). */
const apiError = (status: number, code: string, message = 'from the server') => Object.assign(new Error(message), { status, code });

test('lateSubmitOutcome: day_expired reloads the day with its own toast', () => {
  assert.deepEqual(lateSubmitOutcome(apiError(409, 'day_expired')), { kind: 'reload', toast: LATE_TOAST_EXPIRED });
});

test('lateSubmitOutcome: not_pending reloads the day', () => {
  assert.deepEqual(lateSubmitOutcome(apiError(409, 'not_pending')), { kind: 'reload', toast: LATE_TOAST_GONE });
});

test("lateSubmitOutcome: the pre-ADR-0004 API's 409 \"not today's\" reloads the day (condition 8)", () => {
  const r = lateSubmitOutcome(apiError(409, 'conflict', "this revision set is not today's — refresh to get today's questions"));
  assert.deepEqual(r, { kind: 'reload', toast: LATE_TOAST_GONE }, 'the old server message is never shown');
});

test('lateSubmitOutcome: every other 4xx reloads the day too', () => {
  const cases = [[400, 'bad_request'], [403, 'forbidden'], [404, 'not_found'], [422, 'invalid'], [429, 'rate_limited'], [499, 'x']] as const;
  for (const [status, code] of cases) {
    assert.equal(lateSubmitOutcome(apiError(status, code)).kind, 'reload', `${status} ${code}`);
  }
});

test('lateSubmitOutcome: 5xx, offline, timeout and unknown errors keep the card for a retry', () => {
  assert.deepEqual(lateSubmitOutcome(apiError(500, 'internal')), { kind: 'retry' });
  assert.deepEqual(lateSubmitOutcome(apiError(503, 'unavailable')), { kind: 'retry' });
  assert.deepEqual(lateSubmitOutcome(apiError(0, 'offline')), { kind: 'retry' });
  assert.deepEqual(lateSubmitOutcome(apiError(0, 'timeout')), { kind: 'retry' });
  assert.deepEqual(lateSubmitOutcome(new TypeError('Network request failed')), { kind: 'retry' });
  assert.deepEqual(lateSubmitOutcome('boom'), { kind: 'retry' });
  assert.deepEqual(lateSubmitOutcome(null), { kind: 'retry' });
});
