import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { TeacherQuestionDto } from '@stemreach/core';
import {
  dayListTitle,
  dayQuestionsHref,
  isIsoDate,
  participationHref,
  questionKey,
  servedA11y,
  servedChips,
  truncatedNote,
} from '../day-questions.ts';

const mcq = (o: Partial<TeacherQuestionDto> = {}): TeacherQuestionDto => ({
  id: '11111111-1111-4111-8111-111111111111',
  section_id: '22222222-2222-4222-8222-222222222222',
  type: 'mcq',
  language: 'en',
  difficulty: 'easy',
  question_text: 'The region around a magnet is its:',
  options: ['Electric field', 'Magnetic field', 'Gravitational field', 'Electrostatic field'],
  answer: null,
  explanation: 'Where its influence can be detected.',
  enabled: true,
  created_by: null,
  created_at: '2026-12-06T06:57:36.814Z',
  correct_option: 1,
  hint: 'Named after the area it covers.',
  ...o,
});

test('isIsoDate accepts a real YYYY-MM-DD only', () => {
  assert.equal(isIsoDate('2026-12-09'), true);
  for (const v of ['2026-13-01', '2026-12-32', '2026-2-01', '09-12-2026', '', undefined, null, 20261209, ['2026-12-09'], '2026-12-09T00:00']) {
    assert.equal(isIsoDate(v), false, JSON.stringify(v));
  }
});

test('dayQuestionsHref carries the date, encoded', () => {
  assert.equal(dayQuestionsHref('2026-12-09'), '/(teacher)/day-questions?date=2026-12-09');
});

test('participationHref carries the date; without one it is today (the API resolves it)', () => {
  assert.equal(participationHref('2026-12-09'), '/(teacher)/participation?date=2026-12-09');
  assert.equal(participationHref(), '/(teacher)/participation');
});

test('isIsoDate rejects impossible calendar days (the participation route used a shape-only regex)', () => {
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate('2026-02-29'), false);
  assert.equal(isIsoDate('2028-02-29'), true);
  assert.equal(isIsoDate('2026-04-31'), false);
  assert.equal(isIsoDate('0000-00-00'), false);
});

test("dayListTitle: today's questions for today, else the short date", () => {
  assert.equal(dayListTitle('2026-12-09', '2026-12-09'), "Today's questions");
  assert.equal(dayListTitle('2026-12-07', '2026-12-09'), 'Questions for Mon 7 Dec');
  assert.equal(dayListTitle('2026-12-07', null), 'Questions for Mon 7 Dec');
});

test('servedChips: one count per language preference, in a fixed order', () => {
  assert.deepEqual(servedChips({ en: 5, kn: 2, both: 5 }), [
    { label: 'English', count: 5 },
    { label: 'Kannada', count: 2 },
    { label: 'Both languages', count: 5 },
  ]);
});

test('servedA11y says it per student, per language', () => {
  assert.equal(servedA11y({ en: 5, kn: 0, both: 5 }), 'Each student is served 5 questions in English, 0 in Kannada, 5 with both languages');
});

test('questionKey (MCQ): every option with its letter, the correct one marked, and the key spelled out', () => {
  const k = questionKey(mcq());
  assert.deepEqual(k.options, [
    { letter: 'A', text: 'Electric field', correct: false },
    { letter: 'B', text: 'Magnetic field', correct: true },
    { letter: 'C', text: 'Gravitational field', correct: false },
    { letter: 'D', text: 'Electrostatic field', correct: false },
  ]);
  assert.equal(k.correct, 'B. Magnetic field');
  assert.equal(k.hint, 'Named after the area it covers.');
  assert.equal(k.explanation, 'Where its influence can be detected.');
  assert.deepEqual(k.meta, ['Multiple choice', 'Easy', 'English']);
});

test('questionKey (MCQ): an API without correct_option, or one out of range, marks nothing (never guessed)', () => {
  for (const correct_option of [undefined, null, 4, -1]) {
    const k = questionKey(mcq({ correct_option: correct_option as number | null | undefined }));
    assert.equal(k.correct, null, String(correct_option));
    assert.ok(k.options!.every((o) => !o.correct));
  }
});

test('questionKey (flashcard): no options, the answer is the key; Kannada and hard are labelled', () => {
  const k = questionKey(mcq({ type: 'flashcard', options: null, answer: '  North to south  ', correct_option: null, language: 'kn', difficulty: 'hard' }));
  assert.equal(k.options, null);
  assert.equal(k.correct, 'North to south');
  assert.deepEqual(k.meta, ['Flashcard', 'Hard', 'Kannada']);
});

test('questionKey: blank hint, explanation or answer read as missing', () => {
  const k = questionKey(mcq({ type: 'flashcard', options: null, answer: '  ', hint: ' ', explanation: '' }));
  assert.equal(k.correct, null);
  assert.equal(k.hint, null);
  assert.equal(k.explanation, null);
  assert.equal(questionKey(mcq({ hint: undefined, explanation: null })).hint, null);
});

test('truncatedNote names how many are shown', () => {
  assert.equal(truncatedNote(200), 'Showing the first 200. This topic has more questions students can be served.');
});
