import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Button, ButtonText } from '@/components/ui/button';
import { type ColorKey, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type RatingValue = 'again' | 'hard' | 'good' | 'easy';

/**
 * Icon, label and fill/label tokens for the self-grade buttons (palette `rating*`; every pair is
 * >= 4.5:1, checked in theme-contrast.test.ts). The wire value `good` is unchanged, only the label
 * reads "Average".
 */
const RATINGS: Record<RatingValue, { icon: keyof typeof Ionicons.glyphMap; label: string; bg: ColorKey; fg: ColorKey }> = {
  again: { icon: 'refresh', label: 'Again', bg: 'ratingAgain', fg: 'onRatingAgain' },
  hard: { icon: 'barbell-outline', label: 'Hard', bg: 'ratingHard', fg: 'onRatingHard' },
  good: { icon: 'thumbs-up-outline', label: 'Average', bg: 'ratingGood', fg: 'onRatingGood' },
  easy: { icon: 'checkmark-done', label: 'Easy', bg: 'ratingEasy', fg: 'onRatingEasy' },
};

interface Props {
  values: readonly RatingValue[];
  busy?: boolean;
  /** The rating whose request is in flight (shows a spinner). */
  pending?: RatingValue | null;
  onPick: (value: RatingValue) => void;
}

/** Again / (Hard) / Average / Easy buttons shared by the daily feed and deck review. */
export function RatingButtons({ values, busy = false, pending = null, onPick }: Props) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  // Four labels do not fit in one row on a narrow phone: use a 2x2 grid there.
  const grid = values.length > 3 && width < 560;
  // On the narrowest phones the icon sits above the label so every label stays on one line.
  const stacked = width < 360;
  return (
    <View style={styles.row}>
      {values.map((value) => {
        const r = RATINGS[value];
        const fg = theme[r.fg];
        const loading = busy && pending === value;
        return (
          <Button
            key={value}
            variant="default"
            className={`min-h-11 rounded-2xl ${stacked ? 'flex-col gap-0 px-1 py-1.5' : 'gap-1.5'} ${busy && !loading ? 'opacity-40' : ''}`}
            style={[{ backgroundColor: theme[r.bg] }, grid ? styles.cell : styles.flex]}
            onPress={() => onPick(value)}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={r.label}
            accessibilityState={{ disabled: busy, busy: loading }}
          >
            {loading ? (
              <ActivityIndicator size="small" color={fg} />
            ) : (
              <>
                <Ionicons name={r.icon} size={stacked ? 18 : 16} color={fg} accessible={false} />
                <ButtonText numberOfLines={1} style={{ ...Type.bodyBold, color: fg }}>
                  {r.label}
                </ButtonText>
              </>
            )}
          </Button>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  flex: { flex: 1 },
  cell: { flexBasis: '47%', flexGrow: 1 },
});
