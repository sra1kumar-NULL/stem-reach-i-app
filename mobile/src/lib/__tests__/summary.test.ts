import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { PracticeDayDto } from '@stemreach/core';
import {
  COUNT_UP_MS,
  countUpValue,
  encodeTopicCounts,
  MAX_SESSION,
  parseTopicCounts,
  sessionScore,
  summaryTopicRows,
  topicCounts,
  weekStrip,
} from '../summary.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

// ── Session score from the route ────────────────────────────────────────────

test('sessionScore: whole counts with 0 <= correct <= attempted, attempted > 0', () => {
  assert.deepEqual(sessionScore('3', '4'), { correct: 3, attempted: 4, pct: 75 });
  assert.deepEqual(sessionScore('0', '2'), { correct: 0, attempted: 2, pct: 0 });
  assert.deepEqual(sessionScore('2', '3'), { correct: 2, attempted: 3, pct: 67 });
});

test('sessionScore: a hand-typed or refreshed URL never invents a score', () => {
  const bad: [unknown, unknown][] = [
    [undefined, undefined],
    ['0', '0'],
    ['5', '4'],
    ['-1', '2'],
    ['1.5', '2'],
    ['1', '2.0'],
    ['1e1', '20'],
    [' 1', '2'],
    ['', '2'],
    ['0x2', '4'],
    [['1'], ['2']],
    [1, 2],
    ['Infinity', 'Infinity'],
    [String(MAX_SESSION), String(MAX_SESSION + 1)],
  ];
  for (const [c, a] of bad) assert.equal(sessionScore(c, a), null, JSON.stringify([c, a]));
});

test('sessionScore: the cap is a sane session size, inclusive', () => {
  assert.ok(MAX_SESSION >= 30 && MAX_SESSION <= 500);
  assert.deepEqual(sessionScore(String(MAX_SESSION), String(MAX_SESSION)), { correct: MAX_SESSION, attempted: MAX_SESSION, pct: 100 });
});

// ── Per-topic counts (display only) ─────────────────────────────────────────

test('topicCounts groups answered cards by section', () => {
  const counts = topicCounts([
    { sectionId: A, correct: true },
    { sectionId: B, correct: false },
    { sectionId: A, correct: false },
    { sectionId: A, correct: true },
  ]);
  assert.deepEqual(counts, { [A]: { correct: 2, attempted: 3 }, [B]: { correct: 0, attempted: 1 } });
});

test('topicCounts of nothing is empty', () => {
  assert.deepEqual(topicCounts([]), {});
});

test('encodeTopicCounts round-trips through parseTopicCounts', () => {
  const counts = { [A]: { correct: 2, attempted: 3 }, [B]: { correct: 0, attempted: 1 } };
  assert.deepEqual(parseTopicCounts(encodeTopicCounts(counts)), counts);
});

test('parseTopicCounts drops junk: hand-typed URLs never invent a score', () => {
  assert.deepEqual(parseTopicCounts(undefined), {});
  assert.deepEqual(parseTopicCounts(''), {});
  assert.deepEqual(parseTopicCounts(['x']), {});
  const raw = [
    `${A}:2:3`, // ok
    `${B}:4:3`, // correct > attempted
    `${C}:0:0`, // nothing attempted
    'not-a-uuid:1:1',
    `${C}:-1:2`,
    `${C}:1.5:2`,
    `${C}:a:b`,
    `${C}:1`,
  ].join(',');
  assert.deepEqual(parseTopicCounts(raw), { [A]: { correct: 2, attempted: 3 } });
});

test('parseTopicCounts keeps the first entry of a repeated section', () => {
  assert.deepEqual(parseTopicCounts(`${A}:1:1,${A}:0:4`), { [A]: { correct: 1, attempted: 1 } });
});

test('summaryTopicRows follows the feed order, names and subjects; unknown ids are dropped', () => {
  const sections = [
    { id: A, name: 'Field lines', subject: 'physics' },
    { id: B, name: 'Reactions', subject: 'chemistry' },
    { id: C, name: 'Untouched', subject: 'biology' },
  ];
  const counts = { [B]: { correct: 1, attempted: 2 }, [A]: { correct: 3, attempted: 3 }, 'gone': { correct: 1, attempted: 1 } };
  assert.deepEqual(summaryTopicRows(sections, counts), [
    { id: A, name: 'Field lines', subject: 'physics', correct: 3, attempted: 3 },
    { id: B, name: 'Reactions', subject: 'chemistry', correct: 1, attempted: 2 },
  ]);
});

