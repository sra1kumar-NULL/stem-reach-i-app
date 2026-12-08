import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { Accents } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Visual-only checkbox box (the parent Pressable carries role + state). */
export function CheckBox({ state }: { state: boolean | 'mixed' }) {
  const theme = useTheme();
  const on = state !== false;
  return (
    <View style={[styles.box, on && { backgroundColor: theme.primary, borderColor: theme.primary }]} accessible={false} importantForAccessibility="no-hide-descendants">
      {state === true && <Ionicons name="checkmark" size={16} color={theme.onPrimary} />}
      {state === 'mixed' && <Ionicons name="remove" size={16} color={theme.onPrimary} />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: Accents.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
