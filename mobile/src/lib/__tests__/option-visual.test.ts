/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { optionVisual, type OptionState } from '../option-visual.ts';
import { isIonicon } from './ionicons.ts';

const right = (correct_option: number | null) => ({ is_correct: true, correct_option });
const wrong = (correct_option: number | null) => ({ is_correct: false, correct_option });

test('before answering: idle, and the pick shows while it is being sent', () => {
  assert.equal(optionVisual({ index: 0, selected: null, result: null }).state, 'idle');
  assert.equal(optionVisual({ index: 1, selected: 2, result: null }).state, 'idle');
  assert.equal(optionVisual({ index: 2, selected: 2, result: null }).state, 'picked');
});

test('answered correctly: the pick is correct, the rest dimmed', () => {
  const states = [0, 1, 2, 3].map((index) => optionVisual({ index, selected: 1, result: right(1) }).state);
  assert.deepEqual(states, ['dimmed', 'correct', 'dimmed', 'dimmed']);
});

test('answered wrong: the pick is the wrong pick, the correct option is shown, the rest dimmed', () => {
  const states = [0, 1, 2, 3].map((index) => optionVisual({ index, selected: 3, result: wrong(0) }).state);
  assert.deepEqual(states, ['correct', 'dimmed', 'dimmed', 'wrong-pick']);
});

test('a correct result without correct_option still marks the pick correct', () => {
  assert.equal(optionVisual({ index: 2, selected: 2, result: right(null) }).state, 'correct');
  assert.equal(optionVisual({ index: 0, selected: 2, result: right(null) }).state, 'dimmed');
});

test('a wrong result without correct_option marks only the wrong pick', () => {
  const states = [0, 1, 2].map((index) => optionVisual({ index, selected: 1, result: wrong(null) }).state);
  assert.deepEqual(states, ['dimmed', 'wrong-pick', 'dimmed']);
});

test('a remembered result with no remembered pick: correct option shown, others dimmed', () => {
  assert.equal(optionVisual({ index: 0, selected: undefined, result: wrong(0) }).state, 'correct');
  assert.equal(optionVisual({ index: 1, selected: undefined, result: wrong(0) }).state, 'dimmed');
});

test('letters A-D', () => {
  assert.deepEqual([0, 1, 2, 3].map((index) => optionVisual({ index, selected: null, result: null }).letter), ['A', 'B', 'C', 'D']);
});

test('idle has no icon and no extra label', () => {
  const v = optionVisual({ index: 0, selected: null, result: null });
  assert.equal(v.icon, null);
  assert.equal(v.a11y, '');
});

test('every non-idle state has a real Ionicons icon and a spoken label (colour is never the only signal)', () => {
  const samples: Record<Exclude<OptionState, 'idle'>, ReturnType<typeof optionVisual>> = {
    picked: optionVisual({ index: 0, selected: 0, result: null }),
    correct: optionVisual({ index: 0, selected: 1, result: wrong(0) }),
    'wrong-pick': optionVisual({ index: 1, selected: 1, result: wrong(0) }),
    dimmed: optionVisual({ index: 2, selected: 1, result: wrong(0) }),
  };
  const icons = new Set<string>();
  for (const [state, v] of Object.entries(samples)) {
    assert.equal(v.state, state);
    assert.ok(v.icon && isIonicon(v.icon), `${state}: icon ${v.icon}`);
    assert.ok(v.a11y.trim().length > 0, `${state}: label`);
    icons.add(v.icon);
  }
  assert.equal(icons.size, 4, 'each state has its own icon');
});

test('spoken labels say what happened', () => {
  assert.equal(optionVisual({ index: 0, selected: 1, result: wrong(0) }).a11y, ', correct answer');
  assert.equal(optionVisual({ index: 1, selected: 1, result: wrong(0) }).a11y, ', your answer, incorrect');
  assert.equal(optionVisual({ index: 1, selected: 1, result: right(1) }).a11y, ', your answer, correct');
});
