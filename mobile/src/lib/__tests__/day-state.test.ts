/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { PracticeDayDto } from '@stemreach/core';
import { DAY_STATE_LEGEND, DAY_STATE_VISUALS, dayStateVisual, type DayStateVisual } from '../calendar.ts';
import { dayStatus, type DayStatus } from '../practice.ts';
import { isIonicon } from './ionicons.ts';

const day = (o: Partial<PracticeDayDto>): PracticeDayDto => ({ daily_set_id: 'a', date: '2026-12-01', answered: 0, total: 5, missed: 0, practiced: 0, ...o });

// Compile-time: every state dayStatus can return has a visual (tsc fails here if one is added without one).
const covered: Record<DayStatus, DayStateVisual> = DAY_STATE_VISUALS;

test('dayStateVisual composes dayStatus: each day maps to its own visual', () => {
  const cases: [PracticeDayDto, DayStatus][] = [
    [day({ answered: 5 }), 'done'],
    [day({ answered: 2, pending: 3 }), 'pending'],
    [day({ answered: 2, missed: 3, pending: 0 }), 'missed'],
    [day({ answered: 2, missed: 3 }), 'missed'], // pre-ADR-0004 API: no pending field
    [day({ total: 0 }), 'empty'],
  ];
  for (const [d, status] of cases) {
    assert.equal(dayStatus(d), status);
    assert.equal(dayStateVisual(dayStatus(d)).state, status);
  }
  assert.equal(Object.keys(covered).length, 4);
});

test('done = filled, pending = ring + clock badge, missed = dashed + minus badge (colour is never the only signal)', () => {
  assert.deepEqual(
    DAY_STATE_LEGEND.map((s) => [s, DAY_STATE_VISUALS[s].shape, DAY_STATE_VISUALS[s].badge]),
    [
      ['done', 'filled', null],
      ['pending', 'ring', 'time'],
      ['missed', 'dashed', 'remove'],
    ],
  );
});

test('legend states each have a distinct shape, a text label and a status tone; badges are real Ionicons', () => {
  const shapes = new Set(DAY_STATE_LEGEND.map((s) => DAY_STATE_VISUALS[s].shape));
  assert.equal(shapes.size, DAY_STATE_LEGEND.length);
  for (const s of DAY_STATE_LEGEND) {
    const v = DAY_STATE_VISUALS[s];
    assert.ok(v.label.trim().length > 0, s);
    assert.ok(v.tone, s);
    if (v.badge) assert.ok(isIonicon(v.badge), `${s}: ${v.badge}`);
  }
});

test('missed is neutral, never red', () => {
  assert.equal(DAY_STATE_VISUALS.missed.tone, 'missed');
});

test('an unknown status (a newer API) or junk renders as an empty day, never crashes', () => {
  for (const v of ['frozen', '', 'toString', '__proto__', undefined, null, 3]) {
    const r = dayStateVisual(v);
    assert.equal(r.state, 'empty', String(v));
    assert.equal(r.shape, 'none');
  }
});

test('lib/calendar.ts stays import-free', () => {
  const src = readFileSync(new URL('../calendar.ts', import.meta.url), 'utf8');
  assert.equal(/^\s*import\s/m.test(src), false);
});
