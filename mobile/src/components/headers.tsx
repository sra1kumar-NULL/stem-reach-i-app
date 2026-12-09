import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { BackButton } from '@/components/back-button';
import { Heading } from '@/components/ui/heading';
import { Type } from '@/constants/theme';
import type { Href } from 'expo-router';

/**
 * Shared screen headers (UX#13, Direction A D6) so every screen has the same rhythm and one title
 * size.
 *
 * - `TabHeader`: top-level tab screens - large Fredoka title, optional right action.
 * - `PushedHeader`: pushed/detail screens - a back row (44 pt BackButton, optional right action)
 *   with the same large title on its own row below, so a long title wraps instead of being cut
 *   off next to the back control (320 px screens, Kannada, large font scales).
 *
 * `right` should itself be a >= 44 pt target (e.g. `<Button size="icon">`) or a passive pill.
 */
export const TAB_TITLE_SIZE = 28;
const TITLE_LINE = 34;

interface TabHeaderProps {
  title: string;
  right?: ReactNode;
}

export function TabHeader({ title, right }: TabHeaderProps) {
  return (
    <View style={styles.row}>
      <Heading accessibilityRole="header" style={[Type.heading, styles.title, styles.flex]}>
        {title}
      </Heading>
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
}

interface PushedHeaderProps {
  title: string;
  /** Where Back goes when there is no history (cold deep link / web refresh). */
  fallback: Href;
  /** Back label (shown and spoken), default "Back". */
  backLabel?: string;
  /** On the back row, at the end. */
  right?: ReactNode;
  /** One muted line under the title (e.g. the date). */
  subtitle?: ReactNode;
}

export function PushedHeader({ title, fallback, backLabel, right, subtitle }: PushedHeaderProps) {
  return (
    <View style={styles.pushed}>
      <View style={styles.row}>
        <View style={styles.backWrap}>
          <BackButton fallback={fallback} label={backLabel} />
        </View>
        {right ? <View style={styles.right}>{right}</View> : null}
      </View>
      <Heading accessibilityRole="header" style={[Type.heading, styles.title]}>
        {title}
      </Heading>
      {subtitle}
    </View>
  );
}

const styles = StyleSheet.create({
  pushed: { gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  flex: { flex: 1, minWidth: 0 },
  backWrap: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  // Heading is an h1 on web: drop its default vertical margin so both rows sit together.
  title: { fontSize: TAB_TITLE_SIZE, lineHeight: TITLE_LINE, marginVertical: 0 },
  right: { flexShrink: 0 },
});
