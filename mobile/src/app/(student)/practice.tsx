import { Ionicons } from '@expo/vector-icons';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getPracticeDay, submitPracticeAttempt } from '@/api/practice';
import { BackButton } from '@/components/back-button';
import { ErrorState } from '@/components/error-state';
import { type PagerStats, QuestionPager } from '@/components/student/question-pager';
import { useToast } from '@/components/toast';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { LoadingScreen } from '@/components/ui/loading-screen';
import { Text as UIText } from '@/components/ui/text';
import { Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatShortDate } from '@/lib/calendar';
import { cardLabel } from '@/lib/feed-queue';
import { toFriendlyError } from '@/lib/friendly-error';
import { practiceSubmitOutcome, practisable } from '@/lib/practice';
import { subjectForSection } from '@/lib/subject';
import type { AnswerBody } from '@/components/question-card';
import type { PracticeDayResponse, PracticeQuestionDto, PracticeStatus } from '@stemreach/core';

const STATUS_LABEL: Record<PracticeStatus, string> = {
  missed: 'Missed',
  wrong: 'Got it wrong',
  correct: 'Got it right',
  pending: 'Pending',
};

const CALENDAR: Href = '/(student)/my-calendar' as Href;

export default function PracticeScreen() {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const { showToast } = useToast();
  const { set, date } = useLocalSearchParams<{ set?: string; date?: string }>();
  // Practice is opened from the day view: with no history (web refresh), go back to that day if
  // its set is known, else to the calendar.
  const back: Href = set ? ({ pathname: '/(student)/day', params: { set, ...(date ? { date } : {}) } } as unknown as Href) : CALENDAR;
  const [day, setDay] = useState<PracticeDayResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<PagerStats | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setDone(null);
    setDay(null);
    if (!set) {
      setError('That day could not be found.');
      return;
    }
    try {
      const res = await getPracticeDay(set);
      // A newer API may list cards this build cannot practise (installed apps are never updated over the air).
      setDay({ ...res, questions: res.questions.filter((q) => practisable(q.status)) });
    } catch (e) {
      setError(toFriendlyError(e, 'Could not load that day.'));
    }
  }, [set]);

  useEffect(() => {
    void load();
  }, [load]);

  // `?? 'To do'` is a second guard behind the `practisable` filter in load(), which already drops
  // statuses this build does not know; the fallback only shows if STATUS_LABEL and PRACTISABLE drift.
  const labelFor = useCallback(
    (q: PracticeQuestionDto, index: number, count: number) => `${STATUS_LABEL[q.status] ?? 'To do'} · ${cardLabel(index, count)}`,
    [],
  );

  // Subject colour from the day's section labels when the API sends them (additive), else primary.
  const subjectFor = useCallback((q: PracticeQuestionDto) => subjectForSection(day?.sections, q.section_id), [day]);

  // A 409 means the day changed under the student: `answer_pending_first` (the question still counts
  // on a day in the window and must be answered there) or a stale list. Reload the day with a toast,
  // never an error screen. 429 keeps the card with a slow-down toast; anything else keeps its Retry.
  const handleSubmit = useCallback(
    async (questionId: string, body: AnswerBody) => {
      if (!day) throw new Error('day not loaded');
      try {
        return await submitPracticeAttempt({ question_id: questionId, daily_set_id: day.daily_set_id, ...body });
      } catch (e) {
        const outcome = practiceSubmitOutcome(e);
        if (outcome.toast) showToast(outcome.toast, 'info');
        if (outcome.kind === 'reload') void load();
        throw e;
      }
    },
    [day, load, showToast],
  );

  if (error) {
    return (
      <ErrorState fill message={error} onRetry={load}>
        <BackButton fallback={back} />
      </ErrorState>
    );
  }
  if (!day) return <LoadingScreen label="Loading that day's questions" />;

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <BackButton fallback={back} iconOnly />
      <View style={styles.headerText}>
        <Heading accessibilityRole="header" className="text-xl" style={Type.heading} numberOfLines={1}>
          {`Practice · ${formatShortDate(day.date)}`}
        </Heading>
        <UIText className="text-xs text-muted-foreground" style={Type.body}>
          Practice doesn&apos;t change your streak or scores
        </UIText>
      </View>
    </View>
  );

  if (done || day.questions.length === 0) {
    const empty = day.questions.length === 0;
    return (
      <Box className="flex-1 bg-background">
        {header}
        <Box className="flex-1 items-center justify-center p-8 gap-4">
          <Ionicons
            name={empty ? 'albums-outline' : 'checkmark-done-circle-outline'}
            size={64}
            color={empty ? theme.textSecondary : theme.primaryText}
            accessible={false}
          />
          <Heading accessibilityRole="header" className="text-center text-2xl" style={Type.heading}>
            {empty ? 'Nothing to practise here' : 'Day done'}
          </Heading>
          <UIText className="text-muted-foreground text-center" style={Type.body}>
            {empty
              ? "This day's topics are on today's feed, or its questions are no longer available."
              : done && done.attempted > 0
                ? `${done.correct} of ${done.attempted} right this time.`
                : 'You went through every card.'}
          </UIText>
          <Button
            variant="default"
            className="min-h-11 rounded-xl"
            onPress={() => (router.canGoBack() ? router.back() : router.replace(back))}
            accessibilityRole="button"
          >
            <ButtonText style={Type.bodyBold}>Back to the day</ButtonText>
          </Button>
        </Box>
      </Box>
    );
  }

  return (
    <Box className="flex-1 bg-background" style={{ paddingBottom: insets.bottom }}>
      {header}
      <QuestionPager
        key={day.daily_set_id}
        questions={day.questions}
        labelFor={labelFor}
        subjectFor={subjectFor}
        onSubmit={handleSubmit}
        onFinish={setDone}
      />
    </Box>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingBottom: 8 },
  headerText: { flex: 1, gap: 2 },
});
