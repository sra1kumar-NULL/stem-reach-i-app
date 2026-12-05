import type { PracticeAttemptRequest, PracticeAttemptResponse, PracticeDayResponse, PracticeDaysResponse } from '@stemreach/core';

import { apiFetch } from '@/api/client';

/** Past days, newest first; pass the previous page's `next_before` to load older ones. */
export const getPracticeDays = (before?: string | null) =>
  apiFetch<PracticeDaysResponse>(`/api/practice/days${before ? `?before=${encodeURIComponent(before)}` : ''}`);

/** One past day's answered and missed questions (no answer key). */
export const getPracticeDay = (setId: string) => apiFetch<PracticeDayResponse>(`/api/practice/days/${encodeURIComponent(setId)}`);

/** Grades a practice answer. Never changes the streak, progress or teacher reports. */
export const submitPracticeAttempt = (body: PracticeAttemptRequest) =>
  apiFetch<PracticeAttemptResponse>('/api/practice/attempts', { method: 'POST', body });
