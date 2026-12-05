import { useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { type AnswerResult, QuestionCard } from '@/components/question-card';
import { FeedNav, type NextKind } from '@/components/student/feed-nav';
import {
  createQueue,
  type FeedQueue,
  isAnswered,
  markAnswered,
  nextIndex,
  nextTarget,
  remainingCount,
  stepIndex,
  stripItems,
} from '@/lib/feed-queue';
import type { QuestionDto, SelfEval } from '@stemreach/core';

/** Visible strip of the next card under the current one (px at font scale 1). */
const PEEK_BASE = 28;

export interface PagerStats {
  correct: number;
  attempted: number;
}

interface Remembered {
  result: AnswerResult;
  selected?: number;
}

interface Props {
  questions: QuestionDto[];
  /** Meta line on each card, e.g. "Electricity · Card 2 of 12". */
  labelFor: (question: QuestionDto, index: number, count: number) => string;
  onSubmit: (questionId: string, body: { selected_option?: number; self_eval?: SelfEval }) => Promise<AnswerResult>;
  /** Called once per card, the first time it is answered this session. */
  onAnswered?: (questionId: string, isCorrect: boolean) => void;
  /** Every card answered and the student moved on (card Next/Finish, or the bar's Finish). */
  onFinish: (stats: PagerStats) => void;
  /** A real forward swipe by the student (not a button or keyboard move). */
  onSwipe?: () => void;
  /** Current card index, for parents that show cues. */
  onIndexChange?: (index: number) => void;
  /** Ignore keyboard navigation (e.g. while an overlay is open). */
  paused?: boolean;
  /** Rendered over the list (absolute), e.g. a swipe cue. */
  overlay?: ReactNode;
}

/**
 * Vertical, snap-paged list of question cards with free navigation: swipe,
 * Previous/Next card, a numbered strip, or ArrowUp/ArrowDown on web. Nothing
 * is locked. Results are remembered per card here (cards outside the render
 * window unmount), so a card the student comes back to stays answered and is
 * never counted twice.
 */
export function QuestionPager({ questions, labelFor, onSubmit, onAnswered, onFinish, onSwipe, onIndexChange, paused, overlay }: Props) {
  const { fontScale, height: windowHeight } = useWindowDimensions();
  const [listHeight, setListHeight] = useState(0);
  const peek = Math.round(PEEK_BASE * Math.min(Math.max(fontScale, 1), 1.3));
  const itemHeight = Math.max((listHeight > 0 ? listHeight : windowHeight * 0.6) - peek, 240);

  const questionsById = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const [queue, setQueue] = useState<FeedQueue>(() => createQueue(questions.map((q) => q.id)));
  const [results, setResults] = useState<Record<string, Remembered>>({});
  const [current, setCurrent] = useState(0);

  const listRef = useRef<FlatList<string>>(null);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const currentRef = useRef(0);
  const statsRef = useRef<PagerStats>({ correct: 0, attempted: 0 });
  const programmaticRef = useRef(false);
  const finishedRef = useRef(false);

  // A new question list (reload) starts a fresh session.
  useEffect(() => {
    setQueue(createQueue(questions.map((q) => q.id)));
    setResults({});
    setCurrent(0);
    currentRef.current = 0;
    statsRef.current = { correct: 0, attempted: 0 };
    finishedRef.current = false;
  }, [questions]);

  useEffect(() => {
    onIndexChange?.(current);
  }, [current, onIndexChange]);

  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onFinish({ ...statsRef.current });
  }, [onFinish]);

  /** Button, strip, keyboard and auto-advance moves: not counted as a swipe. */
  const goTo = useCallback((index: number) => {
    if (index < 0 || index >= queueRef.current.order.length) return;
    programmaticRef.current = true;
    setTimeout(() => {
      programmaticRef.current = false;
    }, 900);
    currentRef.current = index;
    setCurrent(index);
    listRef.current?.scrollToIndex({ index, animated: true });
  }, []);

  const handleAnswered = useCallback(
    (id: string, isCorrect: boolean, result: AnswerResult, selected?: number) => {
      if (isAnswered(queueRef.current, id)) return;
      queueRef.current = markAnswered(queueRef.current, id);
      setQueue(queueRef.current);
      setResults((r) => ({ ...r, [id]: { result, selected } }));
      statsRef.current = {
        correct: statsRef.current.correct + (isCorrect ? 1 : 0),
        attempted: statsRef.current.attempted + 1,
      };
      onAnswered?.(id, isCorrect);
    },
    [onAnswered],
  );

  /** The card's own Next/Finish, or its auto-advance. Ignored once the student has moved elsewhere. */
  const handleAdvance = useCallback(
    (id: string) => {
      const q = queueRef.current;
      const from = q.order.indexOf(id);
      if (from !== currentRef.current) return;
      const target = nextIndex(q, from);
      if (target === -1) finish();
      else goTo(target);
    },
    [finish, goTo],
  );

  const target = nextTarget(queue, current);
  const nextKind: NextKind = target === 'finish' ? 'finish' : target === null ? 'none' : 'next';
  const onNext = useCallback(() => {
    const t = nextTarget(queueRef.current, currentRef.current);
    if (t === 'finish') finish();
    else if (t !== null) goTo(t);
  }, [finish, goTo]);
  const onPrev = useCallback(() => goTo(stepIndex(queueRef.current, currentRef.current, -1)), [goTo]);

  // Web keyboard: ArrowDown/PageDown and ArrowUp/PageUp move one card.
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'web') return;
      const onKey = (e: KeyboardEvent) => {
        if (pausedRef.current) return;
        const forward = e.key === 'ArrowDown' || e.key === 'PageDown';
        const backward = e.key === 'ArrowUp' || e.key === 'PageUp';
        if (!forward && !backward) return;
        const el = e.target as HTMLElement | null;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
        e.preventDefault();
        const to = stepIndex(queueRef.current, currentRef.current, forward ? 1 : -1);
        if (to >= 0) goTo(to);
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [goTo]),
  );

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const idx = Math.max(0, Math.round(e.nativeEvent.contentOffset.y / itemHeight));
      if (idx === currentRef.current) return;
      const forward = idx > currentRef.current;
      currentRef.current = idx;
      setCurrent(idx);
      if (forward && !programmaticRef.current) onSwipe?.();
    },
    [itemHeight, onSwipe],
  );

  const count = queue.order.length;
  const items = useMemo(() => stripItems(queue, current), [queue, current]);

  return (
    <View style={styles.root}>
      <View style={styles.listWrap} onLayout={(e) => setListHeight(Math.round(e.nativeEvent.layout.height))}>
        <FlatList
          ref={listRef}
          data={queue.order as string[]}
          extraData={{ current, results, itemHeight, count }}
          keyExtractor={(id) => id}
          renderItem={({ item: id, index }) => {
            const question = questionsById.get(id);
            if (!question) return null;
            // Only the current card takes taps or is announced; the peeking next
            // card must never steal touches (hidden buttons swallowed taps on Android).
            const active = index === current;
            const remembered = results[id];
            return (
              <View
                style={[{ height: itemHeight, paddingBottom: 10 }, !active && styles.inactive]}
                accessibilityElementsHidden={!active}
                importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
              >
                <QuestionCard
                  question={question}
                  sectionLabel=""
                  questionNo={index + 1}
                  total={count}
                  label={labelFor(question, index, count)}
                  isLast={remainingCount(queue) === 0}
                  initialResult={remembered?.result}
                  initialSelected={remembered?.selected}
                  onSubmit={onSubmit}
                  onAnswered={(ok, result, selected) => handleAnswered(id, ok, result, selected)}
                  onAdvance={() => handleAdvance(id)}
                />
              </View>
            );
          }}
          snapToInterval={itemHeight}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          onScroll={onScroll}
          scrollEventThrottle={32}
          showsVerticalScrollIndicator={false}
          getItemLayout={(_, index) => ({ length: itemHeight, offset: itemHeight * index, index })}
          // Room so the last card can sit at the top like the others, with no peek under it.
          ListFooterComponent={<View style={{ height: peek }} />}
          initialNumToRender={2}
          windowSize={5}
        />
        {overlay}
      </View>
      <FeedNav
        items={items}
        onJump={goTo}
        onPrev={onPrev}
        onNext={onNext}
        canPrev={current > 0}
        nextKind={nextKind}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listWrap: { flex: 1 },
  inactive: { pointerEvents: 'none' },
});
