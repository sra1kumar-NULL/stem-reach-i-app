/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { barOffset, CONFETTI_MAX, confettiPieces, MOTION } from '../motion.ts';

test('confettiPieces: at most 14 views, one shot', () => {
  assert.equal(CONFETTI_MAX, 14);
  assert.equal(confettiPieces(['#111111', '#222222']).length, 14);
  assert.ok(confettiPieces(['#111111']).length <= CONFETTI_MAX);
});

test('confettiPieces: only the colours given (the subject colour), cycled', () => {
  const colors = ['#AAAAAA', '#BBBBBB', '#CCCCCC'];
  const pieces = confettiPieces(colors);
  assert.ok(pieces.every((p) => colors.includes(p.color)));
  assert.deepEqual(new Set(pieces.map((p) => p.color)), new Set(colors));
});

test('confettiPieces: no colours → no pieces (never a hard-coded fallback colour)', () => {
  assert.deepEqual(confettiPieces([]), []);
});

test('confettiPieces: deterministic layout, pieces spread across the width', () => {
  const a = confettiPieces(['#AAAAAA']);
  assert.deepEqual(a, confettiPieces(['#AAAAAA']));
  assert.ok(a.some((p) => p.x < 0) && a.some((p) => p.x > 0));
});

test('barOffset: full-width fill translated left by the part not done', () => {
  assert.equal(barOffset(0, 200), -200);
  assert.equal(barOffset(0.25, 200), -150);
  assert.equal(barOffset(1, 200), 0);
});

test('barOffset: clamps out-of-range and junk progress; unmeasured track → 0 (the feed renders the fill only once the track is measured)', () => {
  assert.equal(barOffset(1.8, 200), 0, 'reviews can push answered past total');
  assert.equal(barOffset(-1, 200), -200);
  assert.equal(barOffset(Number.NaN, 200), -200);
  assert.equal(barOffset(0.5, 0), 0);
});

test('motion budget matches the design (transform/opacity only, short)', () => {
  assert.deepEqual(MOTION, { popFrom: 0.8, nudgePx: 4, nudgeMs: 160, risePx: 8, riseMs: 200, pulseTo: 1.15, confettiMs: 1200, barMs: 500 });
});
