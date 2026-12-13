/**
 * Pure helpers for the teacher's read-only day question list (calendar plan Task 12):
 * `GET /api/calendar/day/questions?date=` per activated topic. Nothing here grades or edits.
 */
import type { TeacherQuestionDto } from '@stemreach/core';

import { daysInMonth, formatShortDate } from './calendar.ts';

/** A real `YYYY-MM-DD` (route params are untrusted: a hand-typed URL can carry anything). */
export function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

/** The screen's route for a day (reached from teacher home and the teacher Calendar). */
export function dayQuestionsHref(date: string): string {
  return `/(teacher)/day-questions?date=${encodeURIComponent(date)}`;
}

/** Participation for a day (the Calendar day panel, the day list); no date = the school's today. */
export function participationHref(date?: string): string {
  return date ? `/(teacher)/participation?date=${encodeURIComponent(date)}` : '/(teacher)/participation';
}

export function dayListTitle(date: string, today: string | null): string {
  return date === today ? "Today's questions" : `Questions for ${formatShortDate(date)}`;
}

type Served = { en: number; kn: number; both: number };

/** How many questions each student is served from a topic, per language preference. */
export function servedChips(s: Served): { label: string; count: number }[] {
  return [
    { label: 'English', count: s.en },
    { label: 'Kannada', count: s.kn },
    { label: 'Both languages', count: s.both },
  ];
}

export function servedA11y(s: Served): string {
  return `Each student is served ${s.en} questions in English, ${s.kn} in Kannada, ${s.both} with both languages`;
}

export function truncatedNote(shown: number): string {
  return `Showing the first ${shown}. This topic has more questions students can be served.`;
}

export interface KeyOption {
  letter: string;
  text: string;
  correct: boolean;
}

export interface QuestionKey {
  /** Type, difficulty, language: spelled out for the badges. */
  meta: string[];
  /** MCQ options in order with the correct one marked; null for flashcards. */
  options: KeyOption[] | null;
  /** "B. Magnetic field" for an MCQ, the answer for a flashcard; null when the API sent no key. */
  correct: string | null;
  hint: string | null;
  explanation: string | null;
}

const text = (v: string | null | undefined): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type KeyFields = Pick<TeacherQuestionDto, 'type' | 'options' | 'answer' | 'explanation' | 'difficulty' | 'language' | 'correct_option' | 'hint'>;

/** What the list shows for one question. A missing or out-of-range `correct_option` marks nothing. */
export function questionKey(q: KeyFields): QuestionKey {
  const meta = [q.type === 'mcq' ? 'Multiple choice' : 'Flashcard', cap(q.difficulty), q.language === 'kn' ? 'Kannada' : 'English'];
  const base = { meta, hint: text(q.hint), explanation: text(q.explanation) };
  if (q.type !== 'mcq') return { ...base, options: null, correct: text(q.answer) };
  const ci = q.correct_option;
  const options = (q.options ?? []).map((t, i) => ({ letter: 'ABCD'[i] ?? String(i + 1), text: t, correct: ci === i }));
  const hit = options.find((o) => o.correct);
  return { ...base, options, correct: hit ? `${hit.letter}. ${hit.text}` : null };
}
