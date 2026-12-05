import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getFeedToday, getMe, submitAnswer } from '@/api/client';
import { CoachOverlay } from '@/components/coach-overlay';
import { ErrorState } from '@/components/error-state';
import { type PagerStats, QuestionPager } from '@/components/student/question-pager';
import { SwipeHint } from '@/components/swipe-hint';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { LoadingScreen } from '@/components/ui/loading-screen';
import { Text as UIText } from '@/components/ui/text';
import { Accents, onAccent, Type } from '@/constants/theme';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useTheme } from '@/hooks/use-theme';
import { markCoachSeen, recordSwipe, shouldShowCoach, shouldShowSwipeCue } from '@/lib/coach-storage';
import { cardLabel } from '@/lib/feed-queue';
import { toFriendlyError } from '@/lib/friendly-error';
import type { FeedResponse, QuestionDto, SelfEval } from '@stemreach/core';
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
  const barWidth = useRef(new Animated.Value(0)).current;
  const coachCheckedFor = useRef<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([getFeedToday(), getMe()])
      .then(([f, me]) => {
        setFeed(f);
        setAttempted(0);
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

  useEffect(() => {
    if (reduceRef.current) {
      barWidth.setValue(progressPct * 100);
      return;
    }
    Animated.timing(barWidth, {
      toValue: progressPct * 100,
      duration: 500,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [barWidth, progressPct]);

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

  const handleSubmit = useCallback(
    async (questionId: string, body: { selected_option?: number; self_eval?: SelfEval }) => {
      if (!feed?.set) throw new Error('no active set');
      return submitAnswer({ question_id: questionId, daily_set_id: feed.set.id, ...body });
    },
    [feed],
  );

  const handleAnswered = useCallback(() => setAttempted((n) => n + 1), []);

  // Only the in-session finish routes to the summary. A feed that is already
  // complete on load renders the "Done for today" state below instead —
  // redirecting there made summary's "Back to home" (→ / → feed → summary)
  // loop forever, and showed a fabricated "0/N · 0%" score on reopen.
  const handleFinish = useCallback((stats: PagerStats) => {
    router.replace({
      pathname: '/(student)/summary',
      params: { correct: String(stats.correct), attempted: String(stats.attempted) },
    });
  }, []);

  // Count real swipes only (not Next-button scrolls) toward the cue limit.
  const handleSwipe = useCallback(() => {
    if (userId) void recordSwipe(AsyncStorage, userId).then(() => shouldShowSwipeCue(AsyncStorage, userId)).then(setCueOn);
  }, [userId]);

  if (loading) {
    return <LoadingScreen label="Loading today's questions" />;
  }

  const openProfile = () => router.push('/profile' as Href);
  const openStudy = () => router.push('/(self-study)');
  const openPast = () => router.push('/(student)/past' as Href);

  // Offline self-study / profile (theme and sign out live there): shared by the
  // empty and error states so a student is never stuck on a screen with only Retry.
  const escapeHatches = (
    <View style={styles.emptyActions}>
      <Pressable
        onPress={openStudy}
        style={({ pressed }) => [styles.pill, pressed && { opacity: 0.6 }]}
        accessibilityRole="button"
        accessibilityLabel="My decks"
      >
        <Ionicons name="library-outline" size={14} color={theme.textSecondary} />
        <UIText className="text-muted-foreground font-semibold" style={Type.bodySemi}>
          My decks
        </UIText>
      </Pressable>
      <Pressable
        onPress={openPast}
        style={({ pressed }) => [styles.pill, pressed && { opacity: 0.6 }]}
        accessibilityRole="button"
        accessibilityLabel="Past questions"
      >
        <Ionicons name="time-outline" size={14} color={theme.textSecondary} />
        <UIText className="text-muted-foreground font-semibold" style={Type.bodySemi}>
          Past questions
        </UIText>
      </Pressable>
      <Pressable
        onPress={openProfile}
        style={({ pressed }) => [styles.pill, pressed && { opacity: 0.6 }]}
        accessibilityRole="button"
        accessibilityLabel="Profile"
      >
        <Ionicons name="person-circle-outline" size={16} color={theme.textSecondary} />
        <UIText className="text-muted-foreground font-semibold" style={Type.bodySemi}>
          Profile
        </UIText>
      </Pressable>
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
        <Text style={{ fontSize: 56 }} accessible={false}>
          🎊
        </Text>
        <Heading accessibilityRole="header" className="text-center text-2xl" style={Type.heading}>
          {"You're done for today!"}
        </Heading>
        <UIText className="text-muted-foreground text-center" style={Type.body}>
          You finished today&apos;s revision. Come back tomorrow for a fresh set, or review your own decks now.
        </UIText>
        <UIText className="text-muted-foreground" style={Type.bodySemi}>
          {streak >= 1 ? `Current streak: ${streak} 🔥` : '0 day streak — come back tomorrow!'}
        </UIText>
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
        <Text style={{ fontSize: 56 }} accessible={false}>
          📭
        </Text>
        <Heading accessibilityRole="header" className="text-center text-2xl" style={Type.heading}>
          No revision yet today
        </Heading>
        <UIText className="text-muted-foreground text-center" style={Type.body}>
          Your teacher hasn&apos;t activated today&apos;s topics yet. Check back later!
        </UIText>
        <UIText className="text-muted-foreground" style={Type.bodySemi}>
          {streak >= 1 ? `Current streak: ${streak} 🔥` : '0 day streak — start your streak today!'}
        </UIText>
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
        <Box className="flex-1 bg-card rounded-2xl px-3.5 py-2.5 gap-2" style={styles.progressCard}>
          <View style={styles.progressRow}>
            <View
              style={styles.progressLabel}
              accessible
              accessibilityLabel={`Progress: ${shownCount} of ${feed.progress.total} questions answered`}
            >
              <Ionicons name="flash" size={14} color={Accents.primary} />
              <UIText className="text-sm font-bold text-foreground" style={Type.bodyBold} numberOfLines={1}>
                {shownCount}/{feed.progress.total}
              </UIText>
            </View>
            <View
              style={styles.progressLabel}
              accessible
              accessibilityLabel={streak >= 1 ? `Streak: ${streak} ${streak === 1 ? 'day' : 'days'} in a row` : '0 day streak'}
            >
              <Ionicons name="flame" size={14} color={streak >= 1 ? Accents.warn : Accents.border} />
              <UIText className="text-sm font-bold text-foreground" style={Type.bodyBold} numberOfLines={1}>
                {streak}
              </UIText>
            </View>
          </View>
          <View style={styles.barTrack} accessible={false} importantForAccessibility="no-hide-descendants">
            <Animated.View style={[styles.barFill, { width: barWidth.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }) }]} />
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
          style={({ pressed }) => [styles.avatar, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          accessibilityLabel="Profile"
        >
          <Text style={[styles.avatarText, Type.bodyBold, { color: onAccent(Accents.primary) }]} accessible={false}>
            {initials(fullName)}
          </Text>
        </Pressable>
      </View>

      <QuestionPager
        questions={feed.questions}
        labelFor={labelFor}
        onSubmit={handleSubmit}
        onAnswered={handleAnswered}
        onFinish={handleFinish}
        onSwipe={handleSwipe}
        onIndexChange={setCurrent}
        paused={coachOpen}
        overlay={showCue ? <SwipeHint bottom={2} /> : null}
      />

      <CoachOverlay visible={coachOpen} onClose={closeCoach} topOffset={listTop} />
    </Box>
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
  barTrack: { height: 8, borderRadius: 4, backgroundColor: Accents.track, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4, backgroundColor: Accents.primary },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Accents.primary,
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
