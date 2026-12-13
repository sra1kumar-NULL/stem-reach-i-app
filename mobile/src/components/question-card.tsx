import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

import { Confetti } from '@/components/confetti';
import { RatingButtons, type RatingValue } from '@/components/student/rating-buttons';
import { hapticError, hapticFlip, hapticLight, hapticSuccess } from '@/components/haptics';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Text as UIText } from '@/components/ui/text';
import { type ColorKey, Type } from '@/constants/theme';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useTheme } from '@/hooks/use-theme';
import { toFriendlyError } from '@/lib/friendly-error';
import { MOTION } from '@/lib/motion';
import { optionVisual, type OptionState } from '@/lib/option-visual';
import { softTint, subjectColors, type SubjectKey } from '@/lib/subject';
import type { PracticeAttemptResponse, QuestionDto, SelfEval, SubmissionRequest } from '@stemreach/core';

/** The graded part of an answer (daily submission or practice attempt). */
export type AnswerResult = PracticeAttemptResponse;
/** What the student answered: an MCQ option or a flashcard self-evaluation. */
export type AnswerBody = Pick<SubmissionRequest, 'selected_option' | 'self_eval'>;

interface Props {
  question: QuestionDto;
  /** Meta line next to the type badge, e.g. "Electricity · Card 2 of 12". */
  label: string;
  onSubmit: (questionId: string, body: AnswerBody) => Promise<AnswerResult>;
  onAnswered: (isCorrect: boolean, result: AnswerResult, selected?: number) => void;
  onAdvance: () => void;
  /** True when nothing else is left to answer; the Next button reads "Finish". */
  isLast?: boolean;
  /** Mount already answered (the pager remembers results when a card scrolls out of the render window). */
  initialResult?: AnswerResult;
  /** The MCQ option picked with `initialResult`. */
  initialSelected?: number;
  /** Colours the type chip (subject.ts decides; primary when unknown). Never used on options. */
  subject?: SubjectKey;
}

