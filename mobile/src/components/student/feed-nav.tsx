import { Ionicons } from '@expo/vector-icons';
import { memo, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Accents, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { StripItem } from '@/lib/feed-queue';

/** Visual dot plus gap; every dot is a full 44 px touch target. */
const DOT = 44;
const GAP = 6;

export type NextKind = 'next' | 'finish' | 'none';

interface Props {
  items: StripItem[];
  onJump: (index: number) => void;
  onPrev: () => void;
  onNext: () => void;
  canPrev: boolean;
  nextKind: NextKind;
  /** Shown as "Finish for today" when given (the pager decides: >= 1 answered and some left). */
  onFinishEarly?: () => void;
}

/**
 * Bottom navigation for a question pager: Previous card, a numbered strip to
 * jump to any card (filled = answered, ring = current), and Next card /
 * Finish. Labels say "card" so they never collide with the card's own
 * "Next question" / "Finish" button for screen readers or tests.
 */
function FeedNavBase({ items, onJump, onPrev, onNext, canPrev, nextKind, onFinishEarly }: Props) {
  const theme = useTheme();
  const scrollRef = useRef<ScrollView>(null);
  const widthRef = useRef(0);
  const currentIndex = items.findIndex((i) => i.current);

  // Keep the current dot in view (centered when the strip scrolls).
  useEffect(() => {
    if (currentIndex < 0) return;
    const x = currentIndex * (DOT + GAP) - widthRef.current / 2 + DOT / 2;
    scrollRef.current?.scrollTo({ x: Math.max(0, x), animated: true });
  }, [currentIndex]);

  const finishing = nextKind === 'finish';
  const nextDisabled = nextKind === 'none';

  return (
    <View style={{ backgroundColor: theme.background }}>
      {onFinishEarly && nextKind !== 'finish' ? (
        <View style={styles.earlyRow}>
          <Pressable
            onPress={onFinishEarly}
            style={({ pressed }) => [styles.early, { borderColor: Accents.border }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Finish for today"
          >
            <Ionicons name="flag-outline" size={16} color={theme.text} />
            <Text style={[Type.bodyBold, styles.earlyText, { color: theme.text }]}>Finish for today</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={styles.bar}>
        <Pressable
          onPress={onPrev}
          disabled={!canPrev}
          style={({ pressed }) => [styles.arrow, { borderColor: Accents.border }, !canPrev && styles.disabled, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Previous card"
          accessibilityState={{ disabled: !canPrev }}
        >
          <Ionicons name="chevron-up" size={22} color={theme.text} />
        </Pressable>

        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.strip}
          contentContainerStyle={styles.stripContent}
          onLayout={(e) => {
            widthRef.current = e.nativeEvent.layout.width;
          }}
        >
          {items.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => onJump(item.index)}
              style={({ pressed }) => [
                styles.dot,
                { borderColor: item.current ? theme.primary : Accents.border },
                item.answered && { backgroundColor: theme.primary, borderColor: theme.primary },
                item.current && styles.dotCurrent,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Card ${item.index + 1}${item.answered ? ', answered' : ''}`}
              accessibilityState={{ selected: item.current }}
            >
              <Text style={[Type.bodyBold, styles.dotText, { color: item.answered ? theme.onPrimary : theme.text }]}>
                {item.index + 1}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <Pressable
          onPress={onNext}
          disabled={nextDisabled}
          style={({ pressed }) => [
            finishing ? styles.finish : styles.arrow,
            finishing ? { backgroundColor: theme.primary } : { borderColor: Accents.border },
            nextDisabled && styles.disabled,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={finishing ? 'Finish revision' : 'Next card'}
          accessibilityState={{ disabled: nextDisabled }}
        >
          {finishing ? (
            <Text style={[Type.bodyBold, { color: theme.onPrimary }]}>Finish</Text>
          ) : (
            <Ionicons name="chevron-down" size={22} color={theme.text} />
          )}
        </Pressable>
      </View>
    </View>
  );
}

export const FeedNav = memo(FeedNavBase);

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  earlyRow: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16, paddingTop: 6 },
  early: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
  },
  earlyText: { fontSize: 14 },
  arrow: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  finish: { minWidth: 72, height: 44, borderRadius: 22, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  strip: { flex: 1 },
  stripContent: { gap: GAP, alignItems: 'center' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  dotCurrent: { borderWidth: 3 },
  dotText: { fontSize: 14 },
  disabled: { opacity: 0.35 },
  pressed: { opacity: 0.6 },
});
