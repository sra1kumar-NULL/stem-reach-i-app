import { Ionicons } from '@expo/vector-icons';
import { type Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { submitAnswer } from '@/api/client';
import { getPracticeDay } from '@/api/practice';
import { BackButton } from '@/components/back-button';
import { ErrorState } from '@/components/error-state';
import type { AnswerBody } from '@/components/question-card';
import { QuestionPager } from '@/components/student/question-pager';
import { useToast } from '@/components/toast';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { LoadingScreen } from '@/components/ui/loading-screen';
import { Text as UIText } from '@/components/ui/text';
import { Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatLongDate, formatShortDate } from '@/lib/calendar';
import { cardLabel } from '@/lib/feed-queue';
import { toFriendlyError } from '@/lib/friendly-error';
import { dayView, lateSubmitOutcome, pendingCopy, reviewAnswer } from '@/lib/practice';
import { subjectColors, subjectForSection } from '@/lib/subject';
import type { PracticeDayResponse, PracticeQuestionDto } from '@stemreach/core';

const CALENDAR: Href = '/(student)/my-calendar' as Href;

/**
 * One past day (Task 11): the answers given that day for review, then the questions that still
 * count ("Answer N pending", posted to the normal submissions API with this day's set and marked
 * late by the server), then practice. Any refused late answer reloads the day with a toast, never
 * an error screen. Renders on an API older than ADR-0004 (no pending, review or sections).
 */
export default function DayScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { set, date: dateParam } = useLocalSearchParams<{ set?: string; date?: string }>();
  const [day, setDay] = useState<PracticeDayResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answering, setAnswering] = useState(false);
  /** Bumped on every load: remounts the pager so a reloaded day starts a fresh session. */
  const [version, setVersion] = useState(0);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setError(null);
    if (!set) {
      setError('That day could not be found.');
      return;
    }
    try {
      const res = await getPracticeDay(set);
      if (seq !== loadSeq.current) return;
      setDay(res);
      setVersion((v) => v + 1);
      // Nothing left to answer (all answered, or the day closed meanwhile): back to the review.
      if (dayView(res).pending.length === 0) setAnswering(false);
    } catch (e) {
      if (seq === loadSeq.current) setError(toFriendlyError(e, 'Could not load that day.'));
    }
  }, [set]);

  // Every focus re-reads the day (coming back from practice, or after a late answer elsewhere).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const subjectFor = useCallback((q: PracticeQuestionDto) => subjectForSection(day?.sections, q.section_id), [day]);
  const labelFor = useCallback((_: PracticeQuestionDto, index: number, count: number) => `Counts late · ${cardLabel(index, count)}`, []);

  const handleSubmit = useCallback(
    async (questionId: string, body: AnswerBody) => {
      if (!day) throw new Error('day not loaded');
      try {
        return await submitAnswer({ question_id: questionId, daily_set_id: day.daily_set_id, ...body });
      } catch (e) {
        const outcome = lateSubmitOutcome(e);
        if (outcome.toast) showToast(outcome.toast, 'info');
        if (outcome.kind === 'reload') {
          // Unmount the pager now, as practice does: the refused card never shows the server's text
          // or takes more taps while the day reloads.
          setDay(null);
          void load();
        }
        throw e;
      }
    },
    [day, load, showToast],
  );

  const finishAnswering = useCallback(() => {
    setAnswering(false);
    void load();
  }, [load]);

  // Android hardware back while answering returns to the day's review, not out of the screen.
  useFocusEffect(
    useCallback(() => {
      if (!answering) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        finishAnswering();
        return true;
      });
      return () => sub.remove();
    }, [answering, finishAnswering]),
  );

  const date = day?.date ?? dateParam ?? null;

  if (error) {
    return (
      <ErrorState fill message={error} onRetry={() => void load()}>
        <BackButton fallback={CALENDAR} label="Back to the calendar" />
      </ErrorState>
    );
  }
  if (!day || !date) return <LoadingScreen label="Loading that day" />;

  const view = dayView(day);

  if (answering && view.pending.length > 0) {
    return (
      <Box className="flex-1 bg-background" style={{ paddingBottom: insets.bottom }}>
        <View style={[styles.pagerHeader, { paddingTop: insets.top + 8 }]}>
          <Pressable
            onPress={finishAnswering}
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Back to the day"
          >
            <Ionicons name="chevron-back" size={22} color={theme.primaryText} />
          </Pressable>
          <View style={styles.headerText}>
            <Heading accessibilityRole="header" className="text-xl" style={Type.heading} numberOfLines={1}>
              {`Pending · ${formatShortDate(date)}`}
            </Heading>
            <UIText className="text-xs text-muted-foreground" style={Type.body}>
              {pendingCopy(date, view.pendingUntil)}
            </UIText>
          </View>
        </View>
        <QuestionPager
          key={version}
          questions={view.pending}
          labelFor={labelFor}
          subjectFor={subjectFor}
          onSubmit={handleSubmit}
          onFinish={finishAnswering}
        />
      </Box>
    );
  }

  const practise = () =>
    router.push({ pathname: '/(student)/practice', params: { set: day.daily_set_id, date: day.date } } as unknown as Href);

  return (
    <Box className="flex-1 bg-background">
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content}>
          <BackButton fallback={CALENDAR} />
          <Heading accessibilityRole="header" style={[Type.heading, styles.title]}>
            {formatLongDate(date)}
          </Heading>
          <UIText className="text-muted-foreground" style={Type.body}>
            {summaryLine(view.answered.length, view.pending.length, view.missed)}
          </UIText>

          {view.pending.length > 0 ? (
            <Box className="bg-card border border-hairline rounded-2xl p-4 gap-3 shadow-sm dark:shadow-none">
              <View style={styles.titleRow}>
                <Ionicons name="time" size={20} color={theme.pending} accessible={false} />
                <UIText className="text-foreground flex-1" style={Type.bodyBold}>
                  {`${view.pending.length} ${view.pending.length === 1 ? 'question still counts' : 'questions still count'}`}
                </UIText>
              </View>
              <UIText className="text-muted-foreground" style={Type.body}>
                {pendingCopy(date, view.pendingUntil)}
              </UIText>
              <Button
                variant="default"
                className="min-h-11 rounded-xl"
                onPress={() => setAnswering(true)}
                accessibilityRole="button"
                accessibilityLabel={`Answer ${view.pending.length} pending`}
              >
                <ButtonText style={Type.bodyBold}>{`Answer ${view.pending.length} pending`}</ButtonText>
              </Button>
            </Box>
          ) : null}

          {view.answered.length > 0 ? (
            <View style={styles.section}>
              <Heading accessibilityRole="header" style={[Type.heading, styles.sectionTitle]}>
                Your answers
              </Heading>
              {view.answered.map((q) => (
                <ReviewItem key={q.id} question={q} subject={subjectFor(q)} />
              ))}
            </View>
          ) : null}

          {view.answered.length === 0 && view.pending.length === 0 ? (
            <Box className="bg-card border border-hairline rounded-2xl p-6 items-center gap-2">
              <Ionicons name="albums-outline" size={28} color={theme.textSecondary} accessible={false} />
              <UIText className="text-foreground text-center" style={Type.bodyBold}>
                {view.missed > 0 ? 'No answers on this day' : 'Nothing to review here'}
              </UIText>
              <UIText className="text-sm text-muted-foreground text-center" style={Type.body}>
                {view.missed > 0
                  ? 'These questions no longer count, but you can still practise them.'
                  : "This day's topics are on today's feed, or its questions are no longer available."}
              </UIText>
            </Box>
          ) : null}

          {view.practisable > 0 ? (
            <Button
              variant="outline"
              className="min-h-11 rounded-2xl"
              onPress={practise}
              accessibilityRole="button"
              accessibilityHint="Practice doesn't change your streak or scores"
            >
              <Ionicons name="refresh" size={16} color={theme.text} accessible={false} />
              <ButtonText style={Type.bodyBold}>{view.answered.length > 0 ? 'Practise again' : 'Practise this day'}</ButtonText>
            </Button>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Box>
  );
}

