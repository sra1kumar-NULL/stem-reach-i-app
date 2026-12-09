import { useFocusEffect } from 'expo-router';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useTheme } from '@/hooks/use-theme';
import { barOffset, MOTION } from '@/lib/motion';

interface Props {
  pct: number;
  color: string;
  accessibilityLabel: string;
}

/**
 * Teacher report accuracy bar. Same technique as the feed bar: a full-width fill translated left by
 * the part not reached, inside an `overflow: hidden` track, so it runs on the native driver and
 * both caps stay round. Grows from empty on each focus; reduced motion: the final width at once.
 */
export function AnimatedBar({ pct, color, accessibilityLabel }: Props) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;

  const run = useCallback(() => {
    if (width === 0) return;
    const to = barOffset(pct, width);
    if (reduced) {
      x.setValue(to);
      return;
    }
    x.setValue(barOffset(0, width));
    Animated.timing(x, { toValue: to, duration: MOTION.barMs, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [pct, reduced, width, x]);

  // Laid out before paint, so the fill never flashes full width; re-runs on focus (as before).
  useLayoutEffect(run, [run]);
  useFocusEffect(run);

  return (
    <View
      style={[styles.barTrack, { backgroundColor: theme.track }]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
    >
      {width > 0 ? (
        <Animated.View accessible={false} style={[styles.barFill, { backgroundColor: color, transform: [{ translateX: x }] }]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  barTrack: { height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { width: '100%', height: 8, borderRadius: 4 },
});
