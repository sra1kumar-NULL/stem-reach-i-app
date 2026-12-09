import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { PracticeDayDto, PracticeDayResponse, PracticeQuestionDto } from '@stemreach/core';
import {
  calendarCell,
  dayStatus,
  dayView,
  earliestMonth,
  keepPages,
  LATE_TOAST_EXPIRED,
  LATE_TOAST_GONE,
  LATE_TOAST_PENDING_FIRST,
  LATE_TOAST_RATE,
  lateSubmitOutcome,
  practiceSubmitOutcome,
  TOAST_DAY_CHANGED,
  monthDays,
  monthQuery,
  pendingCopy,
  practisable,
  reviewAnswer,
  stillOpenDays,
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

test('lateSubmitOutcome: 429 keeps the card with a slow-down toast, never a reload loop', () => {
  assert.deepEqual(lateSubmitOutcome(apiError(429, 'rate_limited')), { kind: 'retry', toast: LATE_TOAST_RATE });
  assert.equal(LATE_TOAST_RATE, 'Too many answers in a short time — try again in a bit.');
});

test('lateSubmitOutcome: 401 and 403 reload the day with neutral copy', () => {
  for (const [status, code] of [[401, 'unauthorized'], [403, 'forbidden']] as const) {
    assert.deepEqual(lateSubmitOutcome(apiError(status, code)), { kind: 'reload', toast: TOAST_DAY_CHANGED }, `${status}`);
  }
  assert.equal(TOAST_DAY_CHANGED, 'Something changed. The day has been refreshed.');
});

test('lateSubmitOutcome: every other 4xx reloads the day with neutral copy ("no longer counts" is only for 409)', () => {
  const cases = [[400, 'bad_request'], [404, 'not_found'], [422, 'invalid'], [499, 'x']] as const;
  for (const [status, code] of cases) {
    assert.deepEqual(lateSubmitOutcome(apiError(status, code)), { kind: 'reload', toast: TOAST_DAY_CHANGED }, `${status} ${code}`);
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

test('practiceSubmitOutcome: a question still pending elsewhere reloads with its own toast', () => {
  assert.deepEqual(practiceSubmitOutcome(apiError(409, 'answer_pending_first', 'This question still counts for 2026-12-07: answer it there first')), {
    kind: 'reload',
    toast: LATE_TOAST_PENDING_FIRST,
  });
  assert.ok(!LATE_TOAST_PENDING_FIRST.includes('2026'), 'our own copy, never the server date or message');
});

test('practiceSubmitOutcome: any other 409 reloads with practice copy, never the late-answer copy', () => {
  for (const code of ['practice_today', 'conflict', 'not_pending']) {
    assert.deepEqual(practiceSubmitOutcome(apiError(409, code)), { kind: 'reload', toast: TOAST_DAY_CHANGED }, code);
  }
});

test('practiceSubmitOutcome: 429 keeps the card with the slow-down toast; everything else keeps the inline Retry', () => {
  assert.deepEqual(practiceSubmitOutcome(apiError(429, 'rate_limited')), { kind: 'retry', toast: LATE_TOAST_RATE });
  for (const e of [apiError(400, 'bad_request'), apiError(404, 'not_found'), apiError(500, 'internal'), apiError(0, 'timeout'), new TypeError('x'), null]) {
    assert.deepEqual(practiceSubmitOutcome(e), { kind: 'retry' });
  }
});

// ── Day view (Task 11) ───────────────────────────────────────────────────────

const SET = '00000000-0000-4000-8000-000000000001';
const SEC = '00000000-0000-4000-8000-0000000000a1';
const q = (id: string, o: Partial<PracticeQuestionDto> = {}): PracticeQuestionDto => ({
  id,
  section_id: SEC,
  type: 'mcq',
  question_text: `Question ${id}`,
  options: ['Red', 'Green', 'Blue', 'Yellow'],
  answer: null,
  status: 'missed',
  ...o,
});
const res = (questions: PracticeQuestionDto[], o: Partial<PracticeDayResponse> = {}): PracticeDayResponse => ({
  daily_set_id: SET,
  date: '2026-12-07',
  questions,
  ...o,
});
const review = (o: Partial<NonNullable<PracticeQuestionDto['review']>> = {}) => ({
  selected_option: 1,
  self_eval: null,
  correct_option: 2,
  explanation: 'Because blue.',
  late: false,
  ...o,
});

test('dayView: answered for review, pending to answer, missed counted, practisable counted', () => {
  const v = dayView(
    res(
      [
        q('a', { status: 'correct', review: review({ selected_option: 2 }) }),
        q('b', { status: 'wrong', review: review({ late: true }) }),
        q('c', { status: 'pending' }),
        q('d', { status: 'pending' }),
        q('e', { status: 'missed' }),
      ],
      { pending_until: '2026-12-14' },
    ),
  );
  assert.deepEqual(v.answered.map((x) => x.id), ['a', 'b']);
  assert.deepEqual(v.pending.map((x) => x.id), ['c', 'd']);
  assert.equal(v.missed, 1);
  assert.equal(v.practisable, 3, 'answered and missed can be practised, pending cannot');
  assert.equal(v.pendingUntil, '2026-12-14');
});

test('dayView: a pre-ADR-0004 API (no pending, pending_until, review or sections) still renders (condition 8)', () => {
  const v = dayView(res([q('a', { status: 'correct' }), q('b', { status: 'wrong' }), q('c', { status: 'missed' })]));
  assert.deepEqual(v.answered.map((x) => x.id), ['a', 'b']);
  assert.deepEqual(v.pending, []);
  assert.equal(v.missed, 1);
  assert.equal(v.practisable, 3);
  assert.equal(v.pendingUntil, null);
});

test('dayView: pending without pending_until keeps the questions; a status from a newer API is ignored', () => {
  const v = dayView(res([q('a', { status: 'pending' }), q('b', { status: 'frozen' as never })], { pending_until: null }));
  assert.deepEqual(v.pending.map((x) => x.id), ['a']);
  assert.equal(v.pendingUntil, null);
  assert.deepEqual(v.answered, []);
  assert.equal(v.missed, 0);
  assert.equal(v.practisable, 0);
});

test('reviewAnswer: MCQ shows the picked and the correct option with their letters', () => {
  const r = reviewAnswer(q('a', { status: 'wrong', review: review({ late: true }) }));
  assert.deepEqual(r, { yours: 'B. Green', correct: 'C. Blue', explanation: 'Because blue.', late: true });
  assert.equal(reviewAnswer(q('a', { status: 'correct', review: review({ selected_option: 2 }) })).yours, 'C. Blue');
});

test('reviewAnswer: flashcard shows the self-grade and the card answer', () => {
  const card = (self_eval: 'got_it' | 'need_practice') =>
    reviewAnswer(q('f', { type: 'flashcard', options: null, answer: 'Photosynthesis', status: 'correct', review: review({ selected_option: null, correct_option: null, self_eval }) }));
  assert.deepEqual(card('got_it'), { yours: 'Got it', correct: 'Photosynthesis', explanation: 'Because blue.', late: false });
  assert.equal(card('need_practice').yours, 'Needed practice');
});

test('reviewAnswer: no review (older API) or out-of-range options never crash or invent an answer', () => {
  assert.deepEqual(reviewAnswer(q('a', { status: 'correct' })), { yours: null, correct: null, explanation: null, late: false });
  const odd = reviewAnswer(q('a', { status: 'wrong', options: ['Only one'], review: review({ selected_option: 3, correct_option: 0, explanation: null }) }));
  assert.deepEqual(odd, { yours: null, correct: 'A. Only one', explanation: null, late: false });
  const flash = reviewAnswer(q('f', { type: 'flashcard', options: null, answer: null, status: 'wrong', review: review({ selected_option: null, self_eval: null }) }));
  assert.equal(flash.yours, null);
  assert.equal(flash.correct, null);
});

test('pendingCopy: the day it counts for and the server date it stays open until', () => {
  assert.equal(pendingCopy('2026-12-07', '2026-12-14'), 'Counts for Mon 7 Dec, marked late. Open until Mon 14 Dec.');
});

test('pendingCopy: without pending_until there is no invented date', () => {
  assert.equal(pendingCopy('2026-12-07', null), 'Counts for Mon 7 Dec, marked late.');
  assert.equal(pendingCopy('2026-12-07', undefined), 'Counts for Mon 7 Dec, marked late.');
});

// ── Calendar (Task 11) ───────────────────────────────────────────────────────

test('monthQuery: the current month asks for the newest days; an older month pages from its end', () => {
  assert.deepEqual(monthQuery('2026-12', '2026-12-09'), { before: null, limit: 31 });
  assert.deepEqual(monthQuery('2026-11', '2026-12-09'), { before: '2026-12-01', limit: 31 });
  assert.deepEqual(monthQuery('2025-12', '2026-01-03'), { before: '2026-01-01', limit: 31 });
  assert.equal(monthQuery('2027-01', '2026-12-09'), null, 'a future month has no past days');
});

test('earliestMonth: known only once the server says there is nothing older', () => {
  const page = (dates: string[], next_before: string | null) => ({ days: dates.map((date, i) => day(String(i), { date })), next_before });
  assert.equal(earliestMonth(page(['2026-12-07', '2026-11-29'], null), '2026-12'), '2026-11');
  assert.equal(earliestMonth(page([], null), '2026-10'), '2026-10');
  assert.equal(earliestMonth(page(['2026-12-07'], '2026-12-07'), '2026-12'), null);
});

test('calendarCell: today opens the feed, done only from feed progress', () => {
  assert.deepEqual(calendarCell('2026-12-09', '2026-12-09', undefined, false), { target: 'feed', state: undefined, label: '9 December, today, open today\'s questions' });
  assert.deepEqual(calendarCell('2026-12-09', '2026-12-09', undefined, true), { target: 'feed', state: 'done', label: '9 December, today, Done, open today\'s questions' });
});

test('calendarCell: past days take their state and open the day; empty and unknown days open nothing', () => {
  const c = (d?: PracticeDayDto) => calendarCell('2026-12-07', '2026-12-09', d, false);
  assert.deepEqual(c(day('x', { date: '2026-12-07', answered: 1, total: 5, missed: 0, pending: 4 })), {
    target: 'day',
    state: 'pending',
    label: '7 December, Pending, 1 of 5 answered, 4 still count',
  });
  assert.deepEqual(c(day('x', { date: '2026-12-07', answered: 2, total: 5, missed: 3 })), { target: 'day', state: 'missed', label: '7 December, Missed, 2 of 5 answered' });
  assert.deepEqual(c(day('x', { date: '2026-12-07', answered: 5, total: 5, missed: 0 })), { target: 'day', state: 'done', label: '7 December, Done, 5 of 5 answered' });
  assert.deepEqual(c(day('x', { date: '2026-12-07', answered: 0, total: 0, missed: 0 })), { target: 'day', state: undefined, label: '7 December, nothing to answer' });
  assert.deepEqual(c(undefined), { target: null, state: undefined, label: '7 December, no questions' });
  assert.deepEqual(calendarCell('2026-12-10', '2026-12-09', undefined, false), { target: null, state: undefined, label: '10 December' });
});

test('calendarCell: one question still pending is spoken in the singular', () => {
  const c = calendarCell('2026-12-07', '2026-12-09', day('x', { date: '2026-12-07', answered: 2, total: 3, missed: 0, pending: 1 }), false);
  assert.equal(c.label, '7 December, Pending, 2 of 3 answered, 1 still counts');
});

test('keepPages: a focus keeps only the visible month and today\'s month (both are reloaded)', () => {
  const pages = { '2026-10': [], '2026-11': [day('n')], '2026-12': [day('d')] };
  assert.deepEqual(Object.keys(keepPages(pages, ['2026-11', '2026-12'])).sort(), ['2026-11', '2026-12']);
  assert.deepEqual(Object.keys(keepPages(pages, ['2026-12', '2026-12'])), ['2026-12']);
  assert.deepEqual(keepPages(pages, ['2027-01']), {}, 'a month not loaded yet is simply absent');
});

test("stillOpenDays: from today's month page only, newest first, and a day's own month page wins", () => {
  // Dec's page (newest 31 sets) still lists Nov 28 as pending; Nov was reloaded after a late answer and shows it done.
  const nov28Pending = day('n28', { date: '2026-11-28', answered: 2, total: 5, missed: 0, pending: 3 });
  const nov28Done = day('n28', { date: '2026-11-28', answered: 5, total: 5, missed: 0, pending: 0 });
  const dec7 = day('d7', { date: '2026-12-07', answered: 1, total: 3, missed: 0, pending: 2 });
  const dec1 = day('d1', { date: '2026-12-01', answered: 0, total: 3, missed: 0, pending: 3 });
  const pages = { '2026-12': [dec7, dec1, nov28Pending], '2026-11': [nov28Done] };
  assert.deepEqual(stillOpenDays(pages, '2026-12').map((d) => d.date), ['2026-12-07', '2026-12-01']);
  // The cell for Nov 28 reads the Nov page: the list and the cells agree.
  assert.equal(dayStatus(monthDays(pages['2026-11'], '2026-11').get('2026-11-28')!), 'done');
  // Without the Nov page, Dec's copy is all there is: Nov 28 is listed.
  assert.deepEqual(stillOpenDays({ '2026-12': [dec7, nov28Pending] }, '2026-12').map((d) => d.date), ['2026-12-07', '2026-11-28']);
  // Other months' pages never add rows; no page for today's month → nothing.
  assert.deepEqual(stillOpenDays({ '2026-11': [nov28Pending] }, '2026-12'), []);
});
