/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { Colors, CSS_ONLY, CSS_VAR_TO_COLOR, JS_ONLY, Status, Subjects, type ColorKey } from '../../constants/palette.ts';
import { PARTICIPATION_STEPS } from '../calendar.ts';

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

  test(`${mode} destructive fill carries a 4.5:1 onDestructive label`, () => {
    assert.ok(ratio(c.onDestructive, c.destructive) >= 4.5);
  });

  test(`${mode} error text is readable on the card and the page`, () => {
    assert.ok(ratio(c.dangerText, c.backgroundElement) >= 4.5);
    assert.ok(ratio(c.dangerText, c.background) >= 4.5);
  });
}

/** Composite `fg` at `alpha` over the opaque `bg` (the soft tints are painted this way). */
const blend = (fg: string, alpha: number, bg: string) =>
  '#' +
  [1, 3, 5]
    .map((i) => {
      const f = parseInt(fg.slice(i, i + 2), 16);
      const b = parseInt(bg.slice(i, i + 2), 16);
      return Math.round(f * alpha + b * (1 - alpha)).toString(16).padStart(2, '0');
    })
    .join('');

const TEXT = 4.5; // normal text
const UI = 3; // icons, rings, state fills and edges (WCAG 1.4.11)

for (const mode of MODES) {
  const c = Colors[mode];
  const page = c.background;
  const card = c.backgroundElement;
  const raised = c.backgroundSelected;

  /** [what, foreground, background, minimum ratio] — the Direction A pairs (ADR-0005). */
  const pairs: [string, string, string, number][] = [
    ['text on page', c.text, page, TEXT],
    ['text on card', c.text, card, TEXT],
    ['text on raised', c.text, raised, TEXT],
    ['secondary text on page', c.textSecondary, page, TEXT],
    ['secondary text on card', c.textSecondary, card, TEXT],
    ['secondary text on raised (dimmed option)', c.textSecondary, raised, TEXT],
    ['onPrimary label on primary', c.onPrimary, c.primary, TEXT],
    ['primary fill vs page', c.primary, page, UI],
    ['primary text / link on page', c.primaryText, page, TEXT],
    ['primary text / link on card', c.primaryText, card, TEXT],
    ['primary text on primarySoft tint', c.primaryText, blend(c.primary, 0.15, card), TEXT],
    ['onReveal label on reveal', c.onReveal, c.reveal, TEXT],
    ['progress bolt icon on card', c.progress, card, UI],
    ['streak flame icon on card', c.streak, card, UI],
    ['streak number on card', c.streakText, card, TEXT],
    ['onOk label on ok fill', c.onOk, c.ok, TEXT],
    ['correct heading on ok tint', c.successText, blend(c.ok, 0.16, card), TEXT],
    ['body text on ok tint', c.text, blend(c.ok, 0.16, card), TEXT],
    ['ok edge vs card', c.ok, card, UI],
    ['wrong heading on wrong tint', c.dangerText, blend(c.wrong, 0.16, card), TEXT],
    ['body text on wrong tint', c.text, blend(c.wrong, 0.16, card), TEXT],
    ['wrong edge vs card', c.wrong, card, UI],
    ['calendar done fill vs page', c.ok, page, UI],
    ['calendar pending ring vs page', c.pending, page, UI],
    ['calendar missed outline vs page', c.missed, page, UI],
    ['calendar today ring vs page', c.today, page, UI],
    ['"Pending" pill text on 18% pending tint', c.text, blend(c.pending, 0.18, card), TEXT],
    ['"Added back for practice" heading on 16% pending tint', c.warnText, blend(c.pending, 0.16, card), TEXT],
    ['body text on 16% pending tint', c.text, blend(c.pending, 0.16, card), TEXT],
    ['pending edge vs card', c.pending, card, UI],
    ['warn text on card', c.warnText, card, TEXT],
    ['warn text on page', c.warnText, page, TEXT],
    ['success text on card', c.successText, card, TEXT],
    ['danger text on page', c.dangerText, page, TEXT],
    ['purple text on card', c.purpleText, card, TEXT],
    ['current strip dot: page-colour number on the text fill', page, c.text, TEXT],
    ['current strip dot ring vs page', c.text, page, UI],
    ['rating Again label on its fill', c.onRatingAgain, c.ratingAgain, TEXT],
    ['rating Hard label on its fill', c.onRatingHard, c.ratingHard, TEXT],
    ['rating Average label on its fill', c.onRatingGood, c.ratingGood, TEXT],
    ['rating Easy label on its fill', c.onRatingEasy, c.ratingEasy, TEXT],
  ];
  // Teacher calendar participation: stepped `ok` tints on the page; the top step is a solid fill.
  for (const [step, { alpha, filled }] of Object.entries(PARTICIPATION_STEPS)) {
    pairs.push(
      filled
        ? [`participation step ${step}: onOk day number on the ok fill`, c.onOk, c.ok, TEXT]
        : [`participation step ${step}: day number on the ${alpha} ok tint`, c.text, blend(c.ok, alpha, page), TEXT],
    );
  }
  // Student calendar state badges sit on a page-colour disc inside the cell.
  pairs.push(
    ['calendar pending badge icon on its page disc', c.pending, page, UI],
    ['calendar missed badge icon on its page disc', c.missed, page, UI],
    ['calendar done cell: onOk day number on the ok fill', c.onOk, c.ok, TEXT],
  );
  for (const [subject, { fill, text }] of Object.entries(Subjects)) {
    pairs.push(
      [`subject ${subject} text on card`, c[text], card, TEXT],
      [`subject ${subject} chip text on its 16% tint`, c[text], blend(c[fill], 0.16, card), TEXT],
      [`subject ${subject} text on raised (key term in answer box)`, c[text], raised, TEXT],
      [`subject ${subject} bar/icon fill on card`, c[fill], card, UI],
      [`subject ${subject} check on its 16% tint over the page (answered strip dot)`, c[text], blend(c[fill], 0.16, page), UI],
      [`subject ${subject} answered-dot edge vs page`, c[fill], page, UI],
      // Teacher home (D6): a selected topic card is the subject tint over the card, edged in the fill.
      [`subject ${subject} selected topic: title on its 16% tint`, c.text, blend(c[fill], 0.16, card), TEXT],
      [`subject ${subject} selected topic: meta on its 16% tint`, c.textSecondary, blend(c[fill], 0.16, card), TEXT],
      [`subject ${subject} selected topic: number on its 16% tint`, c.primaryText, blend(c[fill], 0.16, card), TEXT],
    );
  }

  for (const [what, fg, bg, need] of pairs) {
    test(`${mode} ${what} >= ${need}:1`, () => {
      const r = ratio(fg, bg);
      assert.ok(r >= need, `${fg} on ${bg} = ${r.toFixed(2)}`);
    });
  }

  test(`${mode} primarySoft is primary at 15% alpha`, () => {
    assert.equal(c.primarySoft.toUpperCase(), `${c.primary}26`.toUpperCase());
  });
}

test('light input/outline border stays >= 3:1 on card and page', () => {
  const c = Colors.light;
  assert.ok(ratio(c.border, c.backgroundElement) >= UI, `card ${ratio(c.border, c.backgroundElement).toFixed(2)}`);
  assert.ok(ratio(c.border, c.background) >= UI, `page ${ratio(c.border, c.background).toFixed(2)}`);
});

test('Subjects and Status name real Colors keys', () => {
  for (const v of [...Object.values(Subjects), ...Object.values(Status)]) {
    for (const key of Object.values(v)) assert.ok(key in Colors.light, `${key} is not a Colors key`);
  }
});
