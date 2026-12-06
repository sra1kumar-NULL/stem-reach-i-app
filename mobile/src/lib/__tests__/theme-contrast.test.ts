/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { Colors, CSS_ONLY, CSS_VAR_TO_COLOR, JS_ONLY, type ColorKey } from '../../constants/palette.ts';

// palette.ts is import-free, so the tokens that ship are tested directly. global.css is the
// second channel (uniwind classes); the parity tests below hold the two equal.
const css = readFileSync(new URL('../../global.css', import.meta.url), 'utf8');

type Mode = 'light' | 'dark';
const MODES: Mode[] = ['light', 'dark'];

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '');

/** The `--name: value;` declarations inside `@variant <mode> { ... }`. */
function variantVars(mode: Mode): Map<string, string> {
  const start = css.indexOf(`@variant ${mode} {`);
  assert.ok(start >= 0, `@variant ${mode} not found in global.css`);
  let depth = 0;
  let end = -1;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  const body = stripComments(css.slice(start, end));
  const vars = new Map<string, string>();
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) vars.set(m[1]!, m[2]!.trim());
  return vars;
}

/** `R G B` (the format every @variant colour uses) → `#RRGGBB`. */
const cssToHex = (v: string) => {
  const parts = v.split(/\s+/).map(Number);
  assert.equal(parts.length, 3, `expected "R G B", got "${v}"`);
  return '#' + parts.map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
};

const lum = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

for (const mode of MODES) {
  test(`every --var in @variant ${mode} equals its Colors mirror`, () => {
    const vars = variantVars(mode);
    assert.ok(vars.size > 0);
    for (const [name, value] of vars) {
      if (name in CSS_ONLY) continue;
      const key = (CSS_VAR_TO_COLOR as Record<string, ColorKey | undefined>)[name];
      assert.ok(key, `${name} is in global.css but neither mapped in CSS_VAR_TO_COLOR nor listed in CSS_ONLY`);
      assert.equal(cssToHex(value), Colors[mode][key].toUpperCase(), `${mode} ${name} vs Colors.${mode}.${key}`);
    }
  });

  test(`every mapped and CSS-only var exists in @variant ${mode} (no stale entries)`, () => {
    const vars = variantVars(mode);
    for (const name of Object.keys(CSS_VAR_TO_COLOR)) assert.ok(vars.has(name), `CSS_VAR_TO_COLOR lists ${name}, missing in @variant ${mode}`);
    for (const name of Object.keys(CSS_ONLY)) assert.ok(vars.has(name), `CSS_ONLY lists ${name}, missing in @variant ${mode}`);
  });
}

test('every Colors key has a CSS mirror or is listed in JS_ONLY, never both', () => {
  const mirrored = new Set<string>(Object.values(CSS_VAR_TO_COLOR));
  for (const key of Object.keys(Colors.light)) {
    const jsOnly = key in JS_ONLY;
    assert.ok(mirrored.has(key) !== jsOnly, `Colors.${key}: ${jsOnly ? 'listed in JS_ONLY but also mapped' : 'has no CSS variable and is not in JS_ONLY'}`);
  }
  for (const key of Object.keys(JS_ONLY)) assert.ok(key in Colors.light, `JS_ONLY lists ${key}, which is not a Colors key`);
});

test('light and dark declare the same Colors keys', () => {
  assert.deepEqual(Object.keys(Colors.dark).sort(), Object.keys(Colors.light).sort());
});

for (const mode of MODES) {
  const c = Colors[mode];

  test(`${mode} primary fill carries a 4.5:1 onPrimary label`, () => {
    assert.ok(ratio(c.onPrimary, c.primary) >= 4.5, `${ratio(c.onPrimary, c.primary).toFixed(2)}`);
  });

  test(`${mode} destructive fill carries a 4.5:1 white label`, () => {
    assert.ok(ratio('#FFFFFF', c.destructive) >= 4.5);
  });

  test(`${mode} error text is readable on the card and the page`, () => {
    assert.ok(ratio(c.dangerText, c.backgroundElement) >= 4.5);
    assert.ok(ratio(c.dangerText, c.background) >= 4.5);
  });
}
