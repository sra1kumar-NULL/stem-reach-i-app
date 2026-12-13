import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { DayQuestionsResponse, DayQuestionsSectionDto, TeacherQuestionDto } from '@stemreach/core';

import { getDayQuestions } from '@/api/calendar';
import { getSchoolToday } from '@/api/reports';
import { ErrorState } from '@/components/error-state';
import { PushedHeader } from '@/components/headers';
import { QuestionKeyCard } from '@/components/teacher/question-key-card';
import { Box } from '@/components/ui/box';
import { Skeleton } from '@/components/ui/skeleton';
import { Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatLongDate } from '@/lib/calendar';
import { dayListTitle, isIsoDate, participationHref, servedA11y, servedChips, truncatedNote } from '@/lib/day-questions';
import { toFriendlyError } from '@/lib/friendly-error';
import { subjectColors, subjectIcon, subjectKey } from '@/lib/subject';

type Topic = DayQuestionsSectionDto & { data: TeacherQuestionDto[] };

/**
 * A day's question list for the teacher (calendar plan Task 12), read-only: per activated topic,
 * how many questions each student is served by language preference, then every question students
 * can be served now with its options, correct answer, hint and explanation. Reached from teacher
 * home after activating and from any day in the teacher Calendar.
 *
 * The file is `day-questions`, not `day`: expo-router resolves a URL shared by two groups to one of
 * them, and `/day` is the student's day view. `?date=` is validated; without a valid one the screen
 * shows the school's today.
 */
export default function DayQuestionsScreen() {
  const theme = useTheme();
  const { date: dateParam } = useLocalSearchParams<{ date?: string }>();
  const [today, setToday] = useState<string | null>(null);
  const [data, setData] = useState<DayQuestionsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const mine = ++reqId.current;
    setError(null);
    try {
      // A valid ?date= needs no "today" to pick the day, so both requests go out together.
      const [t, res] = isIsoDate(dateParam)
        ? await Promise.all([getSchoolToday(), getDayQuestions(dateParam)])
        : await getSchoolToday().then(async (day) => [day, await getDayQuestions(day)] as const);
      if (mine !== reqId.current) return;
      setToday(t);
      setData(res);
    } catch (e) {
      if (mine === reqId.current) setError(toFriendlyError(e, "Could not load the day's questions."));
    }
  }, [dateParam]);

  // A new day shows the skeleton; a refocus of the same day keeps the list on screen while it reloads.
  useEffect(() => {
    setData(null);
  }, [dateParam]);

  // Hidden tab screens stay mounted, so reload on every focus: an activation changed on Today or in the
  // Calendar since the last visit must show here (same pattern as participation).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const date = data?.date ?? (isIsoDate(dateParam) ? dateParam : today);
  const sections = useMemo<Topic[]>(() => (data?.sections ?? []).map((s) => ({ ...s, data: s.questions })), [data]);

  const header = (
    <View style={styles.header}>
      <PushedHeader
        title={date ? dayListTitle(date, today) : 'Day questions'}
        fallback={'/(teacher)' as Href}
        subtitle={
          date ? (
            <Text style={[Type.bodySemi, styles.subtitle, { color: theme.textSecondary }]}>{formatLongDate(date)}</Text>
          ) : null
        }
      />
      <Text style={[Type.body, styles.caption, { color: theme.textSecondary }]}>
        What students can be served from each topic now. Read-only. A question a student has not answered yet stays pending
        in their Calendar for the next 7 days; students with no answers at all are listed under Participation.
      </Text>
      {date && data && data.sections.length > 0 ? (
        <Pressable
          onPress={() => router.push(participationHref(date) as Href)}
          accessibilityRole="link"
          accessibilityLabel="See who took part"
          style={({ pressed }) => [styles.link, pressed && { opacity: 0.7 }]}
        >
          <Ionicons name="people-outline" size={18} color={theme.primaryText} accessible={false} />
          <Text style={[Type.bodyBold, styles.linkText, { color: theme.primaryText }]}>See who took part</Text>
          <Ionicons name="chevron-forward" size={16} color={theme.primaryText} accessible={false} />
        </Pressable>
      ) : null}
      {error && !data ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {!error && !data ? (
        <View style={styles.skeletons} accessibilityLabel="Loading the day's questions" accessibilityRole="progressbar">
          <Skeleton className="h-6 w-2/3 rounded" />
          <Skeleton className="h-40 w-full rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </View>
      ) : null}
      {data && data.sections.length === 0 ? (
        <Box className="bg-card border border-hairline rounded-2xl p-6 items-center gap-2">
          <Ionicons name="calendar-clear-outline" size={28} color={theme.textSecondary} accessible={false} />
          <Text style={[Type.bodyBold, styles.emptyTitle, { color: theme.text }]}>Nothing was activated on this day</Text>
          <Text style={[Type.body, styles.emptyBody, { color: theme.textSecondary }]}>
            Activate topics on the Today tab, or plan days ahead in the Calendar.
          </Text>
        </Box>
      ) : null}
    </View>
  );

  return (
    <Box className="flex-1 bg-background">
      <SafeAreaView style={styles.safe} edges={['top']}>
        <SectionList
          sections={sections}
          keyExtractor={(q) => q.id}
          ListHeaderComponent={header}
          stickySectionHeadersEnabled={false}
          renderSectionHeader={({ section }) => <TopicHead topic={section} />}
          renderItem={({ item }) => <QuestionKeyCard question={item} />}
          renderSectionFooter={({ section }) =>
            section.data.length === 0 ? (
              <Text style={[Type.body, styles.none, { color: theme.textSecondary }]}>
                No questions students can be served in this topic right now.
              </Text>
            ) : null
          }
          ItemSeparatorComponent={Gap}
          contentContainerStyle={styles.content}
          initialNumToRender={6}
          windowSize={7}
        />
      </SafeAreaView>
    </Box>
  );
}

