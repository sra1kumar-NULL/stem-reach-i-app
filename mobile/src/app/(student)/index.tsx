import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { type Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getFeedToday, getMe, submitAnswer } from '@/api/client';
import { CoachOverlay } from '@/components/coach-overlay';
import { ConfirmSheet } from '@/components/confirm-sheet';
import { ErrorState } from '@/components/error-state';
import type { AnswerBody } from '@/components/question-card';
import { type PagerStats, QuestionPager } from '@/components/student/question-pager';
import { SwipeHint } from '@/components/swipe-hint';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { LoadingScreen } from '@/components/ui/loading-screen';
import { Text as UIText } from '@/components/ui/text';
import { Accents, Type } from '@/constants/theme';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useTheme } from '@/hooks/use-theme';
import { markCoachSeen, recordSwipe, shouldShowCoach, shouldShowSwipeCue } from '@/lib/coach-storage';
import { cardLabel, FINISH_EARLY_COPY, shouldPulseFlame } from '@/lib/feed-queue';
import { toFriendlyError } from '@/lib/friendly-error';
import { barOffset, MOTION } from '@/lib/motion';
import { feedBarSubject, subjectColors, subjectForSection } from '@/lib/subject';
import { encodeTopicCounts } from '@/lib/summary';
import type { FeedResponse, QuestionDto } from '@stemreach/core';
import { initials } from '@/lib/profile';

const HEADER_HEIGHT = 64;

