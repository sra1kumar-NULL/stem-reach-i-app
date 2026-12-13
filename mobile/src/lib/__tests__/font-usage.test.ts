/// <reference types="node" />
import { test } from 'node:test';

import { assertAllowlisted, scan, sourceFiles, type Allow } from './source-scan.ts';

// ADR-0005: weight is set only through Type.* (constants/typography.ts), which names the font file
// for each weight. Only registered weights exist, so there is no 800.

const UI = sourceFiles(['app', 'components']);
const OUTSIDE_CONSTANTS = sourceFiles(['app', 'components', 'hooks', 'lib', 'state', 'api']);

const ALLOW: Allow[] = [
  {
    rule: 'fontWeight literal',
    file: 'components/students/reset-sheets.tsx',
    reason: 'one-time password in the system monospace face (tells l/1/I and 0/O apart); Type.* has no mono key',
  },
];

test('no font-extrabold, no 800 weight, no fontFamily: Fonts.sans|rounded, no fontWeight literal outside constants/', () => {
  const hits = [
    ...scan(OUTSIDE_CONSTANTS, [
      { name: 'font-extrabold', re: /\bfont-extrabold\b/ },
      { name: '800 weight', re: /['"]800['"]|fontWeight\s*:\s*800\b/ },
      { name: 'fontWeight literal', re: /\bfontWeight\s*:/ },
    ]),
    ...scan(UI, [{ name: 'Fonts.sans|rounded', re: /\bFonts\.(sans|rounded)\b/ }]),
  ];
  assertAllowlisted(hits, ALLOW);
});