function Gap() {
  return <View style={styles.gap} />;
}

/** Topic heading: subject icon, number and name, chapter, served per student per language, truncation note. */
function TopicHead({ topic }: { topic: DayQuestionsSectionDto }) {
  const theme = useTheme();
  const subject = subjectKey(topic.subject);
  const chips = servedChips(topic.served_per_student);
  return (
    <View style={styles.topic}>
      <View style={styles.topicTitleRow}>
        <Ionicons name={subjectIcon(subject)} size={20} color={theme[subjectColors(subject).text]} accessible={false} />
        <Text accessibilityRole="header" style={[Type.heading, styles.topicTitle, { color: theme.text }]}>
          {`${topic.section_no} ${topic.name}`}
        </Text>
      </View>
      <Text style={[Type.body, styles.chapter, { color: theme.textSecondary }]}>
        {`${topic.chapter} · ${topic.questions.length} ${topic.questions.length === 1 ? 'question' : 'questions'}`}
      </Text>
      <View style={styles.servedRow} accessible accessibilityLabel={servedA11y(topic.served_per_student)}>
        <Text style={[Type.bodyBold, styles.servedLabel, { color: theme.textSecondary }]}>Each student gets</Text>
        {chips.map((c) => (
          <View key={c.label} style={[styles.chip, { backgroundColor: theme.backgroundSelected }]}>
            <Text style={[Type.bodyBold, styles.chipText, { color: theme.text }]}>{c.count}</Text>
            <Text style={[Type.body, styles.chipText, { color: theme.textSecondary }]}>{c.label}</Text>
          </View>
        ))}
      </View>
      {topic.truncated ? (
        <View style={styles.truncated}>
          <Ionicons name="information-circle-outline" size={16} color={theme.textSecondary} accessible={false} />
          <Text style={[Type.body, styles.truncatedText, { color: theme.textSecondary }]}>{truncatedNote(topic.questions.length)}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  header: { gap: 10, marginBottom: 4 },
  subtitle: { fontSize: 14 },
  caption: { fontSize: 13, lineHeight: 20 },
  link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  linkText: { fontSize: 14 },
  skeletons: { gap: 10 },
  emptyTitle: { fontSize: 16, textAlign: 'center' },
  emptyBody: { fontSize: 14, textAlign: 'center' },
  gap: { height: 10 },
  topic: { gap: 6, marginTop: 18, marginBottom: 10 },
  topicTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  topicTitle: { flex: 1, fontSize: 19, lineHeight: 26 },
  chapter: { fontSize: 13 },
  servedRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  servedLabel: { fontSize: 13 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { fontSize: 13 },
  truncated: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  truncatedText: { flex: 1, fontSize: 13 },
  none: { fontSize: 14, paddingVertical: 4 },
});
