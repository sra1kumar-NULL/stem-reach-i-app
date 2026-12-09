import type {
  ActivationRangeResponse,
  CalendarDayResponse,
  CalendarMonthResponse,
  DayQuestionsResponse,
  PlanActivationsRequest,
} from '@stemreach/core';

import { apiFetch } from '@/api/client';

/** `month` is `YYYY-MM`. Only days with data are returned. */
export const getCalendarMonth = (month: string) =>
  apiFetch<CalendarMonthResponse>(`/api/calendar?month=${encodeURIComponent(month)}`);

export const getCalendarDay = (date: string) =>
  apiFetch<CalendarDayResponse>(`/api/calendar/day?date=${encodeURIComponent(date)}`);

/** Teacher, read-only: per activated topic, the questions students can be served now (capped per topic). */
export const getDayQuestions = (date: string) =>
  apiFetch<DayQuestionsResponse>(`/api/calendar/day/questions?date=${encodeURIComponent(date)}`);

/** Max 62 days per call (server-enforced). */
export const getActivationRange = (from: string, to: string) =>
  apiFetch<ActivationRangeResponse>(
    `/api/activations/range?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );

/** Dates must be today or later (school timezone); replaces existing activations on those dates. */
export const planActivations = (body: PlanActivationsRequest) =>
  apiFetch<ActivationRangeResponse>('/api/activations/plan', { method: 'POST', body });