function summaryLine(answered: number, pending: number, missed: number): string {
  const parts = [`${answered} answered`];
  if (pending > 0) parts.push(`${pending} still ${pending === 1 ? 'counts' : 'count'}`);
  if (missed > 0) parts.push(`${missed} missed`);
  return parts.join(' · ');
}

/** One answered question: right/wrong (icon + word), late marker, the student's answer, the key and why. */
function ReviewItem({ question, subject }: { question: PracticeQuestionDto; subject: ReturnType<typeof subjectForSection> }) {
  const theme = useTheme();
  const r = reviewAnswer(question);
  const right = question.status === 'correct';
  const s = subjectColors(subject);
  return (
    <Box className="bg-card border border-hairline rounded-2xl p-4 gap-2">
      <View style={styles.titleRow}>
        <View style={[styles.subjectBar, { backgroundColor: theme[s.fill] }]} accessible={false} />
        <Ionicons name={right ? 'checkmark-circle' : 'close-circle'} size={18} color={right ? theme.ok : theme.wrong} accessible={false} />
        <UIText style={[Type.bodyBold, { color: right ? theme.successText : theme.dangerText }]}>{right ? 'Right' : 'Wrong'}</UIText>
        {r.late ? (
          <View style={[styles.latePill, { borderColor: theme.pending }]} accessible accessibilityLabel="Answered late">
            <Ionicons name="time-outline" size={12} color={theme.warnText} accessible={false} />
            <UIText style={[Type.bodyBold, styles.lateText, { color: theme.warnText }]}>Late</UIText>
          </View>
        ) : null}
      </View>
      <UIText className="text-foreground" style={Type.bodySemi}>
        {question.question_text}
      </UIText>
      {r.yours ? (
        <UIText className="text-muted-foreground" style={Type.body}>
          {`Your answer: ${r.yours}`}
        </UIText>
      ) : null}
      {r.correct ? (
        <UIText className="text-foreground" style={Type.body}>
          {`${question.type === 'flashcard' ? 'Answer' : 'Correct answer'}: ${r.correct}`}
        </UIText>
      ) : null}
      {r.explanation ? (
        <UIText className="text-muted-foreground" style={Type.body}>
          {r.explanation}
        </UIText>
      ) : null}
    </Box>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  title: { fontSize: 24, lineHeight: 30 },
  sectionTitle: { fontSize: 18, lineHeight: 24 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  section: { gap: 10, marginTop: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  subjectBar: { width: 4, height: 18, borderRadius: 2 },
  latePill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  lateText: { fontSize: 12 },
  pagerHeader: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingBottom: 8 },
  headerText: { flex: 1, gap: 2 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
