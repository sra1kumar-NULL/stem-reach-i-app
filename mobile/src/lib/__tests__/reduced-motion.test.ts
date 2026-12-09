/// <reference types="node" />
import { test } from 'node:test';

import { assertAllowlisted, codeOf, sourceFiles, type Allow, type Hit } from './source-scan.ts';

// ADR-0005 §8 / Direction A review focus 3: every animation goes through useReducedMotion(), so
// "Remove animations" gives an instant state and no confetti. A file that starts an Animated
// animation must read the hook (or take the flag from a parent that does: list it here).

const FILES = sourceFiles(['app', 'components']);
const STARTS = /Animated\.(timing|spring|decay|sequence|parallel|loop)\(/;

/** Shrink-only: an entry with no matching hit fails. Remove an entry when its file reads the hook. */
const ALLOW: Allow[] = [
  { rule: 'motion without useReducedMotion', file: 'app/signup.tsx', reason: 'sign-up decoration float: outside the Direction A steps (follow-up)' },
  { rule: 'motion without useReducedMotion', file: 'components/ui/animated-bar.tsx', reason: 'teacher reports accuracy bars: D6 moves them to the native driver and the hook' },
];

test('every file that starts an animation reads useReducedMotion()', () => {
  const hits: Hit[] = [];
  for (const file of FILES) {
    const code = codeOf(file);
    const line = code.split('\n').findIndex((l) => STARTS.test(l));
    if (line >= 0 && !/useReduced?Motion\(/.test(code)) {
      hits.push({ rule: 'motion without useReducedMotion', file, line: line + 1, text: code.split('\n')[line]!.trim() });
    }
  }
  assertAllowlisted(hits, ALLOW);
});
