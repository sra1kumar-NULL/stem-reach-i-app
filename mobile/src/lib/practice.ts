/** Pure helpers for the past-questions screens (feedback round D). */
import type { PracticeDayDto } from '@stemreach/core';

/** Days with missed questions first-class; both lists keep the API's newest-first order. */
export function splitDays(days: readonly PracticeDayDto[]): { missed: PracticeDayDto[]; done: PracticeDayDto[] } {
  return { missed: days.filter((d) => d.missed > 0), done: days.filter((d) => d.missed <= 0) };
}

/** Row label: "Missed 3 of 8" or "8 of 8 done", plus " · practised N" once the student has practised that day. */
export function dayLabel(d: PracticeDayDto): string {
  const base = d.missed > 0 ? `Missed ${d.missed} of ${d.total}` : `${d.answered} of ${d.total} done`;
  return d.practiced > 0 ? `${base} · practised ${d.practiced}` : base;
}
