import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { confettiPieces, MOTION } from '@/lib/motion';

interface Props {
  /** Renders nothing until this turns true; one shot per mount. */
  fire: boolean;
  /** Piece colours (theme tokens, e.g. the card's subject colour), cycled over at most 14 pieces. */
  colors: readonly string[];
}

/** A one-shot confetti burst on the native driver. With reduced motion: nothing at all. */
export function Confetti({ fire, colors }: Props) {
  const { width, height } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!fire || reducedMotion) return;
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: MOTION.confettiMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [fire, progress, reducedMotion]);

  // Reduced motion: no particles at all (the caller's own success UI still shows).
  if (!fire || reducedMotion) return null;

  return (
    <View style={[StyleSheet.absoluteFill, styles.layer, styles.noPointer]}>
      {confettiPieces(colors).map((p, i) => (
        <Animated.View
          key={i}
          style={[
            styles.piece,
            {
              backgroundColor: p.color,
              width: p.size,
              height: p.size * 1.4,
              left: width * (0.5 + p.x),
              top: height * 0.3,
              transform: [
                {
                  translateY: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, height * (0.25 + (i % 4) * 0.08)],
                  }),
                },
                {
                  translateX: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, width * 0.12 * (i % 2 === 0 ? 1 : -1)],
                  }),
                },
                {
                  rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.rot * 4}deg`] }),
                },
                {
                  scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.2] }),
                },
              ],
              opacity: progress.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 1, 0] }),
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { zIndex: 50 },
  noPointer: { pointerEvents: 'none' },
  piece: { position: 'absolute', borderRadius: 3 },
});
