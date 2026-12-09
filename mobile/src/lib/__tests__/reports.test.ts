/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  AVATAR_FG,
  AVATAR_PALETTE,
  avatarColor,
  classAccuracy,
  contrast,
  overviewA11y,
  overviewLine,
  participationRows,
  participationSplit,
  pctOrDash,
  revisedLabel,
} from '../reports.ts';

test('pctOrDash shows "-" without answers', () => {
  assert.equal(pctOrDash(0, 0), '-');
  assert.equal(pctOrDash(0, 3), '0%');
  assert.equal(pctOrDash(0.756, 4), '76%');
});

test('classAccuracy ignores students with no answers', () => {
  assert.deepEqual(classAccuracy([]), { value: 0, answered: 0 });
  assert.deepEqual(classAccuracy([{ avg_accuracy: 0, questions_answered: 0 }]), { value: 0, answered: 0 });
  const r = classAccuracy([
    { avg_accuracy: 1, questions_answered: 2 },
    { avg_accuracy: 0.5, questions_answered: 2 },
    { avg_accuracy: 0, questions_answered: 0 },
  ]);
  assert.equal(r.value, 0.75);
  assert.equal(r.answered, 4);
});

test('participation rows: pending first, alphabetical within groups', () => {
  const rows = participationRows({
    done: [
      { id: 'd2', name: 'Zed', answered: 3, completed: false },
      { id: 'd1', name: 'Asha', answered: 15, completed: true },
    ],
    pending: [
      { id: 'p2', name: 'Meera' },
      { id: 'p1', name: 'Bala' },
    ],
  });
  assert.deepEqual(rows.map((r) => r.id), ['p1', 'p2', 'd1', 'd2']);
  assert.equal(revisedLabel(rows[0], 15), 'Not started yet');
  assert.equal(revisedLabel(rows[3], 15), 'Revised 3/15');
  assert.equal(revisedLabel(rows[3], null), 'Revised 3');
  assert.equal(revisedLabel(rows[3], 2), 'Revised 3');
  assert.equal(revisedLabel(rows[2], 15), 'Revised 15, all done');
});

test('avatar colour is stable and every fill keeps >= 4.5:1 with the initial', () => {
  assert.equal(avatarColor('abc'), avatarColor('abc'));
  for (const c of AVATAR_PALETTE) assert.ok(contrast(AVATAR_FG, c) >= 4.5, c);
});

const student = (id: string, completed: boolean) => ({ id, name: id, answered: completed ? 15 : 3, completed });

test('participationSplit: done (completed), started, not yet — one part each', () => {
  const s = participationSplit({
    total_students: 6,
    done: [student('a', true), student('b', true), student('c', false)],
    pending: [{ id: 'd', name: 'd' }, { id: 'e', name: 'e' }, { id: 'f', name: 'f' }],
  });
  assert.deepEqual(s, { done: 2, started: 1, notYet: 3, total: 6 });
});

test('participationSplit: the parts always add up to the total, even if the server lists disagree', () => {
  // More listed than total_students (e.g. a student added mid-day): the total grows to fit.
  assert.deepEqual(participationSplit({ total_students: 1, done: [student('a', true)], pending: [{ id: 'b', name: 'b' }] }), { done: 1, started: 0, notYet: 1, total: 2 });
  // Fewer listed than total_students: the rest have not started.
  assert.deepEqual(participationSplit({ total_students: 4, done: [student('a', false)], pending: [] }), { done: 0, started: 1, notYet: 3, total: 4 });
});

test('participationSplit of an empty class', () => {
  assert.deepEqual(participationSplit({ total_students: 0, done: [], pending: [] }), { done: 0, started: 0, notYet: 0, total: 0 });
});

test('overviewLine and overviewA11y say every part in words (colour is never the only signal)', () => {
  const s = { done: 18, started: 7, notYet: 7, total: 32 };
  assert.equal(overviewLine(s), '18 of 32 students done today');
  assert.equal(overviewA11y(s), '18 of 32 students done today, 7 started, 7 not yet');
  assert.equal(overviewLine({ done: 1, started: 0, notYet: 0, total: 1 }), '1 of 1 student done today');
  assert.equal(overviewLine({ done: 0, started: 0, notYet: 0, total: 0 }), 'No students yet');
});