/** One question card (MCQ or flashcard) for the vertical feed: content height, top-aligned. */
export function QuestionCard({ question, label, onSubmit, onAnswered, onAdvance, isLast = false, initialResult, initialSelected, subject = 'primary' }: Props) {
  const [selected, setSelected] = useState<number | null>(initialSelected ?? null);
  const [result, setResult] = useState<AnswerResult | null>(initialResult ?? null);
  /** True until the first effect run when the card mounted already answered: no re-announce, no auto-advance. */
  const restoredRef = useRef(initialResult != null);
  const [busy, setBusy] = useState(false);
  const [confetti, setConfetti] = useState(false);
  /** Last submit failure — shown inline with Retry instead of silently resetting the card. */
  const [submitError, setSubmitError] = useState<string | null>(null);
  /** Flashcard grade whose submit failed, for Retry. */
  const [pendingEval, setPendingEval] = useState<SelfEval | null>(null);
  const restoredFlashcard = initialResult != null && question.type !== 'mcq';
  const [flipped, setFlipped] = useState(restoredFlashcard);
  const entry = useRef(new Animated.Value(0)).current;
  /** Answer feedback: rises 8 px and fades in (0 → 1). */
  const pop = useRef(new Animated.Value(initialResult != null ? 1 : 0)).current;
  /** Correct option's check icon scale (0.8 → 1). */
  const checkPop = useRef(new Animated.Value(initialResult != null ? 1 : MOTION.popFrom)).current;
  /** Wrong pick's sideways nudge in px. */
  const nudge = useRef(new Animated.Value(0)).current;
  const flip = useRef(new Animated.Value(restoredFlashcard ? 1 : 0)).current;
  // Latest onAdvance without re-running the post-answer effect (parents pass a fresh closure every render).
  const advanceRef = useRef(onAdvance);
  advanceRef.current = onAdvance;
  const isMcq = question.type === 'mcq';
  const hintText = question.hint?.trim() || null;
  /** Local to the card: closed whenever a card mounts; toggling never submits or changes progress. */
  const [hintOpen, setHintOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const theme = useTheme();
  const reduceRef = useRef(reduceMotion);
  reduceRef.current = reduceMotion;

  /** Spring to `toValue`, or jump there when the OS asks for reduced motion. */
  const settle = (value: Animated.Value, toValue: number, friction: number, tension: number) => {
    if (reduceRef.current) {
      value.setValue(toValue);
      return;
    }
    Animated.spring(value, { toValue, useNativeDriver: true, friction, tension }).start();
  };

  useEffect(() => {
    if (reduceRef.current) entry.setValue(1);
    else Animated.spring(entry, { toValue: 1, useNativeDriver: true, friction: 8, tension: 55 }).start();
  }, [entry]);

  // After answering: announce the feedback, and auto-advance only when there
  // is nothing to read (no explanation) and no screen reader is running —
  // otherwise the explicit Next button is the way on (WCAG 2.2.1).
  useEffect(() => {
    if (result == null) return;
    if (restoredRef.current) {
      restoredRef.current = false;
      return;
    }
    // Feedback rises and fades in; correct: the check pops; wrong: the pick nudges (2 x 4 px).
    // Reduced motion: every value jumps to its end state.
    if (reduceRef.current) {
      pop.setValue(1);
      checkPop.setValue(1);
    } else {
      Animated.timing(pop, { toValue: 1, duration: MOTION.riseMs, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      if (isMcq && result.is_correct) Animated.spring(checkPop, { toValue: 1, useNativeDriver: true, friction: 4, tension: 120 }).start();
      else checkPop.setValue(1);
      if (isMcq && !result.is_correct) {
        const step = MOTION.nudgeMs / 4;
        Animated.sequence(
          [MOTION.nudgePx, -MOTION.nudgePx, MOTION.nudgePx, 0].map((toValue) =>
            Animated.timing(nudge, { toValue, duration: step, easing: Easing.linear, useNativeDriver: true }),
          ),
        ).start();
      }
    }
    const verdict = isMcq
      ? result.is_correct
        ? 'Correct!'
        : 'Not quite.'
      : result.is_correct
        ? 'Great recall!'
        : 'Added back for practice.';
    AccessibilityInfo.announceForAccessibility(result.explanation ? `${verdict} ${result.explanation}` : verdict);
    if (result.explanation != null) return;
    let cancelled = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    AccessibilityInfo.isScreenReaderEnabled()
      .catch(() => false)
      .then((screenReader) => {
        if (!cancelled && !screenReader) t = setTimeout(() => advanceRef.current(), 1800);
      });
    return () => {
      cancelled = true;
      if (t) clearTimeout(t);
    };
  }, [result, pop, checkPop, nudge, isMcq]);

  const answerMcq = async (option: number) => {
    if (result != null || busy) return;
    setSelected(option);
    setBusy(true);
    setSubmitError(null);
    try {
      const res = await onSubmit(question.id, { selected_option: option });
      setResult(res);
      onAnswered(res.is_correct, res, option);
      if (res.is_correct) {
        hapticSuccess();
        if (!reduceRef.current) setConfetti(true);
      } else {
        hapticError();
      }
    } catch (e) {
      // Keep the pick visible as pending and say why; Retry (or another option) resubmits.
      hapticLight();
      setSubmitError(toFriendlyError(e, "Couldn't send your answer. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const answerFlashcard = async (selfEval: SelfEval) => {
    if (result != null || busy) return;
    setBusy(true);
    setSubmitError(null);
    setPendingEval(selfEval);
    try {
      const res = await onSubmit(question.id, { self_eval: selfEval });
      setResult(res);
      onAnswered(res.is_correct, res);
      if (res.is_correct) hapticSuccess();
      else hapticError();
    } catch (e) {
      hapticLight();
      setSubmitError(toFriendlyError(e, "Couldn't send your answer. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const doFlip = () => {
    hapticFlip();
    // Android ignores backfaceVisibility for touches, so the faces also need
    // pointerEvents or the hidden grade buttons swallow taps on "Show Answer".
    setFlipped(true);
    settle(flip, 1, 6, 60);
  };


  const frontRotate = flip.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });
  const backRotate = flip.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'] });

  const chip = subjectColors(subject);
  const chipFill = theme[chip.fill];
  const chipText = theme[chip.text];
  /** Feedback enters by rising 8 px while fading in (replaces the old 0.4 scale / -6 degree spin). */
  const rise = {
    opacity: pop,
    transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [MOTION.risePx, 0] }) }],
  };
  const typeLabel = isMcq ? 'MCQ' : question.is_review ? 'Review' : 'New';
  const typeIcon: keyof typeof Ionicons.glyphMap = isMcq ? 'list-outline' : question.is_review ? 'repeat' : 'sparkles-outline';

  /** Feedback box: full 1px state border, the state's 16% tint and a leading icon (never a one-sided bar). */
  const feedback = (tone: 'ok' | 'wrong' | 'pending', icon: keyof typeof Ionicons.glyphMap, title: string) => {
    const edge = theme[tone];
    const heading = theme[FEEDBACK_TEXT[tone]];
    return (
      <View style={[styles.feedback, { borderColor: edge, backgroundColor: softTint(edge) }]}>
        <Ionicons name={icon} size={22} color={heading} style={styles.feedbackIcon} accessible={false} />
        <Box className="flex-1 gap-0.5">
          <UIText className="text-base" style={[Type.bodyBold, { color: heading }]}>
            {title}
          </UIText>
          {result?.explanation != null && (
            <UIText className="text-sm text-foreground" style={Type.body}>
              {result.explanation}
            </UIText>
          )}
        </Box>
      </View>
    );
  };

  return (
    <Box className="flex-1">
      <Confetti fire={confetti} colors={[chipFill, chipText]} />
      <Animated.View
        style={{
          opacity: entry,
          transform: [
            { translateY: entry.interpolate({ inputRange: [0, 1], outputRange: [48, 0] }) },
            { scale: entry.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
          ],
        }}
      >
        <Box className="bg-card border border-hairline p-6 rounded-3xl gap-6 shadow-sm dark:shadow-none">
          <View style={styles.metaRow}>
            <View style={[styles.badge, { backgroundColor: softTint(chipFill) }]}>
              <Ionicons name={typeIcon} size={14} color={chipText} accessible={false} />
              <UIText className="text-xs" style={[Type.bodyBold, { color: chipText }]}>
                {typeLabel}
              </UIText>
            </View>
            <UIText className="text-sm text-muted-foreground" style={[Type.bodySemi, styles.metaLabel]} numberOfLines={2}>
              {label}
            </UIText>
          </View>

          <UIText className="text-2xl leading-9 font-semibold text-foreground" style={Type.heading}>
            {question.question_text}
          </UIText>

          {hintText != null && (isMcq || !flipped) && (
            <View style={styles.hintArea}>
              <Pressable
                onPress={() => setHintOpen((o) => !o)}
                style={({ pressed }) => [styles.hintToggle, pressed && { opacity: 0.6 }]}
                accessibilityRole="button"
                accessibilityLabel={hintOpen ? 'Hide hint' : 'Show hint'}
                accessibilityState={{ expanded: hintOpen }}
              >
                <Ionicons name={hintOpen ? 'bulb' : 'bulb-outline'} size={16} color={theme.warnText} accessible={false} />
                <UIText className="text-sm font-bold text-warn-text" style={Type.bodyBold}>
                  {hintOpen ? 'Hide hint' : 'Show hint'}
                </UIText>
              </Pressable>
              {hintOpen && (
                <Box className="rounded-2xl bg-warn-soft p-3">
                  <UIText accessibilityLiveRegion="polite" className="text-base text-foreground" style={Type.body}>
                    {hintText}
                  </UIText>
                </Box>
              )}
            </View>
          )}

          {isMcq ? (
            <Box className="gap-3">
              {question.options?.map((option, i) => {
                const v = optionVisual({ index: i, selected, result });
                const look = optionLook(v.state);
                const fg = theme[look.text];
                return (
                  <Animated.View key={i} style={v.state === 'wrong-pick' ? { transform: [{ translateX: nudge }] } : undefined}>
                    <Pressable
                      onPress={() => answerMcq(i)}
                      disabled={result != null || busy}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected === i, disabled: result != null || busy }}
                      accessibilityLabel={`${v.letter}. ${option}${v.a11y}`}
                      style={({ pressed }) => [
                        styles.option,
                        { borderColor: theme[look.border], backgroundColor: theme[look.bg] },
                        pressed && styles.optionPressed,
                      ]}
                    >
                      {v.icon != null && (
                        <Animated.View style={[styles.optionIcon, v.state === 'correct' && { transform: [{ scale: checkPop }] }]}>
                          <Ionicons name={v.icon} size={20} color={theme[look.icon]} accessible={false} />
                        </Animated.View>
                      )}
                      <UIText className="text-base flex-1" style={[Type.bodySemi, { color: fg }]}>
                        {`${v.letter}. ${option}`}
                      </UIText>
                    </Pressable>
                  </Animated.View>
                );
              })}

              {result && (
                <Animated.View style={rise}>
                  {result.is_correct
                    ? feedback('ok', 'checkmark-circle', 'Correct! Great job')
                    : feedback('wrong', 'close-circle', 'Not quite — you learn every time')}
                </Animated.View>
              )}
            </Box>
          ) : (
            <View style={styles.flipArea}>
              <Animated.View
                pointerEvents={flipped ? 'none' : 'auto'}
                accessibilityElementsHidden={flipped}
                importantForAccessibility={flipped ? 'no-hide-descendants' : 'auto'}
                style={[
                  styles.flipFace,
                  styles.flipFront,
                  { transform: [{ perspective: 1200 }, { rotateY: frontRotate }] },
                ]}
              >
                <Button
                  variant="outline"
                  size="lg"
                  className="rounded-2xl gap-2"
                  style={{ backgroundColor: theme.reveal, borderColor: theme.reveal }}
                  onPress={doFlip}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Show answer"
                >
                  <Ionicons name="eye-outline" size={18} color={theme.onReveal} accessible={false} />
                  <ButtonText style={{ ...Type.bodyBold, color: theme.onReveal }}>Show answer</ButtonText>
                </Button>
                <UIText className="text-sm text-muted-foreground text-center" style={Type.body}>
                  Think hard, then flip!
                </UIText>
              </Animated.View>

              <Animated.View
                pointerEvents={flipped ? 'auto' : 'none'}
                accessibilityElementsHidden={!flipped}
                importantForAccessibility={flipped ? 'auto' : 'no-hide-descendants'}
                style={[styles.flipBack, { transform: [{ perspective: 1200 }, { rotateY: backRotate }] }]}
              >
                <Box className="bg-secondary rounded-2xl p-4">
                  <UIText className="text-lg leading-7 text-foreground" style={Type.bodySemi}>
                    {question.answer ?? '—'}
                  </UIText>
                </Box>

                {result == null ? (
                  <RatingButtons values={FLASHCARD_RATINGS} busy={busy} pending={pendingEval as RatingValue | null} onPick={(v) => void answerFlashcard(v)} />
                ) : (
                  <Animated.View style={rise}>
                    {result.is_correct
                      ? feedback('ok', 'checkmark-circle', 'Great recall!')
                      : feedback('pending', 'repeat', 'Added back for practice')}
                  </Animated.View>
                )}
              </Animated.View>
            </View>
          )}

          {submitError != null && result == null && (
            <Box className="gap-2 rounded-2xl border border-danger bg-danger-soft p-3.5">
              <UIText accessibilityRole="alert" className="text-sm text-danger-text" style={Type.bodySemi}>
                {submitError}
              </UIText>
              <Button
                variant="default"
                className="min-h-11 self-start rounded-xl"
                disabled={busy}
                onPress={() => {
                  if (isMcq && selected != null) void answerMcq(selected);
                  else if (!isMcq && pendingEval != null) void answerFlashcard(pendingEval);
                }}
                accessibilityRole="button"
              >
                <ButtonText style={Type.bodyBold}>Retry</ButtonText>
              </Button>
            </Box>
          )}

          {result != null && (
            <Button
              variant="default"
              size="lg"
              className="min-h-11 rounded-2xl gap-2"
              onPress={onAdvance}
              accessibilityRole="button"
              accessibilityLabel={isLast ? 'Finish' : 'Next question'}
            >
              <ButtonText style={Type.bodyBold}>{isLast ? 'Finish' : 'Next'}</ButtonText>
              {!isLast && <Ionicons name="arrow-forward" size={18} color={theme.onPrimary} accessible={false} />}
            </Button>
          )}
        </Box>
      </Animated.View>
    </Box>
  );
}

const FLASHCARD_RATINGS = ['again', 'good', 'easy'] as const;

/** Heading/icon colour inside each feedback tint (contrast pairs in theme-contrast.test.ts). */
const FEEDBACK_TEXT = { ok: 'successText', wrong: 'dangerText', pending: 'warnText' } as const satisfies Record<string, ColorKey>;

/**
 * Option colours per optionVisual state. Status colour only (never subject colour); answered,
 * not-picked options dim with secondary text, not opacity (opacity drops light-mode text below 4.5:1).
 */
function optionLook(state: OptionState): { border: ColorKey; bg: ColorKey; text: ColorKey; icon: ColorKey } {
  switch (state) {
    case 'picked':
      return { border: 'primary', bg: 'primarySoft', text: 'text', icon: 'primaryText' };
    case 'correct':
      return { border: 'ok', bg: 'ok', text: 'onOk', icon: 'onOk' };
    case 'wrong-pick':
      return { border: 'wrong', bg: 'backgroundSelected', text: 'text', icon: 'dangerText' };
    case 'dimmed':
      return { border: 'hairline', bg: 'backgroundSelected', text: 'textSecondary', icon: 'textSecondary' };
    default:
      return { border: 'border', bg: 'backgroundSelected', text: 'text', icon: 'text' };
  }
}

const styles = StyleSheet.create({
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Badge keeps its size; the label takes the rest and wraps/truncates instead of overflowing the card (Android).
  badge: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  metaLabel: { flex: 1, flexShrink: 1, minWidth: 0 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 16,
  },
  optionIcon: { flexShrink: 0 },
  optionPressed: { transform: [{ scale: 0.97 }], opacity: 0.85 },
  feedback: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderRadius: 16, borderWidth: 1, padding: 14, marginTop: 8 },
  feedbackIcon: { marginTop: 1 },
  flipArea: { position: 'relative', minHeight: 230 },
  flipFace: { position: 'absolute', top: 0, left: 0, right: 0, gap: 12, backfaceVisibility: 'hidden' },
  flipFront: { alignItems: 'stretch' },
  // In normal flow (not absolute) so a long answer + feedback grows the card
  // instead of overflowing onto the Next button at large font scales.
  flipBack: { gap: 12, backfaceVisibility: 'hidden' },
  hintArea: { gap: 8, marginTop: -8 },
  hintToggle: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 12 },
});
