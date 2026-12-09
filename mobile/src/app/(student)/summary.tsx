import { Ionicons } from '@expo/vector-icons';
import { type Href, Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getFeedToday, getMe } from '@/api/client';
import { getPracticeDays } from '@/api/practice';
import { Confetti } from '@/components/confetti';
import { DayStateSwatch } from '@/components/month-grid';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { Text as UIText } from '@/components/ui/text';
import { Type } from '@/constants/theme';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useTheme } from '@/hooks/use-theme';
import { FINISH_EARLY_COPY } from '@/lib/feed-queue';
import { localDateString } from '@/lib/sm2';
import { subjectColors, subjectIcon } from '@/lib/subject';
import { COUNT_UP_MS, countUpValue, parseTopicCounts, summaryTopicRows, weekStrip, type WeekDay } from '@/lib/summary';
import type { FeedResponse, MeResponse, PracticeDayDto } from '@stemreach/core';

const CALENDAR: Href = '/(student)/my-calendar' as Href;

/**
 * End of the day's session (Direction A, D5b): score card with a count-up, the API's streak, a
 * "This week" strip of days (never presented as the streak), this session's topics, then the CTA
 * ladder. Only a win the server agrees with is shown: today's feed must be `completed`, or the
 * student chose "Finish for today" after answering at least one card. Every animation reads
 * useReducedMotion(): reduced motion shows the final score at once, with no movement or confetti.
 */
