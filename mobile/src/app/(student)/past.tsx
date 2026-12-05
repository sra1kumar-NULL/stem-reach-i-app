import { Ionicons } from '@expo/vector-icons';
import { type Href, router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getPracticeDays } from '@/api/practice';
import { BackButton } from '@/components/back-button';
import { ErrorState } from '@/components/error-state';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { LoadingScreen } from '@/components/ui/loading-screen';
import { Text as UIText } from '@/components/ui/text';
import { Accents, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatLongDate, formatShortDate } from '@/lib/calendar';
import { toFriendlyError } from '@/lib/friendly-error';
import { dayLabel, splitDays } from '@/lib/practice';
import type { PracticeDayDto } from '@stemreach/core';

export default function PastQuestionsScreen() {
  const theme = useTheme();
  const [days, setDays] = useState<PracticeDayDto[] | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  // Pages already shown, so a refresh on focus (after practising) reloads them all with fresh counts.
  const pagesRef = useRef(1);

  const load = useCallback(async () => {
    setError(null);
    try {
      let all: PracticeDayDto[] = [];
      let before: string | null = null;
      for (let page = 0; page < pagesRef.current; page++) {
        const res = await getPracticeDays(before);
        all = [...all, ...res.days];
        before = res.next_before;
        if (!before) break;
      }
      setDays(all);
      setNextBefore(before);
    } catch (e) {
      setError(toFriendlyError(e, 'Could not load your past questions.'));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const loadMore = async () => {
    if (!nextBefore || more) return;
    setMore(true);
    setMoreError(null);
    try {
      const res = await getPracticeDays(nextBefore);
      setDays((d) => [...(d ?? []), ...res.days]);
      setNextBefore(res.next_before);
      pagesRef.current += 1;
    } catch (e) {
      setMoreError(toFriendlyError(e, 'Could not load older days.'));
    } finally {
      setMore(false);
    }
  };

  if (error) {
    return (
      <ErrorState fill message={error} onRetry={load}>
        <BackButton fallback={'/' as Href} />
      </ErrorState>
    );
  }
  if (!days) return <LoadingScreen label="Loading past questions" />;

  const { missed } = splitDays(days);
  const open = (d: PracticeDayDto) => router.push({ pathname: '/(student)/practice', params: { set: d.daily_set_id, date: d.date } } as unknown as Href);

  const row = (d: PracticeDayDto, keyPrefix: string) => (
    <Pressable
      key={`${keyPrefix}-${d.daily_set_id}`}
      onPress={() => open(d)}
      style={({ pressed }) => [styles.row, { borderColor: Accents.border }, pressed && { opacity: 0.6 }]}
      accessibilityRole="button"
      accessibilityLabel={`${formatLongDate(d.date)}. ${dayLabel(d)}`}
      accessibilityHint="Opens that day's questions for practice"
    >
      <View style={styles.rowText}>
        <UIText className="text-foreground" style={Type.bodyBold}>
          {formatShortDate(d.date)}
        </UIText>
        <UIText className={d.missed > 0 ? 'text-sm text-warn-text' : 'text-sm text-muted-foreground'} style={Type.body}>
          {dayLabel(d)}
        </UIText>
      </View>
      <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} accessible={false} />
    </Pressable>
  );

  return (
    <Box className="flex-1 bg-background">
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content}>
          <BackButton fallback={'/' as Href} />
          <Heading accessibilityRole="header" className="text-2xl" style={Type.heading}>
            Past questions
          </Heading>
          <UIText className="text-muted-foreground" style={Type.body}>
            Retake old questions and catch up on missed days. Practice doesn&apos;t change your streak or scores.
          </UIText>

          {days.length === 0 ? (
            <Box className="bg-card rounded-2xl p-6 items-center gap-2">
              <Ionicons name="time-outline" size={28} color={Accents.primary} accessible={false} />
              <UIText className="text-foreground text-center" style={Type.bodyBold}>
                No past days yet
              </UIText>
              <UIText className="text-sm text-muted-foreground text-center" style={Type.body}>
                Days your teacher activated will show up here after they end.
              </UIText>
            </Box>
          ) : (
            <>
              {missed.length > 0 ? (
                <>
                  <Heading accessibilityRole="header" className="text-lg mt-2" style={Type.heading}>
                    Missed days
                  </Heading>
                  <Box className="bg-card rounded-2xl px-4">{missed.map((d) => row(d, 'missed'))}</Box>
                </>
              ) : null}
              <Heading accessibilityRole="header" className="text-lg mt-2" style={Type.heading}>
                All past days
              </Heading>
              <Box className="bg-card rounded-2xl px-4">{days.map((d) => row(d, 'all'))}</Box>
              {nextBefore ? (
                <Button
                  variant="outline"
                  className={`min-h-11 rounded-2xl ${more ? 'opacity-50' : ''}`}
                  onPress={() => void loadMore()}
                  disabled={more}
                  accessibilityState={{ busy: more }}
                >
                  {more ? <ActivityIndicator /> : null}
                  <ButtonText style={Type.bodyBold}>Load more</ButtonText>
                </Button>
              ) : null}
              {moreError ? (
                <UIText accessibilityRole="alert" className="text-sm text-danger-text text-center" style={Type.body}>
                  {moreError}
                </UIText>
              ) : null}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Box>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  rowText: { flex: 1, gap: 2 },
});
