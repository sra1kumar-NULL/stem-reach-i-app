/// <reference types="node" />
import { test } from 'node:test';

import { assertAllowlisted, scan, sourceFiles, type Allow } from './source-scan.ts';

// ADR-0005: every colour is a token in constants/palette.ts (mirrored in global.css). Screens and
// components read useTheme() / Accents / a uniwind class; they never contain a colour literal or
// reach into the raw Nord palette.

const FILES = sourceFiles(['app', 'components']);

const RULES = [
  { name: 'hex literal', re: /(?<![\w&$])#(?:[0-9A-Fa-f]{8}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{3,4})(?![0-9A-Za-z_])/ },
  { name: 'rgb()', re: /\brgba?\(/ },
  { name: 'white/black', re: /['"`](?:white|black)['"`]/ },
  { name: 'white/black class', re: /\b(?:text-white|bg-white|text-black)\b/ },
  { name: 'raw Nord', re: /\bNord\./ },
];

/** Shrink-only: an entry with no matching hit fails. Add one only with a file, a reason and the step that removes it. */
const ALLOW: Allow[] = [];

test('no colour literals or raw Nord.* in src/app and src/components', () => {
  assertAllowlisted(scan(FILES, RULES), ALLOW);
});
