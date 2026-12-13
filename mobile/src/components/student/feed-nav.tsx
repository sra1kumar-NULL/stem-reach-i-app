import { Ionicons } from '@expo/vector-icons';
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Accents, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { stripFit, stripScrollX, type StripItem } from '@/lib/feed-queue';
import { softTint, subjectColors } from '@/lib/subject';

/** Every dot is a full 44 px touch target; the visible circle is smaller so the current dot's offset ring fits inside. */
const DOT = 44;
const GAP = 6;
/** Strip content padding, so the first and last dots are never clipped at the edges. */
const PAD = 4;
/** Visible circle, and the current dot's ring (2 px, 2 px away from the circle): 34 + 2*2 + 2*2 = 42 <= 44. */
const CIRCLE = 34;
const RING = 42;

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
 * jump to any card, and Next card / Finish. The current dot is inverted (text-colour
 * fill, page-colour number) with an offset ring; answered dots take the card's
 * subject tint and a check. Labels say "card" so they never collide with the card's
 * own "Next question" / "Finish" button for screen readers or tests.
 */
function FeedNavBase({ items, onJump, onPrev, onNext, canPrev, nextKind, onFinishEarly }: Props) {
  const theme = useTheme();
  const scrollRef = useRef<ScrollView>(null);
  const widthRef = useRef(0);
  const currentIndex = items.findIndex((i) => i.current);
  const currentRef = useRef(currentIndex);
  currentRef.current = currentIndex;
  /** Room between the arrows; the strip takes only the whole dots that fit (stripFit), centred. */
  const [available, setAvailable] = useState(0);
  const stripWidth = stripFit(available, items.length, DOT, GAP, PAD);

  // Keep the current dot in view (centred once the strip scrolls; never past the left padding).
  useEffect(() => {
    if (currentIndex < 0) return;
    scrollRef.current?.scrollTo({ x: stripScrollX(currentIndex, widthRef.current, DOT, GAP, PAD), animated: true });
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

        <View style={styles.stripSlot} onLayout={(e) => setAvailable(Math.floor(e.nativeEvent.layout.width))}>
          <ScrollView
            ref={scrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={stripWidth > 0 ? { width: stripWidth, flexGrow: 0 } : styles.strip}
            contentContainerStyle={styles.stripContent}
            onLayout={(e) => {
              widthRef.current = e.nativeEvent.layout.width;
              if (currentRef.current > 0) {
                scrollRef.current?.scrollTo({ x: stripScrollX(currentRef.current, widthRef.current, DOT, GAP, PAD), animated: false });
              }
            }}
          >
            {items.map((item) => {
              const s = subjectColors(item.subject);
              // Current: inverted (text fill, page-colour mark). Answered: subject tint, subject edge, check.
              const circle = item.current
                ? { backgroundColor: theme.text, borderColor: theme.text }
                : item.answered
                  ? { backgroundColor: softTint(theme[s.fill]), borderColor: theme[s.fill] }
                  : { borderColor: Accents.border };
              const mark = item.current ? theme.background : item.answered ? theme[s.text] : theme.text;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => onJump(item.index)}
                  style={({ pressed }) => [styles.dot, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`Card ${item.index + 1}${item.answered ? ', answered' : ''}`}
                  accessibilityState={{ selected: item.current }}
                >
                  <View style={[styles.ring, item.current && { borderColor: theme.text }]}>
                    <View style={[styles.circle, circle]}>
                      {item.answered ? (
                        <Ionicons name="checkmark" size={18} color={mark} accessible={false} />
                      ) : (
                        <Text style={[Type.bodyBold, styles.dotText, { color: mark }]}>{item.index + 1}</Text>
                      )}
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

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
  stripSlot: { flex: 1, minWidth: 0, alignItems: 'center' },
  strip: { alignSelf: 'stretch' },
  stripContent: { gap: GAP, alignItems: 'center', paddingHorizontal: PAD },
  dot: { width: DOT, height: DOT, alignItems: 'center', justifyContent: 'center' },
  ring: { width: RING, height: RING, borderRadius: RING / 2, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  dotText: { fontSize: 14 },
  disabled: { opacity: 0.35 },
  pressed: { opacity: 0.6 },
});