export default function SummaryScreen() {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const { correct = '0', attempted = '0', early, topics } = useLocalSearchParams<{ correct: string; attempted: string; early?: string; topics?: string }>();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [feed, setFeed] = useState<FeedResponse | null>(null);
  const [days, setDays] = useState<PracticeDayDto[] | null>(null);
  // 'checking' → spinner, 'ok' → summary, 'early' → summary with the finish-early copy, 'leave' → back to the feed.
  const [gate, setGate] = useState<'checking' | 'ok' | 'early' | 'leave'>('checking');
  const pop = useRef(new Animated.Value(0)).current;

  // URL params only carry this session's score; on a web refresh or a hand-typed
  // URL they may be missing or junk — degrade to the no-score copy, never "0/0".
  const a = Number(attempted);
  const c = Number(correct);
  const hasSession = Number.isFinite(a) && Number.isFinite(c) && a > 0 && c >= 0 && c <= a;
  const pct = hasSession ? Math.round((c / a) * 100) : 0;
  const finishedEarly = early === '1' && hasSession;

  useEffect(() => {
    getMe().then(setMe).catch(() => undefined);
    // Best effort: without past days the strip is left out (the streak line still shows).
    getPracticeDays(null, 7).then((r) => setDays(r.days)).catch(() => undefined);
  }, []);

  useEffect(() => {
    let alive = true;
    getFeedToday()
      .then((f) => {
        if (!alive) return;
        setFeed(f);
        setGate(f.progress.completed ? 'ok' : finishedEarly ? 'early' : 'leave');
      })
      // Feed unreachable (offline right after finishing): trust the in-session score, never a hand-typed URL.
      .catch(() => alive && setGate(finishedEarly ? 'early' : hasSession ? 'ok' : 'leave'));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = gate === 'ok' || gate === 'early';

  // The card rises in and the score counts up; reduced motion: final state at once.
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!shown) return;
    if (reduced) {
      pop.setValue(1);
      setCount(c);
      return;
    }
    Animated.timing(pop, { toValue: 1, duration: 260, delay: 120, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    if (!hasSession) return;
    let frame = 0;
    const start = Date.now();
    const tick = () => {
      const elapsed = Date.now() - start;
      setCount(countUpValue(elapsed, c));
      if (elapsed < COUNT_UP_MS) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [shown, reduced, pop, c, hasSession]);

  const today = feed?.set?.date ?? localDateString();
  const todayDone = !!feed && !feed.empty && feed.progress.completed;
  const week = useMemo(() => (days ? weekStrip(today, days, todayDone) : null), [days, today, todayDone]);
  const rows = useMemo(() => summaryTopicRows(feed?.sections, parseTopicCounts(topics)), [feed, topics]);

  if (gate === 'leave') return <Redirect href="/" />;
  if (gate === 'checking') {
    return (
      <Box className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" accessibilityLabel="Loading" />
      </Box>
    );
  }

  const streak = me?.streak.current ?? 0;

  return (
    <Box className="flex-1 bg-background">
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.titleBlock}>
            <Heading accessibilityRole="header" style={[Type.heading, styles.title]}>
              {gate === 'early' ? 'Finished for today' : "You're done for today!"}
            </Heading>
          </View>

          <Animated.View
            style={{ opacity: pop, transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}
          >
            <Box className="bg-card border border-hairline rounded-3xl p-5 gap-4 shadow-sm dark:shadow-none">
              {hasSession ? (
                <View accessible accessibilityLabel={`${c} out of ${a} correct this session, ${pct} percent`} style={styles.scoreRow}>
                  <UIText accessible={false} maxFontSizeMultiplier={1.3} style={[Type.heading, styles.score, { color: theme.text }]}>
                    {count}
                  </UIText>
                  <UIText accessible={false} maxFontSizeMultiplier={1.3} style={[Type.heading, styles.of, { color: theme.textSecondary }]}>
                    /{a}
                  </UIText>
                  <View style={[styles.pctPill, { backgroundColor: theme.backgroundSelected }]}>
                    <Ionicons name="trending-up" size={16} color={theme.successText} accessible={false} />
                    <UIText style={[Type.bodyBold, { color: theme.text }]}>{`${pct}%`}</UIText>
                  </View>
                </View>
              ) : (
                <View style={styles.noScore}>
                  <Ionicons name="checkmark-done-circle-outline" size={28} color={theme.primaryText} accessible={false} />
                  <UIText className="text-foreground flex-1" style={Type.bodyBold}>
                    You made it through today&apos;s set — every card counts.
                  </UIText>
                </View>
              )}
              {hasSession ? (
                <UIText accessible={false} className="text-muted-foreground -mt-3" style={Type.body}>
                  correct this session
                </UIText>
              ) : null}

              {me != null ? (
                <View
                  style={styles.streakRow}
                  accessible
                  accessibilityLabel={`${streak} day streak${me.streak.best > 0 ? `, best ${me.streak.best}` : ''}`}
                >
                  <Ionicons name="flame" size={18} color={streak >= 1 ? theme.streak : theme.missed} accessible={false} />
                  <UIText style={[Type.bodyBold, { color: streak >= 1 ? theme.streakText : theme.textSecondary }]}>{`${streak}-day streak`}</UIText>
                  {me.streak.best > 0 ? (
                    <UIText className="text-muted-foreground ml-auto" style={Type.bodySemi}>
                      {`Best ${me.streak.best}`}
                    </UIText>
                  ) : null}
                </View>
              ) : null}

              {week ? <WeekStrip week={week} /> : null}
            </Box>
          </Animated.View>

          {rows.length > 0 ? (
            <Box className="bg-card border border-hairline rounded-3xl p-5 gap-3">
              <UIText accessibilityRole="header" className="text-foreground" style={[Type.heading, styles.cardTitle]}>
                This session&apos;s topics
              </UIText>
              {rows.map((r) => {
                const s = subjectColors(r.subject);
                return (
                  <View key={r.id} style={styles.topicRow} accessible accessibilityLabel={`${r.name}: ${r.correct} of ${r.attempted} correct`}>
                    <Ionicons name={subjectIcon(r.subject)} size={18} color={theme[s.text]} accessible={false} />
                    <UIText className="text-foreground flex-1" style={Type.bodySemi} numberOfLines={2}>
                      {r.name}
                    </UIText>
                    <View style={[styles.mini, { backgroundColor: theme.track }]}>
                      <View style={[styles.miniFill, { width: `${Math.round((r.correct / r.attempted) * 100)}%`, backgroundColor: theme[s.fill] }]} />
                    </View>
                    <UIText className="text-muted-foreground" style={[Type.bodyBold, styles.topicCount]}>
                      {`${r.correct}/${r.attempted}`}
                    </UIText>
                  </View>
                );
              })}
            </Box>
          ) : null}

          {me != null && (me.srs.due_tomorrow > 0 || me.srs.due_today > 0) ? (
            <View style={styles.note}>
              <Ionicons name="time-outline" size={16} color={theme.textSecondary} accessible={false} />
              <UIText className="text-sm text-muted-foreground flex-1" style={Type.body}>
                {me.srs.due_today > 0
                  ? `${me.srs.due_today} card(s) still waiting today${me.srs.due_tomorrow > 0 ? ` · ${me.srs.due_tomorrow} due tomorrow` : ''}`
                  : `${me.srs.due_tomorrow} card(s) due tomorrow. Smart review keeps them fresh.`}
              </UIText>
            </View>
          ) : null}

          {gate === 'early' ? (
            <View style={[styles.earlyBox, { borderColor: theme.hairline, backgroundColor: theme.backgroundSelected }]}>
              <Ionicons name="calendar-outline" size={18} color={theme.primaryText} accessible={false} />
              <UIText className="text-base text-foreground flex-1" style={Type.body}>
                {FINISH_EARLY_COPY}
              </UIText>
            </View>
          ) : (
            <UIText className="text-sm text-muted-foreground text-center" style={Type.body}>
              Come back tomorrow for a fresh set!
            </UIText>
          )}

          <View style={styles.ctas}>
            <Button variant="default" size="lg" className="min-h-11 rounded-2xl" onPress={() => router.replace('/')}>
              <ButtonText style={Type.bodyBold}>Back to home</ButtonText>
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="min-h-11 rounded-2xl"
              onPress={() => router.push(CALENDAR)}
              accessibilityRole="button"
              accessibilityLabel="See my calendar"
            >
              <Ionicons name="calendar-outline" size={16} color={theme.text} accessible={false} />
              <ButtonText style={Type.bodyBold}>See my calendar</ButtonText>
            </Button>
            <Pressable
              onPress={() => router.push('/(self-study)')}
              style={({ pressed }) => [styles.textLink, pressed && { opacity: 0.6 }]}
              accessibilityRole="button"
              accessibilityLabel="Review my decks in self-study"
            >
              <UIText className="text-primary-text" style={[Type.bodyBold, styles.textLinkLabel]}>
                Review my decks
              </UIText>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
      <Confetti fire={gate === 'ok' && hasSession} colors={[theme.ok, theme.progress, theme.streak, theme.primary]} />
    </Box>
  );
}

/** "This week": Monday to Sunday, each day's state as the calendar draws it, today ringed. Days, not the streak. */
function WeekStrip({ week }: { week: WeekDay[] }) {
  const theme = useTheme();
  return (
    <View style={styles.week}>
      <UIText className="text-muted-foreground" style={[Type.bodyBold, styles.weekTitle]}>
        This week
      </UIText>
      <View style={styles.weekRow} accessibilityRole="list" accessibilityLabel="This week">
        {week.map((d) => (
          <View key={d.date} style={styles.weekDay} accessible accessibilityRole="text" accessibilityLabel={d.label}>
            <View style={[styles.todayRing, { borderColor: d.isToday ? theme.today : 'transparent' }]}>
              <DayStateSwatch state={d.state} size={28} doneMark emptyEdge={theme.hairline} />
            </View>
            <UIText
              accessible={false}
              style={[d.isToday ? Type.bodyBold : Type.bodySemi, styles.weekLetter, { color: d.isToday ? theme.text : theme.textSecondary }]}
            >
              {d.letter}
            </UIText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 20, gap: 16, paddingBottom: 32, flexGrow: 1, justifyContent: 'center' },
  titleBlock: { gap: 4 },
  title: { fontSize: 28, lineHeight: 34 },
  scoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4, flexWrap: 'wrap' },
  score: { fontSize: 56, lineHeight: 60 },
  of: { fontSize: 28, lineHeight: 34 },
  pctPill: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'center' },
  noScore: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  streakRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  week: { gap: 8 },
  weekTitle: { fontSize: 13 },
  weekRow: { flexDirection: 'row', justifyContent: 'space-between' },
  weekDay: { alignItems: 'center', gap: 4, minWidth: 36 },
  todayRing: { borderWidth: 2, borderRadius: 12, padding: 2 },
  weekLetter: { fontSize: 12 },
  cardTitle: { fontSize: 17, lineHeight: 22 },
  topicRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28 },
  mini: { width: 56, height: 6, borderRadius: 3, overflow: 'hidden' },
  miniFill: { height: 6, borderRadius: 3 },
  topicCount: { fontSize: 13, minWidth: 32, textAlign: 'right' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  earlyBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderWidth: 1, borderRadius: 16, padding: 14 },
  ctas: { gap: 10 },
  textLink: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  textLinkLabel: { textDecorationLine: 'underline' },
});