export default function FeedScreen() {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { coach } = useLocalSearchParams<{ coach?: string }>();
  /** Header sits below the status bar / notch; the list starts under it. */
  const headerTop = insets.top + 8;
  const listTop = headerTop + HEADER_HEIGHT;
  const compactHeader = windowWidth < 360;
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const reduceRef = useRef(reduceMotion);
  reduceRef.current = reduceMotion;
  const [feed, setFeed] = useState<FeedResponse | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [streak, setStreak] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Cards answered this session (the pager counts each card once). */
  const [attempted, setAttempted] = useState(0);
  const [current, setCurrent] = useState(0);
  const [coachOpen, setCoachOpen] = useState(false);
  const [cueOn, setCueOn] = useState(false);
  const barX = useRef(new Animated.Value(0)).current;
  const [trackWidth, setTrackWidth] = useState(0);
  const shownWidthRef = useRef(0);
  /** Set once the streak was refetched after this session's first answer (reset on every load). */
  const askedStreakRef = useRef(false);
  const coachCheckedFor = useRef<string | null>(null);
  /** Bumped on every load: remounts the pager so a reload starts a fresh session. */
  const [feedVersion, setFeedVersion] = useState(0);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([getFeedToday(), getMe()])
      .then(([f, me]) => {
        setFeed(f);
        setFeedVersion((v) => v + 1);
        setAttempted(0);
        askedStreakRef.current = false;
        setCurrent(0);
        setStreak(me.streak.current);
        setUserId(me.profile.id);
        setFullName(me.profile.full_name);
      })
      .catch((e) => setError(toFriendlyError(e, 'Could not load today\'s revision.')))
      .finally(() => setLoading(false));
  }, []);

  // Reviews are uncapped (up to MAX_QUEUE) while `total` is the per-section
  // target, so `answered` can legitimately exceed it (e.g. 18/15). The header
  // tracks target progress — clamp the numerator and the bar at `total`.
  const shownAnswered = (feed?.progress.answered ?? 0) + attempted;
  const progressPct = feed && feed.progress.total > 0 ? Math.min(shownAnswered / feed.progress.total, 1) : 0;

  useEffect(load, [load]);

  // Progress fill: full track width, translated left by the part not done (native driver; a width
  // animation cannot run there). Laid out before paint so the fill never flashes full width.
  useLayoutEffect(() => {
    if (trackWidth === 0) return;
    const to = barOffset(progressPct, trackWidth);
    const firstLayout = shownWidthRef.current !== trackWidth;
    shownWidthRef.current = trackWidth;
    if (reduceRef.current) {
      barX.setValue(to);
      return;
    }
    // First layout (or a resize): grow from empty, as the width animation did.
    if (firstLayout) barX.setValue(barOffset(0, trackWidth));
    Animated.timing(barX, { toValue: to, duration: MOTION.barMs, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [barX, progressPct, trackWidth]);

  const feedReady = !!feed && !feed.empty && !feed.progress.completed;

  // First-run coach: once per user (storage), or whenever opened with ?coach=1.
  useEffect(() => {
    if (!feedReady || !userId || coachCheckedFor.current === userId) return;
    coachCheckedFor.current = userId;
    let alive = true;
    shouldShowCoach(AsyncStorage, userId).then((show) => alive && show && setCoachOpen(true));
    shouldShowSwipeCue(AsyncStorage, userId).then((show) => alive && setCueOn(show));
    return () => {
      alive = false;
    };
  }, [feedReady, userId]);

  useEffect(() => {
    if (coach === '1' && feedReady) setCoachOpen(true);
  }, [coach, feedReady]);

  const closeCoach = useCallback(() => {
    setCoachOpen(false);
    if (userId) void markCoachSeen(AsyncStorage, userId);
    // Clear the param so Profile -> How it works can open it again.
    if (coach) router.setParams({ coach: undefined });
  }, [userId, coach]);

  const sectionLabel = useCallback(
    (sectionId: string) => feed?.sections.find((s) => s.id === sectionId)?.name ?? 'Revision',
    [feed],
  );
  const labelFor = useCallback(
    (q: QuestionDto, index: number, count: number) => `${sectionLabel(q.section_id)} · ${cardLabel(index, count)}`,
    [sectionLabel],
  );
  const subjectFor = useCallback((q: QuestionDto) => subjectForSection(feed?.sections, q.section_id), [feed]);

  const handleSubmit = useCallback(
    async (questionId: string, body: AnswerBody) => {
      if (!feed?.set) throw new Error('no active set');
      return submitAnswer({ question_id: questionId, daily_set_id: feed.set.id, ...body });
    },
    [feed],
  );

  // First accepted answer of a feed that loaded with nothing answered: refetch the streak from the
  // API (rule A lives there; a late answer may already have counted today) and pulse the flame
  // once if it went up. Never on reopen, never computed here.
  const streakRef = useRef(streak);
  streakRef.current = streak;
  const flameScale = useRef(new Animated.Value(1)).current;
  const handleAnswered = useCallback(() => {
    setAttempted((n) => n + 1);
    if (askedStreakRef.current || !feed || feed.progress.answered !== 0) return;
    askedStreakRef.current = true;
    const loadedAnswered = feed.progress.answered;
    getMe()
      .then((me) => {
        const next = me.streak.current;
        const pulse = shouldPulseFlame(loadedAnswered, streakRef.current, next);
        setStreak(next);
        if (!pulse || reduceRef.current) return;
        Animated.sequence([
          Animated.timing(flameScale, { toValue: MOTION.pulseTo, duration: 150, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(flameScale, { toValue: 1, duration: 150, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        ]).start();
      })
      .catch(() => undefined); // keep the shown streak; the next load corrects it
  }, [feed, flameScale]);

  // Coming back to the feed (from the Calendar, after late answers): refetch the streak so the shown
  // value, and so the flame-pulse baseline, is current before the next answer. A late answer counts
  // as activity today (rule A, API-side), so its increase is absorbed here and never pulses the flame.
  const focusedOnceRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnceRef.current) {
        focusedOnceRef.current = true; // the first focus is the initial load, which reads getMe itself
        return;
      }
      getMe()
        .then((me) => setStreak(me.streak.current))
        .catch(() => undefined);
    }, []),
  );

  // Only the in-session finish routes to the summary. A feed that is already
  // complete on load renders the "Done for today" state below instead —
  // redirecting there made summary's "Back to home" (→ / → feed → summary)
  // loop forever, and showed a fabricated "0/N · 0%" score on reopen.
  const handleFinish = useCallback((stats: PagerStats) => {
    router.replace({
      pathname: '/(student)/summary',
      params: { correct: String(stats.correct), attempted: String(stats.attempted), topics: encodeTopicCounts(stats.bySection) },
    });
  }, []);

  // "Finish for today" is client-only: confirm, then show the summary with the early copy. Nothing
  // is sent; the server turns today's leftovers into pending questions from tomorrow (ADR-0004).
  const [earlyStats, setEarlyStats] = useState<PagerStats | null>(null);
  const cancelEarly = useCallback(() => setEarlyStats(null), []);
  const confirmEarly = useCallback(() => {
    if (!earlyStats) return;
    setEarlyStats(null);
    router.replace({
      pathname: '/(student)/summary',
      params: { correct: String(earlyStats.correct), attempted: String(earlyStats.attempted), topics: encodeTopicCounts(earlyStats.bySection), early: '1' },
    });
  }, [earlyStats]);

  // Count real swipes only (not Next-button scrolls) toward the cue limit.
  const handleSwipe = useCallback(() => {
    if (userId) void recordSwipe(AsyncStorage, userId).then(() => shouldShowSwipeCue(AsyncStorage, userId)).then(setCueOn);
  }, [userId]);

  if (loading) {
    return <LoadingScreen label="Loading today's questions" />;
  }

  const openProfile = () => router.push('/profile' as Href);
  const openStudy = () => router.push('/(self-study)');
  const openCalendar = () => router.push('/(student)/my-calendar' as Href);

  // Offline self-study / profile (theme and sign out live there): shared by the
  // empty and error states so a student is never stuck on a screen with only Retry.
  const escapeHatches = (
    <View style={styles.emptyActions}>
      <NavPill icon="library-outline" label="My decks" onPress={openStudy} />
      <NavPill icon="calendar-outline" label="Calendar" onPress={openCalendar} />
      <NavPill icon="person-circle-outline" iconSize={16} label="Profile" onPress={openProfile} />
    </View>
  );

  /** Secondary action on the Done / empty states: a text link, not a second button. */
  const refreshLink = (
    <Pressable
      onPress={load}
      style={({ pressed }) => [styles.textLink, pressed && { opacity: 0.6 }]}
      accessibilityRole="button"
      accessibilityLabel="Refresh"
    >
      <UIText className="text-primary-text" style={[Type.bodyBold, styles.textLinkLabel]}>
        Refresh
      </UIText>
    </Pressable>
  );

  if (error) {
    return (
      <ErrorState fill message={error} onRetry={load}>
        {escapeHatches}
      </ErrorState>
    );
  }

  if (feed?.progress.completed) {
    return (
      <Box className="flex-1 items-center justify-center p-8 gap-4 bg-background">
        <Ionicons name="checkmark-done-circle-outline" size={64} color={theme.primaryText} accessible={false} />
        <Heading accessibilityRole="header" className="text-center text-2xl" style={Type.heading}>
          {"You're done for today!"}
        </Heading>
        <UIText className="text-muted-foreground text-center" style={Type.body}>
          You finished today&apos;s revision. Come back tomorrow for a fresh set, or review your own decks now.
        </UIText>
        <StreakLine streak={streak} zero="0 day streak — come back tomorrow!" />
        <Button variant="default" className="min-h-11 rounded-xl" onPress={openStudy} accessibilityRole="button" accessibilityLabel="Review my decks">
          <ButtonText style={Type.bodyBold}>Review my decks</ButtonText>
        </Button>
        {escapeHatches}
        {refreshLink}
      </Box>
    );
  }

  if (!feed || feed.empty) {
    return (
      <Box className="flex-1 items-center justify-center p-8 gap-4 bg-background">
        <Ionicons name="file-tray-outline" size={64} color={theme.textSecondary} accessible={false} />
        <Heading accessibilityRole="header" className="text-center text-2xl" style={Type.heading}>
          No revision yet today
        </Heading>
        <UIText className="text-muted-foreground text-center" style={Type.body}>
          Your teacher hasn&apos;t activated today&apos;s topics yet. Check back later!
        </UIText>
        <StreakLine streak={streak} zero="0 day streak — start your streak today!" />
        {escapeHatches}
        {refreshLink}
      </Box>
    );
  }

  const shownCount = Math.min(shownAnswered, feed.progress.total);
  // SWIPE_CUE_COPY is platform-specific: "Swipe up" on phones, the keyboard cue only on web.
  const showCue = cueOn && !coachOpen && current < feed.questions.length - 1;

  return (
    <Box className="flex-1 bg-background" style={{ paddingTop: listTop, paddingBottom: insets.bottom }}>
      <View style={[styles.header, styles.headerNoPointer, { top: headerTop }]}>
        <Box className="flex-1 bg-card border border-hairline rounded-2xl px-3.5 py-2.5 gap-2 shadow-sm dark:shadow-none" style={styles.progressCard}>
          <View style={styles.progressRow}>
            <View
              style={styles.progressLabel}
              accessible
              accessibilityLabel={`Progress: ${shownCount} of ${feed.progress.total} questions answered`}
            >
              <Ionicons name="flash" size={14} color={theme.progress} />
              <UIText className="text-sm font-bold text-foreground" style={Type.bodyBold} numberOfLines={1}>
                {shownCount}/{feed.progress.total}
              </UIText>
            </View>
            <View
              style={styles.progressLabel}
              accessible
              accessibilityLabel={streak >= 1 ? `Streak: ${streak} ${streak === 1 ? 'day' : 'days'} in a row` : '0 day streak'}
            >
              <Animated.View style={{ transform: [{ scale: flameScale }] }}>
                <Ionicons name="flame" size={14} color={streak >= 1 ? theme.streak : theme.missed} />
              </Animated.View>
              <UIText className="text-sm font-bold" style={[Type.bodyBold, { color: streak >= 1 ? theme.streakText : theme.textSecondary }]} numberOfLines={1}>
                {streak}
              </UIText>
            </View>
          </View>
          <View
            style={[styles.barTrack, { backgroundColor: theme.track }]}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            onLayout={(e) => setTrackWidth(Math.round(e.nativeEvent.layout.width))}
          >
            {trackWidth > 0 && (
              <Animated.View
                style={[
                  styles.barFill,
                  { backgroundColor: theme[subjectColors(feedBarSubject(feed.sections)).fill], transform: [{ translateX: barX }] },
                ]}
              />
            )}
          </View>
        </Box>
        <Pressable
          onPress={openStudy}
          style={({ pressed }) => [compactHeader ? styles.studyIcon : styles.pill, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel="My decks"
        >
          <Ionicons name="library-outline" size={compactHeader ? 20 : 14} color={theme.textSecondary} />
          {!compactHeader && (
            <UIText className="text-muted-foreground font-semibold" style={Type.bodySemi}>
              My decks
            </UIText>
          )}
        </Pressable>
        <Pressable
          onPress={openProfile}
          style={({ pressed }) => [styles.avatar, { backgroundColor: theme.primary }, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          accessibilityLabel="Profile"
        >
          <Text style={[styles.avatarText, Type.bodyBold, { color: theme.onPrimary }]} accessible={false}>
            {initials(fullName)}
          </Text>
        </Pressable>
      </View>

      <QuestionPager
        key={feedVersion}
        questions={feed.questions}
        labelFor={labelFor}
        subjectFor={subjectFor}
        onSubmit={handleSubmit}
        onAnswered={handleAnswered}
        onFinish={handleFinish}
        onFinishEarly={setEarlyStats}
        onSwipe={handleSwipe}
        onIndexChange={setCurrent}
        paused={coachOpen || earlyStats != null}
        overlay={showCue ? <SwipeHint bottom={2} /> : null}
      />

      <CoachOverlay visible={coachOpen} onClose={closeCoach} topOffset={listTop} />
      <ConfirmSheet
        visible={earlyStats != null}
        title="Finish for today?"
        message={FINISH_EARLY_COPY}
        confirmLabel="Finish for today"
        cancelLabel="Keep going"
        onConfirm={confirmEarly}
        onCancel={cancelEarly}
      />
    </Box>
  );
}

/** Streak line on the done / empty states: coral flame and number (the API's streak, never computed here). */
function StreakLine({ streak, zero }: { streak: number; zero: string }) {
  const theme = useTheme();
  if (streak < 1) {
    return (
      <UIText className="text-muted-foreground" style={Type.bodySemi}>
        {zero}
      </UIText>
    );
  }
  return (
    <View style={styles.streakLine} accessible accessibilityLabel={`Current streak: ${streak} ${streak === 1 ? 'day' : 'days'}`}>
      <Ionicons name="flame" size={16} color={theme.streak} />
      <UIText style={[Type.bodySemi, { color: theme.streakText }]}>{`Current streak: ${streak}`}</UIText>
    </View>
  );
}

/** Outlined 44pt pill used for the feed's escape hatches. */
function NavPill({ icon, label, onPress, iconSize = 14 }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; iconSize?: number }) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.pill, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={iconSize} color={theme.textSecondary} />
      <UIText className="text-muted-foreground font-semibold" style={Type.bodySemi}>
        {label}
      </UIText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerNoPointer: { pointerEvents: 'box-none' },
  progressCard: { minWidth: 0 },
  progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  progressLabel: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  barTrack: { height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { width: '100%', height: 8, borderRadius: 4 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 15 },
  studyIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Accents.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textLink: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  textLinkLabel: { textDecorationLine: 'underline' },
  streakLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  emptyActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 10 },
  pill: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: Accents.border,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
});
