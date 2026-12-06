/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { NATIVE_TYPE, WEB_TYPE } from '../../constants/typography.ts';

const fontsCss = readFileSync(new URL('../../../public/fonts/fonts.css', import.meta.url), 'utf8');
const globalCss = readFileSync(new URL('../../global.css', import.meta.url), 'utf8');
const appFonts = readFileSync(new URL('../../hooks/use-app-fonts.ts', import.meta.url), 'utf8');

const WEIGHT_NAME: Record<string, string> = {
  '400': 'Regular',
  '500': 'Medium',
  '600': 'SemiBold',
  '700': 'Bold',
};

test('each native Type family suffix matches its fontWeight', () => {
  for (const [key, { family, weight }] of Object.entries(NATIVE_TYPE)) {
    const m = /^(Nunito|Fredoka)_(\d{3})([A-Za-z]+)$/.exec(family);
    assert.ok(m, `${key}: unexpected family ${family}`);
    assert.equal(m[2], weight, `${key}: ${family} is weight ${m[2]}, fontWeight is ${weight}`);
    assert.equal(m[3], WEIGHT_NAME[weight], `${key}: ${family} suffix does not name weight ${weight}`);
  }
});

test('only the registered weights are used (Nunito 400/600/700, Fredoka 500/600/700)', () => {
  const allowed: Record<string, string[]> = { Nunito: ['400', '600', '700'], Fredoka: ['500', '600', '700'] };
  for (const { family, weight } of Object.values(NATIVE_TYPE)) {
    const base = family.split('_')[0]!;
    assert.ok(allowed[base]?.includes(weight), `${family} ${weight}`);
  }
});

test('every native family is registered in use-app-fonts.ts', () => {
  for (const { family } of Object.values(NATIVE_TYPE)) {
    assert.match(appFonts, new RegExp(`import \\{ ${family} \\} from '@expo-google-fonts/`), `${family} not imported`);
  }
});

/** First family named in a `--font-x: A, B, ...;` stack in global.css. */
function stackHead(varName: string): string {
  const m = new RegExp(`${varName}:\\s*([^,;]+)`).exec(globalCss);
  assert.ok(m, `${varName} not found in global.css`);
  return m[1]!.trim();
}

type Face = { lo: number; hi: number; file: string };

/** fonts.css faces: family → its weight ranges and font files (Latin faces only). */
function webFaces(): Map<string, Face[]> {
  const faces = new Map<string, Face[]>();
  for (const m of fontsCss.matchAll(/@font-face\{([^}]*)\}/g)) {
    const body = m[1]!;
    if (body.includes('unicode-range')) continue; // Kannada fallbacks share the family name
    const family = /font-family:([^;]+);/.exec(body)![1]!.trim();
    const [lo, hi = lo] = /font-weight:([^;]+);/.exec(body)![1]!.trim().split(/\s+/).map(Number);
    const file = /src:url\(\/fonts\/([^)]+)\.ttf\)/.exec(body)![1]!;
    faces.set(family, [...(faces.get(family) ?? []), { lo: lo!, hi: hi!, file }]);
  }
  return faces;
}

test('every web Type maps to a self-hosted face in public/fonts/fonts.css with the same weight', () => {
  const faces = webFaces();
  for (const [key, { family, weight }] of Object.entries(WEB_TYPE)) {
    const v = /^var\((--font-[a-z]+)\)$/.exec(family);
    assert.ok(v, `${key}: web family must be a CSS stack variable, got ${family}`);
    const head = stackHead(v[1]!);
    const nativeBase = NATIVE_TYPE[key as keyof typeof NATIVE_TYPE].family.split('_')[0];
    assert.equal(head, nativeBase, `${key}: web stack starts with ${head}, native uses ${nativeBase}`);
    assert.equal(weight, NATIVE_TYPE[key as keyof typeof NATIVE_TYPE].weight, `${key}: web and native weights differ`);
    const w = Number(weight);
    const face = (faces.get(head) ?? []).find(({ lo, hi }) => w >= lo && w <= hi);
    assert.ok(face, `${key}: no @font-face for ${head} ${weight} in fonts.css`);
    // The face serving this weight must be the same file the native build loads (no faux weights).
    assert.equal(face.file, NATIVE_TYPE[key as keyof typeof NATIVE_TYPE].family, `${key}: web ${head} ${weight} is served by ${face.file}`);
  }
});

test('web and native declare the same Type keys', () => {
  assert.deepEqual(Object.keys(WEB_TYPE).sort(), Object.keys(NATIVE_TYPE).sort());
});
