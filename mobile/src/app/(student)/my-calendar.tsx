import { Ionicons } from '@expo/vector-icons';
import { type Href, router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getFeedToday } from '@/api/client';
import { getPracticeDays } from '@/api/practice';
import { BackButton } from '@/components/back-button';
import { ErrorState } from '@/components/error-state';
import { type DayDisplay, DayStateLegend, MonthGrid } from '@/components/month-grid';
import { Box } from '@/components/ui/box';
import { Heading } from '@/components/ui/heading';
import { Text as UIText } from '@/components/ui/text';
import { Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatShortDate, monthOf } from '@/lib/calendar';
import { toFriendlyError } from '@/lib/friendly-error';
import { calendarCell, earliestMonth, keepPages, monthDays, monthQuery, stillCount, stillOpenDays } from '@/lib/practice';
import { localDateString } from '@/lib/sm2';
import type { PracticeDayDto } from '@stemreach/core';

const FEED: Href = '/(student)' as Href;

/**
 * Student Calendar (ADR-0004, Task 11): a month of days with their state (done, pending, missed),
 * replacing the old Past questions list. Today comes from feed progress and opens the feed; a past
 * day opens its day view (review, answer what still counts, practise). Month navigation pages
 * `/practice/days` one month at a time; nothing here computes the pending window.
 *
 * The file is `my-calendar`, not `calendar`: expo-router resolves a URL shared by two groups to one
 * of them, and `/calendar` must stay the teacher's Calendar tab (web refresh and deep links).
 */
export default function CalendarScreen() {
  const theme = useTheme();
  // Today is the device date until the feed answers with its set date (the school's today). A wrong
  // device date cannot invent past days: the server caps /practice/days at its own today.
  const [today, setToday] = useState(() => localDateString());
  const [todayDone, setTodayDone] = useState(false);
  const [month, setMonth] = useState(() => monthOf(localDateString()));
  /** Days per loaded month (`YYYY-MM`), straight from the server. */
  const [pages, setPages] = useState<Record<string, PracticeDayDto[]>>({});
  const [minMonth, setMinMonth] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const monthRef = useRef(month);
  monthRef.current = month;
  const todayRef = useRef(today);
  todayRef.current = today;

  const loadMonth = useCallback(async (m: string, at: string) => {
    const query = monthQuery(m, at);
    if (!query) {
      setPages((p) => ({ ...p, [m]: [] }));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getPracticeDays(query.before, query.limit);
      setPages((p) => ({ ...p, [m]: res.days }));
      const earliest = earliestMonth(res, m);
      if (earliest) setMinMonth((cur) => (cur && cur < earliest ? cur : earliest));
    } catch (e) {
      if (monthRef.current === m) setError(toFriendlyError(e, 'Could not load your calendar.'));
    } finally {
      if (monthRef.current === m) setLoading(false);
    }
  }, []);

  const loadToday = useCallback(async () => {
    try {
      const feed = await getFeedToday();
      if (feed.set?.date) setToday(feed.set.date);
      setTodayDone(!feed.empty && feed.progress.completed);
    } catch {
      // The today cell keeps its ring without a state; the past days do not depend on it.
    }
  }, []);

  // Every focus drops every cached page except the visible month and today's month and reloads both:
  // a late answer on the day view changes a day that any page may hold.
  useFocusEffect(
    useCallback(() => {
      void loadToday();
      const at = todayRef.current;
      const months = [...new Set([monthRef.current, monthOf(at)])];
      setPages((p) => keepPages(p, months));
      for (const m of months) void loadMonth(m, at);
    }, [loadMonth, loadToday]),
  );

  const changeMonth = useCallback(
    (m: string) => {
      setMonth(m);
      monthRef.current = m;
      if (!pages[m]) void loadMonth(m, today);
      else setError(null);
    },
    [loadMonth, pages, today],
  );

  const byDate = useMemo(() => monthDays(pages[month] ?? [], month), [pages, month]);

  const getDay = useCallback(
    (date: string): DayDisplay => {
      const cell = calendarCell(date, today, byDate.get(date), todayDone);
      return { state: cell.state, accessibilityLabel: cell.label, disabled: cell.target === null };
    },
    [byDate, today, todayDone],
  );

  const openDay = useCallback((day: PracticeDayDto) => {
    router.push({ pathname: '/(student)/day', params: { set: day.daily_set_id, date: day.date } } as unknown as Href);
  }, []);

  const open = useCallback(
    (date: string) => {
      const day = byDate.get(date);
      const cell = calendarCell(date, today, day, todayDone);
      if (cell.target === 'feed') router.navigate(FEED);
      else if (cell.target === 'day' && day) openDay(day);
    },
    [byDate, today, todayDone, openDay],
  );

  // Days that still count, newest first: today's month page only, each read from its own month's
  // page when that is loaded, so the list always agrees with the cells (stillOpenDays).
  const stillOpen = useMemo(() => stillOpenDays(pages, monthOf(today)), [pages, today]);

  const loaded = pages[month] !== undefined;

  return (
    <Box className="flex-1 bg-background">
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content}>
          <BackButton fallback={FEED} />
          <Heading accessibilityRole="header" style={[Type.heading, styles.title]}>
            Calendar
          </Heading>
          <UIText className="text-muted-foreground" style={Type.body}>
            Tap a day to see your answers, finish what still counts, or practise.
          </UIText>

          <MonthGrid
            month={month}
            onMonthChange={changeMonth}
            today={today}
            weekStart={1}
            onSelectDate={open}
            getDay={getDay}
            loading={loading && !loaded}
            minMonth={minMonth}
            maxMonth={monthOf(today)}
            accessibilityLabel="Your calendar"
          />
          <DayStateLegend />

          {error ? <ErrorState message={error} onRetry={() => void loadMonth(month, today)} /> : null}

          {stillOpen.length > 0 ? (
            <View style={styles.section}>
              <Heading accessibilityRole="header" style={[Type.heading, styles.sectionTitle]}>
                Still counts
              </Heading>
              <Box className="bg-card border border-hairline rounded-2xl px-4">
                {stillOpen.map((d, i) => (
                  <Pressable
                    key={d.daily_set_id}
                    onPress={() => openDay(d)}
                    style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.hairline }, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`${formatShortDate(d.date)}, ${stillCount(d.pending ?? 0)}`}
                    accessibilityHint="Opens that day"
                  >
                    <Ionicons name="time" size={18} color={theme.pending} accessible={false} />
                    <View style={styles.rowText}>
                      <UIText className="text-foreground" style={Type.bodyBold}>
                        {formatShortDate(d.date)}
                      </UIText>
                      <UIText className="text-sm text-muted-foreground" style={Type.body}>
                        {`${stillCount(d.pending ?? 0)} · ${d.answered} of ${d.total} answered`}
                      </UIText>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} accessible={false} />
                  </Pressable>
                ))}
              </Box>
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Box>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  title: { fontSize: 28, lineHeight: 34 },
  sectionTitle: { fontSize: 18, lineHeight: 24 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  section: { gap: 8, marginTop: 4 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowText: { flex: 1, gap: 2 },
  pressed: { opacity: 0.6 },
});
