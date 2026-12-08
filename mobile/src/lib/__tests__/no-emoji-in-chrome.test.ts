/// <reference types="node" />
import { test } from 'node:test';

import { assertAllowlisted, scan, sourceFiles, type Allow } from './source-scan.ts';

// ADR-0005 / frontend skill: no emoji in UI chrome (labels, buttons, badges, empty states). Icons
// are Ionicons. Question content may contain emoji, but it comes from the API, not from source.

const FILES = sourceFiles(['app', 'components']);

const RULES = [{ name: 'emoji', re: /\p{Extended_Pictographic}/u }];

/** Shrink-only: an entry with no matching hit fails. Remove an entry when its file is cleaned. */
const ALLOW: Allow[] = [
  { rule: 'emoji', file: 'components/question-card.tsx', reason: 'type chip, hint, options, feedback, Show answer: D2 replaces them with Ionicons' },
  { rule: 'emoji', file: 'components/student/rating-buttons.tsx', reason: 'rating button emoji: D2 replaces them with Ionicons' },
  { rule: 'emoji', file: 'app/(student)/index.tsx', reason: 'feed done / empty states and streak line: D2 replaces them with Ionicons' },
  { rule: 'emoji', file: 'app/(student)/practice.tsx', reason: 'practice empty / done state: D2 replaces them with Ionicons' },
  { rule: 'emoji', file: 'app/(student)/summary.tsx', reason: 'summary hero, streak and footer lines: D5b rebuilds the summary' },
  { rule: 'emoji', file: 'app/(self-study)/index.tsx', reason: 'self-study empty state: outside the Direction A feed steps (follow-up)' },
  { rule: 'emoji', file: 'app/(self-study)/review.tsx', reason: 'deck review chip, done state and Show answer: outside the Direction A feed steps (follow-up)' },
  { rule: 'emoji', file: 'app/(teacher)/reports.tsx', reason: 'teacher reports empty-state line: D6 teacher screens' },
  { rule: 'emoji', file: 'components/coach-overlay.tsx', reason: 'animated pointing finger in the first-run tour: needs an icon-based gesture cue (follow-up)' },
  { rule: 'emoji', file: 'components/error-boundary.tsx', reason: 'crash screen face: renders outside the theme and icon font; follow-up with a static icon' },
  { rule: 'emoji', file: 'components/zettel-text.tsx', reason: 'link marker inside self-study note text: follow-up with an inline Ionicon' },
];

test('no emoji in UI chrome under src/app and src/components', () => {
  assertAllowlisted(scan(FILES, RULES), ALLOW);
});
