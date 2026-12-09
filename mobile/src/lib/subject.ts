/**
 * Subject colour, decided by a whitelist (ADR-0005 §6). The API sends `SectionDto.subject?`; this
 * build knows the four subjects below. Anything missing (an API older than the field), unknown (a
 * newer API's subject) or junk falls back to `primary`. Never inferred from chapter or topic names.
 * Pure: imports only the import-free palette, so it runs under `node --test`.
 */
import type { SectionDto, Subject } from '@stemreach/core';

import { Subjects, type ColorKey } from '../constants/palette.ts';

export type SubjectKey = Subject | 'primary';

/**
 * Typed against core's SUBJECT and the palette: a subject added to the contract is a compile error
 * here until it gets a whitelist entry and its tokens (older builds keep showing primary).
 */
const SUBJECT_COLORS: Record<Subject, { fill: ColorKey; text: ColorKey }> = Subjects;
const PRIMARY = { fill: 'primary', text: 'primaryText' } as const satisfies { fill: ColorKey; text: ColorKey };

export function subjectKey(value: unknown): SubjectKey {
  return typeof value === 'string' && Object.hasOwn(SUBJECT_COLORS, value) ? (value as Subject) : 'primary';
}

type SectionLike = Pick<SectionDto, 'id'> & { subject?: unknown };

/** The subject of the section `id` belongs to; primary when the section or its subject is missing. */
export function subjectForSection(sections: readonly SectionLike[] | null | undefined, id: string): SubjectKey {
  return subjectKey(sections?.find((s) => s.id === id)?.subject);
}

/** The feed's progress-bar subject: the day's one subject, else primary (mixed, none, or old API). */
export function feedBarSubject(sections: readonly SectionLike[] | null | undefined): SubjectKey {
  const keys = new Set((sections ?? []).map((s) => subjectKey(s.subject)));
  return keys.size === 1 ? [...keys][0]! : 'primary';
}

/** Token names for a subject: `fill` (chip, bar, dots, icons) and `text` (labels on card and tints). */
export function subjectColors(key: SubjectKey): { fill: ColorKey; text: ColorKey } {
  return key === 'primary' ? PRIMARY : SUBJECT_COLORS[key];
}

/** Ionicons glyph per subject (summary topic rows, teacher chapter heads); a neutral book for primary. */
export type SubjectIcon = 'planet-outline' | 'flask-outline' | 'leaf-outline' | 'bulb-outline' | 'book-outline';

const SUBJECT_META: Record<Subject, { icon: SubjectIcon; label: string }> = {
  physics: { icon: 'planet-outline', label: 'Physics' },
  chemistry: { icon: 'flask-outline', label: 'Chemistry' },
  biology: { icon: 'leaf-outline', label: 'Biology' },
  general: { icon: 'bulb-outline', label: 'General' },
};

export function subjectIcon(key: SubjectKey): SubjectIcon {
  return key === 'primary' ? 'book-outline' : SUBJECT_META[key].icon;
}

/** The subject's name; null for primary (unknown or missing: say nothing rather than guess). */
export function subjectLabel(key: SubjectKey): string | null {
  return key === 'primary' ? null : SUBJECT_META[key].label;
}

/**
 * A token at 16% alpha: the subject chip and answered-dot tint, and the answer-feedback tint
 * (theme-contrast.test.ts checks text on each, per mode).
 */
export function softTint(hex: string): string {
  return `${hex}29`;
}