test('summaryTopicRows: an old API without subject, or an unknown subject, falls back to primary', () => {
  const rows = summaryTopicRows(
    [
      { id: A, name: 'Old API' },
      { id: B, name: 'Newer API', subject: 'astronomy' },
    ],
    { [A]: { correct: 1, attempted: 1 }, [B]: { correct: 0, attempted: 1 } },
  );
  assert.deepEqual(rows.map((r) => r.subject), ['primary', 'primary']);
});

test('summaryTopicRows with no sections (feed unreachable) is empty', () => {
  assert.deepEqual(summaryTopicRows(null, { [A]: { correct: 1, attempted: 1 } }), []);
});

// ── This week ───────────────────────────────────────────────────────────────

const day = (date: string, o: Partial<PracticeDayDto> = {}): PracticeDayDto => ({
  daily_set_id: '44444444-4444-4444-8444-444444444444',
  date,
  answered: 5,
  total: 5,
  missed: 0,
  practiced: 0,
  ...o,
});

// Wednesday 9 December 2026.
const TODAY = '2026-12-09';

test('weekStrip is Monday to Sunday of the week holding today', () => {
  const week = weekStrip(TODAY, [], false);
  assert.deepEqual(week.map((d) => d.date), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  assert.deepEqual(week.map((d) => d.letter), ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  assert.deepEqual(week.map((d) => d.isToday), [false, false, true, false, false, false, false]);
});

test('weekStrip: past days take dayStatus, days without a set and future days have no state', () => {
  const week = weekStrip(TODAY, [day('2026-12-08', { answered: 2, total: 5, missed: 1, pending: 2 }), day('2026-12-07')], false);
  assert.equal(week[0]!.state, 'done');
  assert.equal(week[1]!.state, 'pending');
  assert.equal(week[3]!.state, undefined);
  assert.match(week[0]!.label, /^Monday, Done$/);
  assert.match(week[1]!.label, /^Tuesday, Pending$/);
  assert.match(week[4]!.label, /^Friday$/);
});

test('weekStrip: a past day with nothing answered and nothing pending is missed; an empty day has no state', () => {
  const week = weekStrip(TODAY, [day('2026-12-07', { answered: 0, missed: 5 }), day('2026-12-08', { total: 0, answered: 0 })], false);
  assert.equal(week[0]!.state, 'missed');
  assert.equal(week[1]!.state, undefined);
});

test('weekStrip: today is done only from feed progress, never from a /days entry', () => {
  assert.equal(weekStrip(TODAY, [day(TODAY)], false)[2]!.state, undefined);
  const done = weekStrip(TODAY, [], true)[2]!;
  assert.equal(done.state, 'done');
  assert.equal(done.label, 'Wednesday, today, Done');
  assert.equal(weekStrip(TODAY, [], false)[2]!.label, 'Wednesday, today');
});

test('weekStrip ignores days outside the week', () => {
  const week = weekStrip(TODAY, [day('2026-12-06'), day('2026-12-14')], false);
  assert.ok(week.every((d) => d.state === undefined));
});

test('weekStrip on a Monday and a Sunday', () => {
  assert.equal(weekStrip('2026-12-07', [], false)[0]!.isToday, true);
  assert.equal(weekStrip('2026-12-13', [], false)[6]!.isToday, true);
  assert.equal(weekStrip('2026-12-13', [], false)[0]!.date, '2026-12-07');
});

// ── Count-up ────────────────────────────────────────────────────────────────

test('count-up runs 600 ms and ends exactly on the target', () => {
  assert.equal(COUNT_UP_MS, 600);
  assert.equal(countUpValue(0, 12), 0);
  assert.equal(countUpValue(COUNT_UP_MS, 12), 12);
  assert.equal(countUpValue(COUNT_UP_MS * 3, 12), 12);
});

test('count-up only climbs, in whole numbers', () => {
  let prev = -1;
  for (let t = 0; t <= COUNT_UP_MS; t += 16) {
    const v = countUpValue(t, 15);
    assert.ok(Number.isInteger(v));
    assert.ok(v >= prev && v <= 15);
    prev = v;
  }
});

test('count-up of zero or junk is zero', () => {
  assert.equal(countUpValue(300, 0), 0);
  assert.equal(countUpValue(300, Number.NaN), 0);
  assert.equal(countUpValue(Number.NaN, 5), 0);
});
