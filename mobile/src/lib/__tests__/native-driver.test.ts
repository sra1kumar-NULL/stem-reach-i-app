/// <reference types="node" />
import { test } from 'node:test';

import { assertAllowlisted, scan, sourceFiles, type Allow } from './source-scan.ts';

// ADR-0005 §8: motion is Animated with the native driver (transform and opacity only), so it runs
// on the UI thread on low-end phones. A JS-driven animation (width, height, colour) needs an entry.

const FILES = sourceFiles(['app', 'components', 'hooks']);

const RULES = [{ name: 'JS-driven animation', re: /useNativeDriver\s*[:=]\s*\{?\s*false/ }];

/** Shrink-only: an entry with no matching hit fails. Remove an entry when its file moves to the native driver. */
const ALLOW: Allow[] = [
];

test('every Animated animation uses the native driver', () => {
  assertAllowlisted(scan(FILES, RULES), ALLOW);
});
