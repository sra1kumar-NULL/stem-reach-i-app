/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Colors } from '../../constants/palette.ts';
import { feedBarSubject, subjectColors, subjectForSection, subjectIcon, subjectKey, subjectLabel, softTint, type SubjectKey } from '../subject.ts';
import { isIonicon } from './ionicons.ts';

const s = (id: string, subject?: unknown) => ({ id, section_no: '1.1', name: `Topic ${id}`, chapter: 'Ch', ...(subject === undefined ? {} : { subject }) });

test('subjectKey: the four subjects the API sends', () => {
  assert.equal(subjectKey('physics'), 'physics');
  assert.equal(subjectKey('chemistry'), 'chemistry');
  assert.equal(subjectKey('biology'), 'biology');
  assert.equal(subjectKey('general'), 'general');
});

test('subjectKey: missing (an API older than the subject field) falls back to primary', () => {
  assert.equal(subjectKey(undefined), 'primary');
  assert.equal(subjectKey(null), 'primary');
});

test('subjectKey: an unknown subject from a newer API, or junk, falls back to primary', () => {
  for (const v of ['maths', 'Physics', ' physics', '', 'primary', 'toString', '__proto__', 'constructor', 42, {}, ['physics']]) {
    assert.equal(subjectKey(v), 'primary', JSON.stringify(v));
  }
});

test('subjectForSection: the section the question belongs to', () => {
  const sections = [s('a', 'physics'), s('b', 'biology')];
  assert.equal(subjectForSection(sections, 'b'), 'biology');
  assert.equal(subjectForSection(sections, 'a'), 'physics');
});

test('subjectForSection: missing section, missing list, or no subject → primary', () => {
  assert.equal(subjectForSection([s('a', 'physics')], 'zzz'), 'primary');
  assert.equal(subjectForSection(undefined, 'a'), 'primary');
  assert.equal(subjectForSection(null, 'a'), 'primary');
  assert.equal(subjectForSection([s('a')], 'a'), 'primary', 'old API: no subject on the section');
  assert.equal(subjectForSection([s('a', 'maths')], 'a'), 'primary');
});

test('feedBarSubject: one subject on the day → that subject', () => {
  assert.equal(feedBarSubject([s('a', 'chemistry'), s('b', 'chemistry')]), 'chemistry');
  assert.equal(feedBarSubject([s('a', 'general')]), 'general');
});

test('feedBarSubject: a mixed-subject day, no sections, or an old API → primary', () => {
  assert.equal(feedBarSubject([s('a', 'physics'), s('b', 'biology')]), 'primary');
  assert.equal(feedBarSubject([]), 'primary');
  assert.equal(feedBarSubject(undefined), 'primary');
  assert.equal(feedBarSubject([s('a'), s('b')]), 'primary');
});

test('feedBarSubject: a subject plus a section without one is mixed (never guessed) → primary', () => {
  assert.equal(feedBarSubject([s('a', 'physics'), s('b')]), 'primary');
  assert.equal(feedBarSubject([s('a', 'physics'), s('b', 'maths')]), 'primary');
});

test('subjectColors: every key names real tokens; primary uses the primary tokens', () => {
  const keys: SubjectKey[] = ['physics', 'chemistry', 'biology', 'general', 'primary'];
  for (const k of keys) {
    const { fill, text } = subjectColors(k);
    assert.ok(fill in Colors.light && text in Colors.light, k);
  }
  assert.deepEqual(subjectColors('primary'), { fill: 'primary', text: 'primaryText' });
  assert.deepEqual(subjectColors('chemistry'), { fill: 'subjectChemistry', text: 'subjectChemistryText' });
});

test('softTint: a token at 16% alpha (the chip, dot and feedback tint the contrast tests check)', () => {
  assert.equal(softTint('#88C0D0'), '#88C0D029');
  assert.equal(softTint('#abcdef'), '#abcdef29');
});

test('subjectIcon: one Ionicon per subject, a neutral book for primary (unknown or missing)', () => {
  const keys: SubjectKey[] = ['physics', 'chemistry', 'biology', 'general', 'primary'];
  for (const k of keys) assert.ok(isIonicon(subjectIcon(k)), `${k} → ${subjectIcon(k)}`);
  assert.equal(subjectIcon('physics'), 'planet-outline');
  assert.equal(subjectIcon('chemistry'), 'flask-outline');
  assert.equal(subjectIcon('biology'), 'leaf-outline');
  assert.equal(subjectIcon('general'), 'bulb-outline');
  assert.equal(subjectIcon('primary'), 'book-outline');
  assert.equal(new Set(keys.map(subjectIcon)).size, keys.length, 'icons are distinct');
});

test('subjectLabel: the subject name, or null for primary (nothing to say)', () => {
  assert.equal(subjectLabel('physics'), 'Physics');
  assert.equal(subjectLabel('chemistry'), 'Chemistry');
  assert.equal(subjectLabel('biology'), 'Biology');
  assert.equal(subjectLabel('general'), 'General');
  assert.equal(subjectLabel('primary'), null);
});
